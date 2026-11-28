const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const { ProxyEngine, toHar, MAX_FLOWS, findExecutable } = require('./engine.cjs')
const { captureSettings } = require('./capture-config.cjs')
const { normalizeNativeOptions, validateNativeOptions, discoverOptions } = require('./options.cjs')

let window
let engine
let settings = { port: 8080, executable: '', captureProxy: false, captureLocal: true, localTargets: '', upstreamEnabled: false, upstreamUrl: 'http://127.0.0.1:7890', listenHost: '127.0.0.1', extraModes: [], nativeOptions: {} }
let quitting = false
const isDev = !app.isPackaged && process.argv.includes('--dev')
const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..')
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json')

function validateSettings(value) {
  if (!value || !Number.isInteger(value.port) || value.port < 1024 || value.port > 65535 ||
      typeof value.executable !== 'string' || value.executable.length > 4096) {
    throw new Error('无效设置：请填写 1024–65535 的端口及正确的可执行文件路径。')
  }
  return { port: value.port, executable: value.executable, ...captureSettings(value), nativeOptions: normalizeNativeOptions(value.nativeOptions) }
}

function validateSession(data) {
  if (data?.format !== 'mitm-desktop-session' || data.version !== 1 ||
      !Array.isArray(data.flows) || data.flows.length > MAX_FLOWS) throw new Error('不支持的会话格式。')
  const text = value => typeof value === 'string'
  const message = value => value && Array.isArray(value.headers) &&
    value.headers.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(text)) &&
    text(value.body) && value.body.length <= 350000 && text(value.contentType) &&
    text(value.httpVersion) && Number.isFinite(value.bodySize) && value.bodySize >= 0 &&
    Number.isFinite(value.timestampStart) &&
    (value.timestampEnd === null || Number.isFinite(value.timestampEnd)) &&
    typeof value.truncated === 'boolean'
  for (const flow of data.flows) {
    if (!flow || !text(flow.id) || !message(flow.request) ||
        !['method', 'url', 'host', 'path', 'scheme'].every(key => text(flow.request[key])) ||
        !(flow.error === null || text(flow.error)) ||
        (flow.response !== null && (!message(flow.response) || !Number.isInteger(flow.response.statusCode) || !text(flow.response.reason)))) {
      throw new Error('会话文件包含无效的请求数据。')
    }
    const url = new URL(flow.request.url)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('会话中包含不支持的 URL。')
  }
  return data.flows
}

async function saveAs(extension, content) {
  const result = await dialog.showSaveDialog(window, {
    defaultPath: `session-${new Date().toISOString().slice(0, 10)}.${extension}`,
    filters: [{ name: extension === 'har' ? 'HTTP Archive' : 'MITM Desktop Session', extensions: [extension] }],
  })
  if (result.canceled) return null
  await fs.writeFile(result.filePath, JSON.stringify(content, null, 2), 'utf8')
  return result.filePath
}

app.whenReady().then(async () => {
  try { settings = validateSettings(JSON.parse(await fs.readFile(settingsPath(), 'utf8'))) } catch { /* first run */ }
  const confdir = path.join(app.getPath('userData'), 'mitmproxy')
  await fs.mkdir(confdir, { recursive: true })
  engine = new ProxyEngine({
    addonPath: path.join(resources, 'proxy', 'desktop_addon.py'),
    vendorDir: path.join(resources, 'vendor'), confdir,
  })
  const optionsCache = new Map()
  const getEngineOptions = async (executable = settings.executable) => {
    const command = findExecutable(executable, path.join(resources, 'vendor'))
    const cached = optionsCache.get(command)
    if (cached && Date.now() - cached.time < 60000) return cached.schema
    const schema = await discoverOptions(command, path.join(resources, 'proxy', 'options_schema.py'), confdir)
    optionsCache.set(command, { time: Date.now(), schema })
    return schema
  }
  const send = (channel, value) => { if (window && !window.isDestroyed()) window.webContents.send(channel, value) }
  engine.on('flow', flow => send('proxy:flow', flow))
  engine.on('state', state => send('proxy:state', state))
  engine.on('log', log => send('proxy:log', log))

  // Only the application's own top-level renderer may invoke privileged IPC.
  const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => {
    if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new Error('不允许的 IPC 来源。')
    }
    return fn(...args)
  })
  handle('proxy:snapshot', () => engine.snapshot())
  handle('proxy:start', () => engine.start(settings))
  handle('proxy:stop', () => engine.stop())
  handle('proxy:clear', () => engine.clear())
  handle('app:settings', () => settings)
  handle('app:engine-options', executable => {
    if (executable !== undefined && typeof executable !== 'string') throw new Error('无效的引擎路径。')
    return getEngineOptions(executable)
  })
  handle('app:save-settings', async value => {
    if (engine.child || engine.state.status === 'starting') throw new Error('请先停止代理，再修改设置。')
    const next = validateSettings(value)
    if (Object.keys(next.nativeOptions).length) {
      next.nativeOptions = validateNativeOptions(next.nativeOptions, await getEngineOptions(next.executable))
    }
    await fs.writeFile(settingsPath(), JSON.stringify(next), { encoding: 'utf8', mode: 0o600 })
    settings = next
    return settings
  })
  handle('session:save', () => saveAs('mitm-session', {
    format: 'mitm-desktop-session', version: 1, flows: [...engine.flows.values()],
  }))
  handle('session:har', () => saveAs('har', toHar([...engine.flows.values()])))
  handle('session:open', async () => {
    if (engine.child) throw new Error('请先停止代理，再打开已有会话。')
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile'], filters: [{ name: 'MITM Desktop Session', extensions: ['mitm-session'] }],
    })
    if (result.canceled) return null
    const stat = await fs.stat(result.filePaths[0])
    if (stat.size > 64 * 1024 * 1024) throw new Error('会话文件不能大于 64 MB。')
    const flows = validateSession(JSON.parse(await fs.readFile(result.filePaths[0], 'utf8')))
    engine.clear()
    flows.forEach(flow => engine.accept(flow))
    return { flows, name: path.basename(result.filePaths[0]) }
  })
  handle('app:certificates', async () => {
    const error = await shell.openPath(confdir)
    if (error) throw new Error(error)
  })
  handle('app:pick-executable', async () => {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile'], title: '选择 mitmdump 可执行文件' })
    return result.canceled ? null : result.filePaths[0]
  })
  handle('app:docs', () => shell.openExternal('https://docs.mitmproxy.org/stable/concepts/certificates/'))

  const menuAction = action => send('app:menu', action)
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: '文件', submenu: [
      { label: '打开会话…', accelerator: 'CmdOrCtrl+O', click: () => menuAction('open') },
      { label: '保存会话…', accelerator: 'CmdOrCtrl+S', click: () => menuAction('save') },
      { label: '导出 HAR…', accelerator: 'CmdOrCtrl+Shift+E', click: () => menuAction('export') },
      { type: 'separator' }, { role: 'quit', label: '退出' },
    ] },
    { label: '编辑', submenu: [{ role: 'copy', label: '复制' }, { role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' }] },
    { label: '代理', submenu: [
      { label: '开始 / 停止抓包', accelerator: 'CmdOrCtrl+R', click: () => menuAction('toggle') },
      { label: '代理设置…', accelerator: 'CmdOrCtrl+,', click: () => menuAction('settings') },
    ] },
    { label: '视图', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
    { label: '帮助', submenu: [{ label: 'HTTPS 证书设置', click: () => menuAction('certificate') }] },
  ]))
  function createWindow() {
    window = new BrowserWindow({
      width: 1560, height: 980, minWidth: 1060, minHeight: 700,
      icon: path.join(__dirname, '..', 'build', 'icon.png'),
      title: 'MITM Desktop', backgroundColor: '#f7f9f8', autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', event => event.preventDefault())
    if (isDev) window.loadURL('http://127.0.0.1:5173')
    else window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
}).catch(error => { dialog.showErrorBox('MITM Desktop', error.message); app.quit() })

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); else engine?.stop() })
app.on('before-quit', event => {
  if (!engine?.child || quitting) return
  event.preventDefault()
  quitting = true
  engine.stop().finally(() => app.quit())
})

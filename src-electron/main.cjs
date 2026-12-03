const { app, BrowserWindow, ipcMain, dialog, shell, Menu, clipboard } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const { ProxyEngine, toHar, findExecutable } = require('./engine.cjs')
const { validateSession } = require('./session.cjs')
const { captureSettings } = require('./capture-config.cjs')
const { normalizeNativeOptions, validateNativeOptions, discoverOptions } = require('./options.cjs')
const { loadTools, saveTools } = require('./tools.cjs')

let window
let engine
let settings = { port: 8080, executable: '', captureProxy: false, captureLocal: true, systemProxy: false, localTargets: '', upstreamEnabled: false, upstreamUrl: 'http://127.0.0.1:7890', listenHost: '127.0.0.1', extraModes: [], nativeOptions: {} }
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

async function saveAs(extension, content) {
  const result = await dialog.showSaveDialog(window, {
    defaultPath: `session-${new Date().toISOString().slice(0, 10)}.${extension}`,
    filters: [{ name: extension === 'har' ? 'HTTP Archive' : 'MITM Desktop Session', extensions: [extension] }],
  })
  if (result.canceled) return null
  // Serialize records individually so large captures do not require one giant
  // JSON string (or hit V8's string-size limit for the entire session).
  const file = await fs.open(result.filePath, 'w')
  try {
    const isHar = extension === 'har'
    const records = isHar ? content.log.entries : content.flows
    const prefix = isHar
      ? `{"log":{"version":"1.2","creator":${JSON.stringify(content.log.creator)},"entries":[`
      : '{"format":"mitm-desktop-session","version":1,"flows":['
    await file.writeFile(prefix)
    for (let i = 0; i < records.length; i++) {
      await file.writeFile((i ? ',\n' : '\n') + JSON.stringify(records[i]))
    }
    await file.writeFile(isHar ? '\n]}}' : '\n]}')
  } finally { await file.close() }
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
  engine.on('job', job => send('proxy:job', job))

  // Only the application's own top-level renderer may invoke privileged IPC.
  const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => {
    if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new Error('不允许的 IPC 来源。')
    }
    return fn(...args)
  })
  handle('proxy:snapshot', () => engine.snapshot())
  handle('proxy:control', command => engine.control(command))
  handle('proxy:replay', command => engine.replay(command, settings))
  handle('proxy:data-task', task => engine.dataTask(task, settings.executable))
  handle('tools:get', () => loadTools(confdir))
  handle('tools:save', tools => saveTools(engine, tools))
  handle('tools:pick-file', async () => {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile'], title: '选择本地映射文件' })
    return result.canceled ? null : result.filePaths[0]
  })
  handle('file:read-data', async () => {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile'] })
    if (result.canceled) return null
    return { name: path.basename(result.filePaths[0]), content: (await fs.readFile(result.filePaths[0])).toString('base64') }
  })
  handle('file:save-data', async (name, content) => {
    if (typeof name !== 'string' || typeof content !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(content)) throw new Error('无效的文件数据。')
    const result = await dialog.showSaveDialog(window, { defaultPath: path.basename(name) })
    if (result.canceled) return null
    await fs.writeFile(result.filePath, Buffer.from(content, 'base64'))
    return result.filePath
  })
  handle('window:minimize', () => window.minimize())
  handle('window:toggle-maximize', () => window.isMaximized() ? window.unmaximize() : window.maximize())
  handle('window:close', () => window.close())
  handle('proxy:start', () => engine.start(settings))
  handle('proxy:stop', () => engine.stop())
  handle('proxy:clear', () => {
    if ([...engine.flows.values()].some(flow => flow.breakpoint)) throw new Error('请先处理暂停中的请求，再清空列表。')
    engine.clear()
  })
  handle('app:settings', () => settings)
  handle('app:engine-options', executable => {
    if (executable !== undefined && typeof executable !== 'string') throw new Error('无效的引擎路径。')
    return getEngineOptions(executable)
  })
  handle('app:save-settings', async value => {
    if (engine.child || engine.replayEngine || engine.state.status === 'starting') throw new Error('请先停止代理或等待独立重发完成，再修改设置。')
    const next = validateSettings(value)
    if (Object.keys(next.nativeOptions).length) {
      next.nativeOptions = validateNativeOptions(next.nativeOptions, await getEngineOptions(next.executable))
    }
    await fs.writeFile(settingsPath(), JSON.stringify(next), { encoding: 'utf8', mode: 0o600 })
    settings = next
    return settings
  })
  const selectedFlows = ids => {
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string') ||
        new Set(ids).size !== ids.length) throw new Error('无效的会话请求列表。')
    const flows = ids.map(id => {
      const flow = engine.flows.get(id)
      if (!flow) throw new Error('部分请求已从缓存中移除，请刷新列表后重新保存。')
      return flow
    })
    return flows
  }
  handle('session:save', ids => saveAs('mitm-session', {
    format: 'mitm-desktop-session', version: 1, flows: selectedFlows(ids),
  }))
  handle('session:har', ids => saveAs('har', toHar(selectedFlows(ids))))
  handle('session:open', async () => {
    if (engine.child || engine.replayEngine) throw new Error('请先停止代理或等待独立重发完成，再打开已有会话。')
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile'], filters: [{ name: 'MITM Desktop Session', extensions: ['mitm-session'] }],
    })
    if (result.canceled) return null
    const flows = validateSession(JSON.parse(await fs.readFile(result.filePaths[0], 'utf8')))
    engine.clear()
    flows.forEach(flow => engine.accept(flow))
    return { flows, name: path.basename(result.filePaths[0]) }
  })
  handle('session:import', values => {
    if (engine.child || engine.replayEngine) throw new Error('请先停止抓包或等待独立重发完成，再导入会话。')
    const flows = validateSession({ format: 'mitm-desktop-session', version: 1, flows: values })
    engine.clear()
    flows.forEach(flow => engine.accept(flow))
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
  handle('app:clipboard', text => {
    if (typeof text !== 'string') throw new Error('无效的剪贴板文本。')
    clipboard.writeText(text)
  })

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
      titleBarStyle: 'hidden',
      ...(process.platform !== 'darwin' ? {
        titleBarOverlay: { color: '#172231', symbolColor: '#c4d1df', height: 43 },
      } : {}),
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', event => event.preventDefault())
    if (isDev) {
      const devUrl = new URL(process.env.MITM_DESKTOP_DEV_URL || 'http://127.0.0.1:5173')
      if (devUrl.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(devUrl.hostname)) throw new Error('开发服务器必须使用本机 HTTP 地址。')
      window.loadURL(devUrl.href)
    }
    else window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
}).catch(error => { dialog.showErrorBox('MITM Desktop', error.message); app.quit() })

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); else engine?.stop() })
app.on('before-quit', event => {
  if (!engine || quitting) return
  event.preventDefault()
  quitting = true
  engine.stop().then(() => app.quit()).catch(error => {
    quitting = false
    dialog.showErrorBox('无法恢复系统代理', error.message)
  })
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { _electron: electron } = require('playwright-core')
const http = require('node:http')
const { once } = require('node:events')
const { mkdtemp, rm, readFile, writeFile } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

test('production Electron window captures real traffic and supports inspection and filtering', { timeout: 90000 }, async t => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'mitm-desktop-ui-'))
  let desktop
  let devServer
  const origin = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ message: '桌面抓包验证', source: 'real origin server' }))
  })
  origin.listen(0, '127.0.0.1')
  await once(origin, 'listening')
  t.after(async () => {
    await desktop?.close()
    await devServer?.close()
    await new Promise(resolve => origin.close(resolve))
    await rm(profile, { recursive: true, force: true })
  })
  const environment = { ...process.env }
  delete environment.ELECTRON_RUN_AS_NODE
  if (!process.env.MITM_DESKTOP_EXECUTABLE) {
    const { createServer } = await import('vite')
    devServer = await createServer({ server: { port: 0, strictPort: false, hmr: false } })
    await devServer.listen()
    environment.MITM_DESKTOP_DEV_URL = `http://127.0.0.1:${devServer.httpServer.address().port}`
  }
  desktop = await electron.launch({
    ...(process.env.MITM_DESKTOP_EXECUTABLE ? { executablePath: process.env.MITM_DESKTOP_EXECUTABLE } : {}),
    args: [...(process.env.MITM_DESKTOP_EXECUTABLE ? [] : [path.resolve(__dirname, '..'), '--dev']), `--user-data-dir=${profile}`],
    env: environment,
  })
  const page = await desktop.firstWindow()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.getByRole('heading', { name: '尚无请求' }).waitFor()
  assert.equal(await page.evaluate(() => typeof window.desktop.start), 'function')
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  assert.equal(await page.locator('.app-header').evaluate(element => getComputedStyle(element).getPropertyValue('-webkit-app-region')), 'drag')
  assert.equal(await page.locator('.app-menu > button').first().evaluate(element => getComputedStyle(element).getPropertyValue('-webkit-app-region')), 'no-drag')
  const chrome = await desktop.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    return { minimizable: window.isMinimizable(), maximizable: window.isMaximizable() }
  })
  assert.equal(chrome.minimizable, true)
  assert.equal(chrome.maximizable, true)
  const portServer = http.createServer()
  portServer.listen(0, '127.0.0.1')
  await once(portServer, 'listening')
  const port = portServer.address().port
  await new Promise(resolve => portServer.close(resolve))
  await page.evaluate(port => window.desktop.saveSettings({ port, executable: '' }), port)
  await page.reload()
  await page.locator('.app-menu').getByRole('button', { name: '代理', exact: true }).click()
  await page.getByRole('switch', { name: '二级代理（上游代理）', exact: true }).click()
  await page.getByLabel('上游代理地址').fill('http://127.0.0.1:9999')
  await page.getByRole('button', { name: '保存设置', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.waitForFunction(async () => (await window.desktop.settings()).upstreamEnabled === true)
  assert.equal((await page.evaluate(() => window.desktop.settings())).upstreamUrl, 'http://127.0.0.1:9999')
  await page.locator('.app-menu').getByRole('button', { name: '代理', exact: true }).click()
  await page.getByRole('switch', { name: '二级代理（上游代理）', exact: true }).click()
  await page.getByRole('button', { name: '保存设置', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.waitForFunction(async () => (await window.desktop.settings()).upstreamEnabled === false)
  await page.locator('.app-menu').getByRole('button', { name: '代理', exact: true }).click()
  await page.getByRole('tab', { name: /mitmproxy 原生选项/ }).click()
  await page.getByRole('checkbox', { name: '自定义 anticache', exact: true }).check()
  await page.getByRole('switch', { name: '禁用客户端缓存', exact: true }).click()
  await page.screenshot({ path: path.resolve(__dirname, '../artifacts/native-options.png') })
  await page.getByRole('button', { name: '保存设置', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal((await page.evaluate(() => window.desktop.settings())).nativeOptions.anticache, true)
  const localSwitch = page.locator('.toolbar').getByRole('switch', { name: '本地应用程序', exact: true })
  const proxySwitch = page.locator('.toolbar').getByRole('switch', { name: '代理', exact: true })
  await proxySwitch.waitFor()
  await localSwitch.click()
  await page.waitForFunction(async () => (await window.desktop.settings()).captureLocal === true)
  await proxySwitch.click()
  await page.waitForFunction(async () => (await window.desktop.settings()).captureProxy === false)
  await localSwitch.click()
  await page.waitForFunction(async () => (await window.desktop.settings()).captureLocal === false)
  await proxySwitch.click()
  await page.waitForFunction(async () => (await window.desktop.settings()).captureProxy === true)
  await page.locator('.capture-button').click()
  await page.getByRole('heading', { name: '等待请求' }).waitFor({ timeout: 40000 })
  assert.match(await page.locator('.empty-state .primary').innerText(), /停止抓包/)
  await page.locator('.empty-state .primary').click()
  await page.getByRole('heading', { name: '尚无请求' }).waitFor()
  await page.locator('.empty-state .primary').filter({ hasText: '开始抓包' }).click()
  await page.getByRole('heading', { name: '等待请求' }).waitFor({ timeout: 40000 })
  await new Promise((resolve, reject) => {
    http.get({
      host: '127.0.0.1', port,
      path: `http://127.0.0.1:${origin.address().port}/desktop-smoke?hello=world`,
      headers: { host: `127.0.0.1:${origin.address().port}` },
    }, response => { response.resume(); response.on('end', resolve) }).on('error', reject)
  })
  const row = page.locator('.flow-table tbody tr').first()
  await row.waitFor()
  await page.locator('.status-code').filter({ hasText: '200' }).waitFor()
  await row.click()
  await desktop.evaluate(({ clipboard }) => {
    const write = clipboard.writeText.bind(clipboard)
    clipboard.writeText = text => { globalThis.__lastClipboardText = text; write(text) }
  })
  await page.getByRole('button', { name: '复制 cURL', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'cURL 已复制' }).waitFor()
  // Verify the payload passed to Electron independently of the OS clipboard state.
  assert.match(await desktop.evaluate(() => globalThis.__lastClipboardText), /desktop-smoke/)
  await page.getByText('桌面抓包验证', { exact: false }).waitFor()
  await page.getByRole('button', { name: /^报文头/ }).click()
  await page.locator('.header-entry').filter({ hasText: 'application/json' }).waitFor()
  await page.getByRole('button', { name: '收藏请求', exact: true }).click()
  await page.getByRole('button', { name: /收藏的请求/ }).click()
  assert.equal(await page.locator('.flow-table tbody tr').count(), 1)
  await page.getByPlaceholder('搜索 URL、方法或状态码…').fill('does-not-exist')
  await page.getByRole('heading', { name: '没有匹配的请求' }).waitFor()
  await page.getByRole('button', { name: '清除过滤条件', exact: true }).click()
  await new Promise((resolve, reject) => {
    http.get({
      host: '127.0.0.1', port,
      path: `http://127.0.0.1:${origin.address().port}/excluded-request`,
      headers: { host: `127.0.0.1:${origin.address().port}` },
    }, response => { response.resume(); response.on('end', resolve) }).on('error', reject)
  })
  await page.waitForFunction(() => document.querySelectorAll('.flow-table tbody tr').length === 2)
  await page.getByRole('button', { name: /停止抓包/ }).click()
  await page.getByRole('button', { name: /开始抓包/ }).first().waitFor()
  const snapshot = await page.evaluate(() => window.desktop.snapshot())
  assert.equal(snapshot.state.status, 'stopped')
  assert.equal(snapshot.flows.length, 2)
  const sessionPath = path.join(profile, 'smoke.mitm-session')
  const harPath = path.join(profile, 'smoke.har')
  await desktop.evaluate(({ dialog }, { sessionPath, harPath }) => {
    dialog.showSaveDialog = async (_window, options) => ({
      canceled: false, filePath: options.filters[0].extensions[0] === 'har' ? harPath : sessionPath,
    })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [sessionPath] })
  }, { sessionPath, harPath })
  await page.getByPlaceholder('搜索 URL、方法或状态码…').fill('desktop-smoke')
  await page.waitForFunction(() => document.querySelectorAll('.flow-table tbody tr').length === 1)
  await page.locator('.toolbar').getByRole('button', { name: '保存会话', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.toolbar .capture-button')?.hasAttribute('disabled'))
  await page.locator('.toolbar').getByRole('button', { name: '导出', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.toolbar .capture-button')?.hasAttribute('disabled'))
  const saved = JSON.parse(await readFile(sessionPath, 'utf8'))
  const har = JSON.parse(await readFile(harPath, 'utf8'))
  assert.equal(saved.flows[0].id, snapshot.flows[0].id)
  assert.equal(saved.flows.length, 1)
  assert.equal(har.log.entries.length, 1)
  assert.equal(har.log.entries[0].response.status, 200)
  await page.evaluate(() => window.desktop.saveSession([]))
  assert.equal(JSON.parse(await readFile(sessionPath, 'utf8')).flows.length, 0)
  await page.evaluate(id => window.desktop.saveSession([id]), snapshot.flows[0].id)
  await page.getByRole('button', { name: '清空', exact: true }).click()
  await page.getByRole('heading', { name: '尚无请求' }).waitFor()
  await page.locator('.app-menu .menu-wrap > button').click()
  await page.getByRole('button', { name: /^打开会话/ }).click()
  await page.locator('.flow-table tbody tr').waitFor()
  const restored = await page.evaluate(() => window.desktop.snapshot())
   assert.notEqual(restored.flows[0].id, snapshot.flows[0].id)
   assert.equal(restored.flows[0].request.url, snapshot.flows[0].request.url)
  assert.equal(restored.flows.length, 1)
  const connect = structuredClone(saved.flows[0])
  connect.id = 'connect-roundtrip'
  Object.assign(connect.request, { method: 'CONNECT', url: 'example.com:443', host: 'example.com', port: 443, scheme: '', path: '' })
  saved.flows.push(connect)
  await writeFile(sessionPath, JSON.stringify(saved), 'utf8')
  const reopened = await page.evaluate(() => window.desktop.openSession())
  assert.equal(reopened.flows.length, 2)
   assert.equal(reopened.flows[1].request.url, 'example.com:443')
   await page.evaluate(flows => window.desktop.importFlows(flows), reopened.flows)
  await page.evaluate(ids => window.desktop.exportHar(ids), reopened.flows.map(flow => flow.id))
  const mixedHar = JSON.parse(await readFile(harPath, 'utf8'))
  assert.equal(mixedHar.log.entries.length, 2)
  assert.equal(mixedHar.log.entries[1].request.url, 'https://example.com/')
  assert.equal(mixedHar.log.entries[1].request._originalUrl, 'example.com:443')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: path.resolve(__dirname, '../artifacts/desktop-real-capture.png') })
})

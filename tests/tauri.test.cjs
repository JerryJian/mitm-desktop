const { test } = require('node:test')
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const waitOn = require('wait-on')
const { spawn } = require('node:child_process')
const { mkdtemp, writeFile, rm } = require('node:fs/promises')
const http = require('node:http')
const { once } = require('node:events')
const path = require('node:path')
const os = require('node:os')

async function port() {
  const server = http.createServer()
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const value = server.address().port
  await new Promise(resolve => server.close(resolve))
  return value
}

test('Tauri v2 runs the shared Vue UI and captures through the Rust DesktopAPI', { timeout: 300000 }, async t => {
  let server
  const executable = process.env.MITM_TAURI_EXECUTABLE
  if (!executable) {
    const { createServer } = await import('vite')
    server = await createServer({ server: { port: 0, strictPort: false, hmr: false } })
    await server.listen()
  }
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mitm-tauri-test-'))
  const debugPort = await port()
  const proxyPort = await port()
  const requestHeaders = []
  const origin = http.createServer((req, res) => {
    requestHeaders.push(req.headers)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ message: 'Tauri Rust 抓包验证' }))
  })
  origin.listen(0, '127.0.0.1'); await once(origin, 'listening')
  const config = path.join(directory, 'tauri.test.json')
  if (server) await writeFile(config, JSON.stringify({
    build: { devUrl: `http://127.0.0.1:${server.httpServer.address().port}`, beforeDevCommand: null },
  }))
  const cli = path.join(path.dirname(require.resolve('@tauri-apps/cli/package.json')), 'tauri.js')
  const child = spawn(executable || process.execPath, executable ? [] : [cli, 'dev', '--no-watch', '--config', config], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      MITM_DESKTOP_TEST_DATA: directory,
      WEBVIEW2_USER_DATA_FOLDER: path.join(directory, 'webview'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output = (output + data.toString()).slice(-12000) })
  let browser
  t.after(async () => {
    for (const page of browser?.contexts()[0]?.pages() || []) {
      await page.evaluate(() => window.desktop?.stop()).catch(() => {})
    }
    await browser?.close().catch(() => {})
    if (child.exitCode === null) child.kill()
    await server?.close()
    await new Promise(resolve => origin.close(resolve))
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  try {
    await waitOn({ resources: [`http-get://127.0.0.1:${debugPort}/json/version`], timeout: 180000, interval: 250 })
  } catch (error) { throw new Error(`${error.message}\n${output}`) }
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`)
  const page = browser.contexts()[0].pages()[0]
  await page.waitForFunction(() => window.desktop?.runtime === 'tauri', { timeout: 30000 })
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  const metadata = await page.evaluate(() => window.desktop.engineOptions())
  assert.equal(metadata.options.http2.type, 'bool')
  assert.ok(Object.keys(metadata.options).length > 50)
  await page.evaluate(async port => {
    const current = await window.desktop.settings()
    await window.desktop.saveSettings({ ...current, captureProxy: true, captureLocal: false, port, nativeOptions: { anticache: true } })
  }, proxyPort)
  await page.reload()
  await page.getByRole('heading', { name: '尚无请求' }).waitFor()
  await page.locator('.capture-button').click()
  await page.getByRole('heading', { name: '等待请求' }).waitFor({ timeout: 40000 })
  await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: proxyPort,
      path: `http://127.0.0.1:${origin.address().port}/tauri-http`,
      headers: { host: `127.0.0.1:${origin.address().port}`, 'if-none-match': '"tauri-test"' },
    }, response => { response.resume(); response.on('end', resolve) }).on('error', reject)
  })
  const row = page.locator('.flow-table tbody tr:not(.virtual-spacer)').first()
  await row.waitFor()
  await row.click()
  await page.getByText('Tauri Rust 抓包验证', { exact: false }).waitFor()
  await page.getByRole('button', { name: '复制 cURL', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'cURL 已复制' }).waitFor()
  await page.getByRole('button', { name: /^报文头/ }).click()
  await page.locator('.header-entry').filter({ hasText: 'application/json' }).waitFor()
  await page.locator('.capture-button').click()
  await page.waitForFunction(async () => (await window.desktop.snapshot()).state.status === 'stopped')
  await page.locator('.capture-button').filter({ hasText: '开始抓包' }).waitFor()
  const snapshot = await page.evaluate(() => window.desktop.snapshot())
  assert.equal(snapshot.flows.length, 1)
  assert.equal(snapshot.flows[0].response.statusCode, 200)
  assert.equal(requestHeaders[0]['if-none-match'], undefined)
  await page.evaluate(() => window.desktop.start())
  const replayed = await page.evaluate(async url => {
    const tools = { breakpoints: [], mapLocal: [], mapRemote: [{ id: 'remote', enabled: true, filter: '~u /rust-remap', url }] }
    await window.desktop.saveTools(tools)
    const saved = await window.desktop.tools()
    const status = await window.desktop.control({ action: 'status' })
    const result = await window.desktop.control({ action: 'replay', requests: [{ method: 'GET', url, headers: [], body: '' }] })
    return { saved, status, result }
  }, `http://127.0.0.1:${origin.address().port}/rust-replay`)
  assert.equal(replayed.saved.mapRemote.length, 1)
  assert.equal(replayed.status.tools.mapRemote.length, 1)
  assert.equal(replayed.result.job.total, 1)
  await page.waitForFunction(async () => (await window.desktop.snapshot()).jobs.some(job => job.status === 'completed'))
  const replaySnapshot = await page.evaluate(() => window.desktop.snapshot())
  assert.equal(replaySnapshot.jobs[0].completed, 1)
  await page.evaluate(() => window.desktop.stop())
  await page.screenshot({ path: path.resolve(__dirname, '../artifacts/tauri-vue-capture.png') })
  await page.evaluate(() => window.desktop.close()).catch(() => {})
})

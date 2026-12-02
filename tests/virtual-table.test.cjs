const { test } = require('node:test')
const assert = require('node:assert/strict')
const { _electron: electron } = require('playwright-core')
const { mkdtemp, rm } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

// Exercise the current source through Vite's development server, without a build.
test('virtual request table bounds DOM rows, reaches the last request and resets after filtering', { timeout: 60000 }, async t => {
  const { createServer } = await import('vite')
  const server = await createServer({ server: { port: 0, strictPort: false, hmr: false } })
  await server.listen()
  const profile = await mkdtemp(path.join(os.tmpdir(), 'mitm-virtual-table-'))
  let desktop
  t.after(async () => {
    await desktop?.close()
    await server.close()
    await rm(profile, { recursive: true, force: true })
  })
  const environment = { ...process.env }
  delete environment.ELECTRON_RUN_AS_NODE
  desktop = await electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${profile}`], env: environment })
  await desktop.evaluate(({ ipcMain }) => {
    const message = { headers: [], httpVersion: 'HTTP/1.1', body: '', bodySize: 0,
      truncated: false, contentType: 'application/json', timestampStart: 1000, timestampEnd: 1000.01 }
    const flows = Array.from({ length: 10000 }, (_, i) => ({
      id: `virtual-${i}`,
      request: { ...message, method: 'GET', url: `https://example.com/item-${i}`,
        scheme: 'https', host: 'example.com', port: 443, path: `/item-${i}` },
      response: { ...message, statusCode: 200, reason: 'OK' }, error: null, client: '', server: '',
    }))
    ipcMain.removeHandler('proxy:snapshot')
    ipcMain.handle('proxy:snapshot', () => ({
      state: { status: 'stopped', port: 8080, error: null, executable: '' }, flows, logs: [],
    }))
  })
  const url = `http://127.0.0.1:${server.httpServer.address().port}`
  await desktop.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows()[0].loadURL(url), url)
  const page = await desktop.firstWindow()
  await page.locator('.virtual-table-scroll').waitFor()
  const rows = page.locator('tbody tr:not(.virtual-spacer)')
  assert.ok(await rows.count() < 100)
  assert.equal(await rows.first().evaluate(element => element.getBoundingClientRect().height), 32)
  await page.locator('.virtual-table-scroll').evaluate(element => { element.scrollTop = element.scrollHeight })
  await page.getByText('/item-9999', { exact: true }).waitFor()
  assert.ok(await rows.count() < 100)
  await page.getByText('/item-9999', { exact: true }).click()
  await page.locator('.inspector .url-text').filter({ hasText: '/item-9999' }).waitFor()
  const lastNumber = await rows.last().locator('td').first().innerText()
  assert.equal(lastNumber, '10000')
  await page.getByPlaceholder('搜索 URL、方法或状态码…').fill('item-1234')
  await page.getByText('/item-1234', { exact: true }).waitFor()
  assert.equal(await rows.count(), 1)
  assert.equal(await page.locator('.virtual-table-scroll').evaluate(element => element.scrollTop), 0)
  const retained = await page.evaluate(() => window.desktop.snapshot())
  assert.equal(retained.flows.length, 10000)
})

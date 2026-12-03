const { test } = require('node:test')
const assert = require('node:assert/strict')
const { _electron: electron } = require('playwright-core')
const http = require('node:http')
const { once } = require('node:events')
const { mkdtemp, rm, writeFile, readFile } = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')

test('Vue debug UI edits/replays, compares, saves rules and resumes a breakpoint', { timeout: 90000 }, async t => {
  const { createServer } = await import('vite')
  const server = await createServer({ server: { port: 0, strictPort: false, hmr: false } })
  await server.listen()
  const profile = await mkdtemp(path.join(os.tmpdir(), 'mitm-debug-ui-'))
  const records = []
  const sockets = new Set()
  const origin = http.createServer((req, res) => {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => { records.push({ path: req.url, method: req.method, body }); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ path: req.url, body })) })
  }).listen(0, '127.0.0.1')
  origin.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
  origin.on('upgrade', (req, socket) => {
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    socket.write(Buffer.concat([Buffer.from([0x81, 8]), Buffer.from('hello-ui')]))
    socket.write(Buffer.from([0x82, 3, 0, 1, 255]))
  })
  await once(origin, 'listening')
  const portServer = http.createServer().listen(0, '127.0.0.1')
  await once(portServer, 'listening')
  const port = portServer.address().port
  await new Promise(resolve => portServer.close(resolve))
  const env = { ...process.env, MITM_DESKTOP_DEV_URL: `http://127.0.0.1:${server.httpServer.address().port}` }
  delete env.ELECTRON_RUN_AS_NODE
  let app
  t.after(async () => {
    await app?.close()
    await server.close()
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => origin.close(resolve))
    await rm(profile, { recursive: true, force: true })
  })
  app = await electron.launch({ args: [path.resolve(__dirname, '..'), '--dev', `--user-data-dir=${profile}`], env })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.getByRole('heading', { name: '尚无请求' }).waitFor()
  await page.evaluate(async port => {
    const settings = await window.desktop.settings()
    await window.desktop.saveSettings({ ...settings, captureProxy: true, captureLocal: false, port })
    await window.desktop.start()
  }, port)
  const base = `http://127.0.0.1:${origin.address().port}`
  const get = url => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: url, headers: { host: new URL(url).host } }, response => {
      response.resume(); response.on('end', () => resolve(response.statusCode))
    }).on('error', reject)
  })
  await get(base + '/baseline')
  const row = page.locator('.flow-table tbody tr:not(.virtual-spacer)').filter({ hasText: '/baseline' })
  await row.click()
  await page.getByRole('button', { name: '编辑重发', exact: true }).click()
  await page.getByLabel('请求方法', { exact: true }).fill('POST')
  await page.getByLabel('请求地址', { exact: true }).fill(base + '/changed')
  await page.getByLabel('编辑报文头', { exact: true }).fill('Content-Type: application/json')
  await page.getByLabel('编辑正文', { exact: true }).fill('{"edited":true}')
  await page.getByRole('button', { name: '发送请求', exact: true }).click()
  const changed = page.locator('.flow-table tbody tr:not(.virtual-spacer)').filter({ hasText: '/changed' })
  await changed.waitFor()
  assert.ok(records.some(record => record.method === 'POST' && record.body === '{"edited":true}'))
  await row.click()
  await page.getByRole('button', { name: '设为对比基准', exact: true }).click()
  await changed.click()
  await page.getByRole('button', { name: '与基准对比', exact: true }).click()
  await page.getByRole('button', { name: '基本信息', exact: true }).click()
  await page.locator('.compare-table .changed').first().waitFor()
  await page.locator('.modal-actions').getByRole('button', { name: '关闭', exact: true }).click()

  await page.locator('.app-menu').getByRole('button', { name: '调试规则', exact: true }).click()
  await page.getByRole('button', { name: '添加规则', exact: true }).click()
  await page.getByLabel('匹配条件', { exact: true }).fill('~u /paused-ui')
  await page.getByRole('button', { name: '保存规则', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const waiting = get(base + '/paused-ui')
  await page.locator('.flow-table tbody tr').filter({ hasText: '/paused-ui' }).click()
  await page.locator('.breakpoint-bar').waitFor()
  await page.screenshot({ path: path.resolve(__dirname, '../artifacts/debug-breakpoint.png') })
  assert.equal(records.some(record => record.path === '/paused-ui'), false)
  await page.getByRole('button', { name: '继续', exact: true }).click()
  assert.equal(await waiting, 200)
  await page.locator('.breakpoint-bar').waitFor({ state: 'hidden' })
  await page.locator('.app-menu').getByRole('button', { name: '重放任务', exact: true }).click()
  await page.getByText('已完成', { exact: true }).waitFor()
  await page.locator('.modal-heading').getByRole('button', { name: '关闭', exact: true }).click()
  await new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path: base + '/socket-ui',
      headers: { host: new URL(base).host, upgrade: 'websocket', connection: 'Upgrade',
        'sec-websocket-key': crypto.randomBytes(16).toString('base64'), 'sec-websocket-version': '13' } })
    request.on('upgrade', (_res, socket) => { sockets.add(socket); socket.on('error', () => {}); socket.resume(); resolve() })
    request.on('error', reject); request.end()
  })
  await page.locator('.flow-table tbody tr').filter({ hasText: '/socket-ui' }).click()
  await page.getByRole('button', { name: /^消息/ }).click()
  await page.locator('.websocket-payload pre').filter({ hasText: '00 01 ff' }).waitFor()
  await page.locator('.websocket-table tbody tr').first().click()
  await page.locator('.websocket-payload pre').filter({ hasText: 'hello-ui' }).waitFor()

  // The new import path uses the same native dialogs as the other backend.
  await page.getByRole('button', { name: '导入 cURL', exact: true }).click()
  await page.getByLabel('cURL 命令').fill(`curl '${base}/curl-ui' --json '{"curl":true}'`)
  await page.getByRole('button', { name: '解析并编辑', exact: true }).click()
  await page.getByRole('button', { name: '发送请求', exact: true }).click()
  await page.locator('.flow-table tbody tr').filter({ hasText: '/curl-ui' }).click()
  assert.ok(records.some(record => record.path === '/curl-ui' && record.body === '{"curl":true}'))

  const bodyFile = path.join(profile, 'saved-body.bin')
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
  }, bodyFile)
  await page.getByRole('button', { name: '正文另存为', exact: true }).click()
  await page.getByText(`正文已保存：${bodyFile}`, { exact: true }).waitFor()
  assert.match(await readFile(bodyFile, 'utf8'), /curl-ui/)

  await page.getByLabel('mitmproxy 过滤表达式').fill('~m POST & ~u curl-ui')
  await page.getByRole('button', { name: '应用快照', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.flow-table tbody tr:not(.virtual-spacer)').length === 1)
  await page.getByTitle('清除所有过滤', { exact: true }).click()
  await page.evaluate(() => window.desktop.stop())

  const harFile = path.join(profile, 'import.har')
  const jwt = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"name":"张三","exp":1800000000}').toString('base64url')}.c2ln`
  await writeFile(harFile, JSON.stringify({ log: { entries: [{
    startedDateTime: '2026-01-01T00:00:00Z',
    request: { method: 'GET', url: 'http://imported.test/from-har', headers: [] },
    response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'text/plain', text: 'HAR imported' } },
  }, {
    startedDateTime: '2026-01-01T00:00:01Z',
    request: { method: 'POST', url: 'http://imported.test/format-ui', headers: [], postData: { mimeType: 'application/jwt', text: jwt } },
    response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'application/x-www-form-urlencoded', text: 'x=1&x=2' } },
  }, {
    startedDateTime: '2026-01-01T00:00:02Z',
    request: { method: 'GET', url: 'http://imported.test/xml-ui', headers: [] },
    response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'application/xml', text: '<root><item id="1">hello</item><note>before <b>bold</b> after</note></root>' } },
  }] } }))
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, harFile)
  await page.getByRole('button', { name: '导入 HAR', exact: true }).click()
  await page.locator('.flow-table tbody tr').filter({ hasText: '/from-har' }).click()
  await page.locator('.body-code').filter({ hasText: 'HAR imported' }).waitFor()
  assert.equal((await page.evaluate(() => window.desktop.snapshot())).flows.length, 3)
  await page.locator('.flow-table tbody tr').filter({ hasText: '/format-ui' }).click()
  const formatSelect = page.getByRole('combobox', { name: '正文预览格式', exact: true })
  assert.equal(await formatSelect.inputValue(), 'auto')
  assert.equal(await formatSelect.locator('option:checked').textContent(), '自动（表单）')

  assert.equal(await page.locator('.content-preview tbody tr').count(), 2)
  await page.locator('.message-switch').getByRole('button', { name: '请求', exact: true }).click()
  assert.equal(await formatSelect.locator('option:checked').textContent(), '自动（JWT）')
  await page.getByText('JWT 仅解码展示，未验证签名。', { exact: true }).waitFor()
  await page.locator('.content-preview').filter({ hasText: '张三' }).waitFor()
  await page.locator('.format-switch').getByRole('button', { name: '原始', exact: true }).click()
  assert.equal(await page.getByRole('textbox', { name: '原始正文', exact: true }).textContent(), jwt)
  await formatSelect.selectOption('jwt')
  await page.locator('.content-preview').filter({ hasText: '张三' }).waitFor()
  await page.locator('.message-switch').getByRole('button', { name: '响应', exact: true }).click()
  assert.equal(await formatSelect.locator('option:checked').textContent(), '自动（表单）')

  await page.locator('.flow-table tbody tr').filter({ hasText: '/xml-ui' }).click()
  assert.equal(await formatSelect.locator('option:checked').textContent(), '自动（XML）')
  await page.locator('.xml-code .cm-line span').filter({ hasText: 'root' }).first().waitFor()
  assert.deepEqual(await page.locator('.xml-code .cm-line').allTextContents(), ['<root>', '  <item id="1">hello</item>', '  <note>before <b>bold</b> after</note>', '</root>'])
  assert.ok(await page.locator('.xml-code .cm-foldGutter').count())
  const xmlView = page.getByRole('textbox', { name: 'XML 预览', exact: true })
  assert.equal(await xmlView.getAttribute('contenteditable'), 'false')
  await xmlView.click()
  await xmlView.press('Control+f')
  await page.locator('.xml-code .cm-search input[name="search"]').fill('hello')
  await page.locator('.xml-code .cm-search input[name="search"]').press('Enter')
  await page.locator('.xml-code .cm-searchMatch').first().waitFor()
  await page.locator('.xml-code .cm-search input[name="search"]').press('Escape')
  const wrap = page.getByRole('checkbox', { name: '自动换行', exact: true })
  await wrap.check()
  await page.waitForFunction(() => !!document.querySelector('.xml-code .cm-lineWrapping'))
  await page.locator('.format-switch').getByRole('button', { name: '原始', exact: true }).click()
  assert.match(await page.getByRole('textbox', { name: '原始正文', exact: true }).textContent(), /^<root><item/)
  assert.equal(await wrap.isChecked(), true)
  assert.equal(await page.getByRole('textbox', { name: '原始正文', exact: true }).evaluate(element => getComputedStyle(element).whiteSpace), 'pre-wrap')
  await formatSelect.selectOption('code:JavaScript')
  await page.getByRole('textbox', { name: 'JavaScript 预览', exact: true }).waitFor()
  await page.locator('[class~="language-code:JavaScript"] .cm-line span').first().waitFor()
  await formatSelect.selectOption('code:CSS')
  await page.getByRole('textbox', { name: 'CSS 预览', exact: true }).waitFor()
  await page.locator('[class~="language-code:CSS"] .cm-line span').first().waitFor()
  await page.locator('.flow-table tbody tr').filter({ hasText: '/format-ui' }).click()
  assert.equal(await wrap.isChecked(), true)
  await page.locator('.message-switch').getByRole('button', { name: '请求', exact: true }).click()
  assert.equal(await wrap.isChecked(), true)
  assert.equal(await page.locator('.content-preview .cm-lineWrapping').count(), 2)
  await page.getByRole('button', { name: '关闭详情', exact: true }).click()
  await page.locator('.flow-table tbody tr').filter({ hasText: '/xml-ui' }).click()
  assert.equal(await page.getByRole('checkbox', { name: '自动换行', exact: true }).isChecked(), true)
  await wrap.uncheck()
  await page.waitForFunction(() => !document.querySelector('.body-code .cm-lineWrapping'))

  await page.locator('.app-menu').getByRole('button', { name: '代理', exact: true }).click()
  await page.getByRole('tab', { name: '自动规则', exact: true }).click()
  const rules = page.locator('.tool-rule-list').filter({ has: page.getByRole('heading', { name: '请求阻断', exact: true }) })
  await rules.getByRole('button', { name: '添加规则', exact: true }).click()
  await rules.getByLabel('匹配条件', { exact: true }).fill('~u /blocked-ui')
  await page.getByRole('button', { name: '保存设置', exact: true }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual((await page.evaluate(() => window.desktop.settings())).nativeOptions.block_list, ['|~u /blocked-ui|403'])
  assert.deepEqual(errors, [])
})

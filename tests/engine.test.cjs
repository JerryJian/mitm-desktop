const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const net = require('node:net')
const { once } = require('node:events')
const { mkdtemp, rm, readFile } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { spawn, execFile } = require('node:child_process')
const { promisify } = require('node:util')
const readline = require('node:readline')
const { ProxyEngine, toHar, findExecutable } = require('../src-electron/engine.cjs')
const { captureArgs, captureSettings } = require('../src-electron/capture-config.cjs')
const { discoverOptions, validateNativeOptions } = require('../src-electron/options.cjs')
const { validateSession } = require('../src-electron/session.cjs')

async function freePort() {
  const server = net.createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}

function sampleFlow(id, url = 'example.com:443') {
  const message = { headers: [], httpVersion: 'HTTP/1.1', body: '', bodySize: 0,
    truncated: false, contentType: '', timestampStart: 1000, timestampEnd: 1000.01 }
  return {
    id, request: { ...message, method: 'CONNECT', url, host: 'example.com', port: 443, path: '', scheme: '' },
    response: { ...message, timestampStart: 1000.02, timestampEnd: 1000.03, statusCode: 200, reason: 'OK' },
    error: null, client: '', server: '',
  }
}

test('imported WebSocket captures cannot retain expired interception controls', () => {
  const flow = { ...sampleFlow('saved-ws'), breakpoint: 'request',
    websocket: { messages: [], closed: false, holding: true, pending: [0] } }
  const [restored] = validateSession({ format: 'mitm-desktop-session', version: 1, flows: [flow] })
  assert.equal(restored.breakpoint, null)
  assert.equal(restored.websocket.closed, true)
  assert.equal(restored.websocket.holding, false)
  assert.deepEqual(restored.websocket.pending, [])
})

test('sessions retain more than 2000 requests and round-trip nonstandard request targets', () => {
  const engine = new ProxyEngine({ addonPath: '', vendorDir: '', confdir: '' })
  for (let i = 0; i < 3005; i++) engine.accept(sampleFlow(`flow-${i}`))
  engine.accept({ ...sampleFlow('flow-0'), error: 'updated' })
  assert.equal(engine.flows.size, 3005)
  const flows = [...engine.flows.values()]
  assert.equal(flows[0].id, 'flow-0')
  assert.equal(flows[0].error, 'updated')
  const restored = validateSession(JSON.parse(JSON.stringify({ format: 'mitm-desktop-session', version: 1, flows })))
  assert.equal(restored.length, 3005)
  const targets = ['example.com:443', 'wss://example.com/chat?x=1&x=2', '/relative?x=1', '', 'invalid URL %', 'https://[::1]:443/']
  const archive = toHar(targets.map((url, i) => sampleFlow(`target-${i}`, url)))
  assert.equal(archive.log.entries.length, targets.length)
  for (const entry of archive.log.entries) {
    assert.ok(new URL(entry.request.url).hostname)
    assert.ok(Number.isFinite(entry.time))
    assert.equal(entry.time, Object.values(entry.timings).reduce((a, b) => a + b, 0))
  }
  assert.equal(archive.log.entries[0].request._originalUrl, 'example.com:443')
  assert.equal(archive.log.entries[0].request.url, 'https://example.com/')
  assert.equal(archive.log.entries[1].request.queryString.length, 2)
})

test('full streamed response bodies beyond previous preview limits are retained and exportable', { timeout: 60000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-desktop-body-'))
  const content = Buffer.alloc(3 * 1024 * 1024 + 17, 65)
  content.write('complete-body-end', content.length - 17)
  const origin = http.createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': content.length })
      res.end(content)
    })
  })
  origin.listen(0, '127.0.0.1')
  await once(origin, 'listening')
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'),
    vendorDir: path.resolve(__dirname, '../vendor'), confdir })
  t.after(async () => {
    await engine.stop()
    await new Promise(resolve => origin.close(resolve))
    await rm(confdir, { recursive: true, force: true })
  })
  const port = await freePort()
  await engine.start({ port })
  const captured = new Promise(resolve => {
    const listener = flow => { if (flow.response) { engine.off('flow', listener); resolve(flow) } }
    engine.on('flow', listener)
  })
  const result = await fetchViaProxy(port, `http://127.0.0.1:${origin.address().port}/large-body`, '{}')
  assert.equal(result.status, 200)
  const flow = await captured
  assert.equal(flow.response.bodySize, content.length)
  assert.equal(flow.response.truncated, false)
  assert.deepEqual(Buffer.from(flow.response.body, 'base64'), content)
  const restored = validateSession(JSON.parse(JSON.stringify({
    format: 'mitm-desktop-session', version: 1, flows: [flow],
  })))
  assert.equal(restored[0].response.body, flow.response.body)
  assert.deepEqual(Buffer.from(toHar(restored).log.entries[0].response.content.text, 'base64'), content)
})

function fetchViaProxy(port, url, body, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port, path: url, method: 'POST',
      headers: { host: new URL(url).host, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...extraHeaders },
    }, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString() }))
    })
    req.setTimeout(10000, () => req.destroy(new Error('Request timed out')))
    req.on('error', reject)
    req.end(body)
  })
}

test('real mitmdump captures request/response, exports HAR, stops, and reports port conflicts', { timeout: 90000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-desktop-test-'))
  const origin = http.createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      res.writeHead(201, { 'Content-Type': 'application/json', 'X-Integration-Test': 'yes' })
      res.end(JSON.stringify({ echoed: JSON.parse(Buffer.concat(chunks)), path: req.url, greeting: '你好，mitmproxy' }))
    })
  })
  origin.listen(0, '127.0.0.1')
  await once(origin, 'listening')
  const engine = new ProxyEngine({
    addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'),
    vendorDir: path.resolve(__dirname, '../vendor'), confdir,
  })
  t.after(async () => {
    await engine.stop()
    await new Promise(resolve => origin.close(resolve))
    await rm(confdir, { recursive: true, force: true })
  })
  const port = await freePort()
  const states = []
  engine.on('state', state => states.push(state.status))
  await engine.start({ port })
  assert.equal(engine.state.status, 'running')
  const received = new Promise(resolve => {
    const listener = flow => {
      if (flow.response) { engine.off('flow', listener); resolve(flow) }
    }
    engine.on('flow', listener)
  })
  const url = `http://127.0.0.1:${origin.address().port}/echo?tag=one&tag=two`
  const result = await fetchViaProxy(port, url, '{"hello":"世界"}')
  assert.equal(result.status, 201)
  assert.equal(JSON.parse(result.body).echoed.hello, '世界')
  const flow = await received
  assert.equal(flow.request.url, url)
  assert.equal(flow.request.method, 'POST')
  assert.equal(flow.response.statusCode, 201)
  assert.equal(JSON.parse(Buffer.from(flow.request.body, 'base64')).hello, '世界')
  assert.equal(JSON.parse(Buffer.from(flow.response.body, 'base64')).greeting, '你好，mitmproxy')
  assert.equal(flow.error, null)
  assert.equal(engine.flows.size, 1, 'request and response update a single flow')
  const har = toHar([...engine.flows.values()])
  assert.equal(har.log.version, '1.2')
  assert.deepEqual(har.log.entries[0].request.queryString, [{ name: 'tag', value: 'one' }, { name: 'tag', value: 'two' }])
  assert.equal(har.log.entries[0].response.content.encoding, 'base64')
  assert.equal(har.log.entries[0].response.content.text, flow.response.body)
  assert.ok(har.log.entries[0].time >= 0)
  await engine.stop()
  assert.equal(engine.child, null)
  assert.equal(engine.state.status, 'stopped')
  assert.deepEqual(states.slice(0, 4), ['starting', 'running', 'stopping', 'stopped'])
  await assert.rejects(engine.start({ port: origin.address().port }))
  if (engine.child) await once(engine.child, 'close')
  assert.equal(engine.state.status, 'error')
  engine.clear()
  assert.equal(engine.flows.size, 0)
})

test('invalid port and missing configured executable return actionable errors', async () => {
  const engine = new ProxyEngine({ addonPath: '', vendorDir: '', confdir: '' })
  await assert.rejects(engine.start({ port: 80 }), /1024/)
  await assert.rejects(engine.start({ port: 65536 }), /65535/)
  assert.throws(() => findExecutable('not-an-absolute-path'), /绝对路径/)
})

test('capture modes preserve regular compatibility and support local-only and combined capture', () => {
  assert.deepEqual(captureArgs({ port: 8080 }), ['--mode', 'regular@127.0.0.1:8080'])
  assert.deepEqual(captureArgs({ port: 8080, captureProxy: false, captureLocal: true }), ['--mode', 'local'])
  assert.deepEqual(captureArgs({ port: 8080, captureProxy: false, captureLocal: true, localTargets: 'chrome.exe, 1234' }), ['--mode', 'local:chrome.exe,1234'])
  assert.deepEqual(captureArgs({ port: 8080, captureProxy: true, captureLocal: true, localTargets: '!curl.exe' }), ['--mode', 'regular@127.0.0.1:8080', '--mode', 'local:!curl.exe'])
  assert.throws(() => captureArgs({ captureProxy: false, captureLocal: false }), /至少启用/)
  assert.throws(() => captureSettings({ localTargets: 'chrome.exe,,123' }), /空项/)
  assert.throws(() => captureSettings({ localTargets: 'chrome@8080' }), /无效/)
  assert.deepEqual(captureArgs({ port: 8080, upstreamEnabled: true, upstreamUrl: 'http://127.0.0.1:7890' }),
    ['--mode', 'upstream:http://127.0.0.1:7890@127.0.0.1:8080'])
  assert.throws(() => captureSettings({ port: 8080, upstreamEnabled: true, upstreamUrl: 'http://localhost:8080' }), /循环/)
  assert.throws(() => captureSettings({ upstreamEnabled: true, upstreamUrl: 'socks5://localhost:1080' }), /HTTP\/HTTPS/)
  assert.throws(() => captureSettings({ upstreamEnabled: true, upstreamUrl: 'http://name:password@localhost:7890' }), /账号密码/)
  assert.deepEqual(captureArgs({ port: 8080, captureProxy: false, extraModes: ['socks5@1080', 'dns@5353'] }), ['--mode', 'socks5@1080', '--mode', 'dns@5353', '--listen-host', '127.0.0.1'])
})

test('mitmdump validates proxy plus local without assigning the proxy port to local capture', { timeout: 30000 }, async () => {
  const run = promisify(execFile)
  const executable = findExecutable('', path.resolve(__dirname, '../vendor'))
  await assert.rejects(run(executable, ['--options', '--mode', 'regular', '--listen-host', '127.0.0.1',
    '--listen-port', '8080', '--mode', 'local'], { windowsHide: true, timeout: 10000 }),
    error => /Cannot spawn multiple servers on the same address/.test(error.stderr))
  for (const settings of [
    { port: 8080, captureProxy: true, captureLocal: true },
    { port: 8080, captureProxy: true, captureLocal: true, upstreamEnabled: true, upstreamUrl: 'http://127.0.0.1:7890' },
    { port: 8080, captureProxy: true, captureLocal: true, extraModes: ['socks5'] },
  ]) {
    // --options validates the real engine configuration without starting a local
    // redirector, loading a driver or intercepting any user's applications.
    const args = captureArgs(settings)
    assert.ok(!args.includes('--listen-port'))
    await run(executable, ['--options', ...args], { windowsHide: true, timeout: 10000 })
  }
})

test('installed engine options expose real types and validate native overrides', { timeout: 30000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-desktop-schema-'))
  t.after(() => rm(confdir, { recursive: true, force: true }))
  const schema = await discoverOptions(findExecutable('', path.resolve(__dirname, '../vendor')),
    path.resolve(__dirname, '../proxy/options_schema.py'), confdir)
  assert.ok(Object.keys(schema.options).length > 50)
  assert.equal(schema.options.http2.type, 'bool')
  assert.ok(schema.options.mode.managed)
  assert.equal(schema.options.scripts.managed, null)
  assert.deepEqual(validateNativeOptions({ anticache: true, ignore_hosts: ['example.com'], body_size_limit: null }, schema),
    { anticache: true, ignore_hosts: ['example.com'], body_size_limit: null })
  assert.throws(() => validateNativeOptions({ http2: 'true' }, schema), /类型/)
  assert.throws(() => validateNativeOptions({ connection_strategy: 'not-a-choice' }, schema), /可选值/)
  assert.throws(() => validateNativeOptions({ missing_option: true }, schema), /不支持/)
  assert.throws(() => validateNativeOptions({ mode: ['regular'] }, schema), /桌面应用管理/)
})

test('HTTP requests reach the configured upstream, including targets that cannot resolve directly', { timeout: 60000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-desktop-upstream-'))
  const seen = []
  const upstream = http.createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      seen.push({ url: req.url, method: req.method, body: Buffer.concat(chunks).toString(), headers: req.headers })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ via: 'test-upstream', echoed: JSON.parse(Buffer.concat(chunks)) }))
    })
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const engine = new ProxyEngine({
    addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'),
    vendorDir: path.resolve(__dirname, '../vendor'), confdir,
  })
  t.after(async () => {
    await engine.stop()
    await new Promise(resolve => upstream.close(resolve))
    await rm(confdir, { recursive: true, force: true })
  })
  const port = await freePort()
  await engine.start({
    port, upstreamEnabled: true, upstreamUrl: `http://127.0.0.1:${upstream.address().port}`,
    nativeOptions: { anticache: true, anticomp: true, hardump: path.join(confdir, 'automatic.har') },
  })
  const result = await fetchViaProxy(port, 'http://upstream-only.invalid/test?q=1', '{"hello":"上游代理"}', {
    'if-none-match': '"test-etag"', 'accept-encoding': 'gzip',
  })
  assert.equal(result.status, 200)
  assert.equal(JSON.parse(result.body).via, 'test-upstream')
  assert.equal(seen[0].url, 'http://upstream-only.invalid/test?q=1')
  assert.equal(seen[0].method, 'POST')
  assert.equal(JSON.parse(seen[0].body).hello, '上游代理')
  assert.equal(seen[0].headers['if-none-match'], undefined)
  assert.equal(seen[0].headers['accept-encoding'], 'identity')
  await engine.stop()
  const automaticHar = JSON.parse(await readFile(path.join(confdir, 'automatic.har'), 'utf8'))
  assert.equal(automaticHar.log.entries[0].response.status, 200)
  const unavailablePort = await freePort()
  await engine.start({ port, upstreamEnabled: true, upstreamUrl: `http://127.0.0.1:${unavailablePort}` })
  const failed = await fetchViaProxy(port, 'http://upstream-only.invalid/test', '{}')
  assert.equal(failed.status, 502)
  assert.equal(seen.length, 1)
})

test('transparent HTTP forwarding uses the addon upstream CONNECT route', { timeout: 60000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-desktop-tunnel-'))
  const sockets = new Set()
  const track = socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); return socket }
  const origin = http.createServer((_req, res) => { res.end('transparent-upstream-ok') })
  origin.on('connection', track)
  origin.listen(0, '127.0.0.1')
  await once(origin, 'listening')
  const destination = `127.0.0.1:${origin.address().port}`
  const tunnels = []
  const upstream = http.createServer((_req, res) => { res.writeHead(500); res.end('CONNECT required') })
  upstream.on('connection', track)
  upstream.on('connect', (req, client, head) => {
    if (req.url !== destination) { client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return }
    tunnels.push(req.url)
    const remote = track(net.connect(origin.address().port, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) remote.write(head)
      client.pipe(remote); remote.pipe(client)
    }))
    remote.on('error', () => client.destroy())
    client.on('error', () => remote.destroy())
    client.once('close', () => remote.destroy())
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const port = await freePort()
  // Reverse capture exercises the same transparent HTTP layer used by local
  // capture, without loading an OS redirector or capturing other applications.
  const child = spawn(findExecutable('', path.resolve(__dirname, '../vendor')), [
    '-q', '--mode', `reverse:http://${destination}`, '--listen-host', '127.0.0.1', '--listen-port', String(port),
    '--set', `confdir=${confdir}`, '--set', 'connection_strategy=lazy', '--set', 'upstream_cert=false',
    '-s', path.resolve(__dirname, '../proxy/desktop_addon.py'),
  ], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', MITM_DESKTOP_UPSTREAM_PROXY: `http://127.0.0.1:${upstream.address().port}` },
  })
  const lines = readline.createInterface({ input: child.stdout })
  let stderr = ''
  child.stderr.on('data', chunk => { stderr += chunk.toString() })
  let timer
  t.after(async () => {
    clearTimeout(timer)
    if (child.exitCode === null) { const closed = once(child, 'close'); child.kill(); await closed }
    lines.close()
    for (const socket of sockets) socket.destroy()
    await Promise.all([new Promise(resolve => origin.close(resolve)), new Promise(resolve => upstream.close(resolve))])
    await rm(confdir, { recursive: true, force: true })
  })
  await new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Transparent capture startup timeout: ${stderr}`)), 20000)
    child.once('error', reject)
    child.once('close', () => reject(new Error(`Transparent capture exited: ${stderr}`)))
    lines.on('line', line => { if (line.startsWith('@mitm-desktop:') && JSON.parse(line.slice(14)).type === 'ready') { clearTimeout(timer); resolve() } })
  })
  const result = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/transparent-test' }, res => {
      let body = ''
      res.on('data', chunk => { body += chunk.toString() })
      res.on('end', () => resolve({ status: res.statusCode, body }))
    }).on('error', reject)
  })
  assert.equal(result.status, 200)
  assert.equal(result.body, 'transparent-upstream-ok')
  assert.deepEqual(tunnels, [destination])
})

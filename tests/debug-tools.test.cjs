const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const crypto = require('node:crypto')
const { once } = require('node:events')
const { mkdtemp, writeFile, rm } = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { ProxyEngine } = require('../src-electron/engine.cjs')
const { saveTools, loadTools } = require('../src-electron/tools.cjs')

async function freePort() {
  const server = http.createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}
function flowEvent(engine, predicate) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { engine.off('flow', listener); reject(new Error('等待流量事件超时')) }, 10000)
    const listener = flow => { if (predicate(flow)) { clearTimeout(timer); engine.off('flow', listener); resolve(flow) } }
    engine.on('flow', listener)
  })
}
function jobEvent(engine) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { engine.off('job', listener); reject(new Error('等待重放任务超时')) }, 15000)
    const listener = job => { if (['completed', 'failed', 'cancelled'].includes(job.status)) { clearTimeout(timer); engine.off('job', listener); resolve(job) } }
    engine.on('job', listener)
  })
}
function fetchProxy(port, url) {
  return new Promise((resolve, reject) => {
    const request = http.get({ host: '127.0.0.1', port, path: url, headers: { host: new URL(url).host } }, res => {
      let body = ''
      res.on('data', data => { body += data })
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    request.setTimeout(10000, () => request.destroy(new Error('HTTP timeout')))
    request.on('error', reject)
  })
}
const emptyTools = () => ({ breakpoints: [], mapLocal: [], mapRemote: [] })
const encode = text => Buffer.from(text).toString('base64')

test('real engine supports replay, request/response breakpoints, mapping and WebSocket messages', { timeout: 90000 }, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mitm-debug-'))
  const received = []
  const sockets = new Set()
  const origin = http.createServer((req, res) => {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      received.push({ path: req.url, method: req.method, body })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ path: req.url, method: req.method, body }))
    })
  })
  origin.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
  origin.on('upgrade', (req, socket) => {
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    socket.write(Buffer.concat([Buffer.from([0x81, 5]), Buffer.from('hello')]))
    socket.write(Buffer.from([0x82, 3, 0, 1, 255]))
    socket.on('data', () => {})
  })
  origin.listen(0, '127.0.0.1'); await once(origin, 'listening')
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'),
    vendorDir: path.resolve(__dirname, '../vendor'), confdir: directory })
  t.after(async () => {
    await engine.stop()
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => origin.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  const port = await freePort()
  await engine.start({ port })
  const base = `http://127.0.0.1:${origin.address().port}`
  assert.deepEqual((await engine.control({ action: 'status' })).tools, emptyTools())
  const jobDone = jobEvent(engine)
  await engine.control({ action: 'replay', requests: [{ method: 'POST', url: base + '/edited',
    headers: [['Content-Type', 'application/json']], body: encode('{"edited":true}'), sourceId: 'old-request' }], repeat: 2 })
  const job = await jobDone
  assert.equal(job.status, 'completed')
  assert.equal(job.completed, 2)
  assert.equal(received.filter(item => item.path === '/edited' && item.body === '{"edited":true}').length, 2,
    JSON.stringify({ received, job, flows: [...engine.flows.values()].map(flow => ({ error: flow.error, request: flow.request })) }))
  assert.equal(engine.flows.get(job.flowIds[0]).sourceId, 'old-request')
  const cancelled = jobEvent(engine)
  const batch = await engine.control({ action: 'replay', requests: [{ method: 'GET', url: base + '/cancel',
    headers: [], body: '' }], repeat: 10, interval: 100 })
  await engine.control({ action: 'cancelReplay', jobId: batch.job.id })
  const stopped = await cancelled
  assert.equal(stopped.status, 'cancelled')
  assert.ok(stopped.completed < stopped.total)
  await assert.rejects(engine.control({ action: 'replay', requests: [{ method: 'GET', url: base + '/invalid', headers: [], body: 'not base64!!' }] }), /Base64/)
  assert.ok((await engine.control({ action: 'status' })).jobs.length >= 2)

  await engine.control({ action: 'configure', tools: { ...emptyTools(),
    breakpoints: [{ id: 'req', enabled: true, stage: 'request', filter: '~u /pause' }] } })
  const requestPaused = flowEvent(engine, flow => flow.breakpoint === 'request')
  const pausedRequest = fetchProxy(port, base + '/pause')
  const pausedFlow = await requestPaused
  assert.equal(received.some(item => item.path === '/pause'), false)
  await engine.control({ action: 'resolve', flowId: pausedFlow.id, stage: 'request',
    edit: { method: 'PUT', url: base + '/released', headers: [['content-type', 'text/plain']], body: encode('changed') } })
  assert.equal(JSON.parse((await pausedRequest).body).body, 'changed')
  const dropEvent = flowEvent(engine, flow => flow.breakpoint === 'request')
  const dropped = fetchProxy(port, base + '/pause-drop').catch(() => ({ status: 0 }))
  const dropFlow = await dropEvent
  const droppedAt = Date.now()
  await engine.control({ action: 'resolve', flowId: dropFlow.id, stage: 'request', drop: true })
  assert.notEqual((await dropped).status, 200)
  assert.ok(Date.now() - droppedAt < 3000, 'terminating a breakpoint should wake its suspended hook immediately')
  assert.equal(received.some(item => item.path === '/pause-drop'), false)

  await engine.control({ action: 'configure', tools: { ...emptyTools(),
    breakpoints: [{ id: 'res', enabled: true, stage: 'response', filter: '~u /response' }] } })
  const responsePaused = flowEvent(engine, flow => flow.breakpoint === 'response')
  const responseRequest = fetchProxy(port, base + '/response')
  const responseFlow = await responsePaused
  await engine.control({ action: 'resolve', flowId: responseFlow.id, stage: 'response',
    edit: { statusCode: 201, headers: [['content-type', 'text/plain']], body: encode('mocked response') } })
  assert.deepEqual(await responseRequest, { status: 201, body: 'mocked response' })

  const localFile = path.join(directory, 'local.json')
  await writeFile(localFile, '{"mapped":"local"}')
  await engine.control({ action: 'configure', tools: { breakpoints: [],
    mapLocal: [{ id: 'local', enabled: true, filter: '~u /local', file: localFile, statusCode: 202, contentType: 'application/json' }],
    mapRemote: [{ id: 'remote', enabled: true, filter: '~u /remote', url: base + '/target' }] } })
  assert.deepEqual(await fetchProxy(port, base + '/local'), { status: 202, body: '{"mapped":"local"}' })
  assert.equal(JSON.parse((await fetchProxy(port, base + '/remote')).body).path, '/target')
  await assert.rejects(engine.control({ action: 'configure', tools: { ...emptyTools(),
    breakpoints: [{ id: 'bad', enabled: true, stage: 'request', filter: '~invalid' }] } }), /无效|Invalid|Unknown/i)

  const wsMessages = flowEvent(engine, flow => flow.websocket?.messages.length >= 3)
  let wsSocket
  await new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path: base + '/socket',
      headers: { host: new URL(base).host, upgrade: 'websocket', connection: 'Upgrade',
        'sec-websocket-key': crypto.randomBytes(16).toString('base64'), 'sec-websocket-version': '13' } })
    request.on('upgrade', (_res, socket) => {
      wsSocket = socket
      sockets.add(socket); socket.on('error', () => {}); socket.resume()
      const content = Buffer.from('from-client'), mask = crypto.randomBytes(4)
      const masked = Buffer.from(content.map((byte, i) => byte ^ mask[i % 4]))
      socket.write(Buffer.concat([Buffer.from([0x81, 0x80 | content.length]), mask, masked]))
      resolve()
    })
    request.on('error', reject); request.end()
  })
  const ws = await wsMessages
  const serverText = ws.websocket.messages.find(message => message.isText && !message.fromClient)
  const binary = ws.websocket.messages.find(message => !message.isText)
  const clientText = ws.websocket.messages.find(message => message.fromClient)
  assert.equal(Buffer.from(serverText.content, 'base64').toString(), 'hello')
  assert.deepEqual(Buffer.from(binary.content, 'base64'), Buffer.from([0, 1, 255]))
  assert.equal(Buffer.from(clientText.content, 'base64').toString(), 'from-client')
  const injected = flowEvent(engine, flow => flow.websocket?.messages.some(message => Buffer.from(message.content, 'base64').toString() === 'injected'))
  await engine.control({ action: 'websocket', flowId: ws.id, operation: 'inject', content: encode('injected'), isText: true, toClient: true })
  await injected
  await engine.control({ action: 'websocket', flowId: ws.id, operation: 'hold', enabled: true })
  function sendWs(text) {
    const content = Buffer.from(text), mask = crypto.randomBytes(4)
    wsSocket.write(Buffer.concat([Buffer.from([0x81, 0x80 | content.length]), mask, Buffer.from(content.map((byte, i) => byte ^ mask[i % 4]))]))
  }
  const pending = flowEvent(engine, flow => flow.websocket?.pending?.length > 0)
  sendWs('before-edit')
  const intercepted = await pending
  const index = intercepted.websocket.pending[0]
  const edited = flowEvent(engine, flow => flow.websocket?.messages[index]?.content === encode('after-edit') && !flow.websocket.pending.length)
  await engine.control({ action: 'websocket', flowId: ws.id, operation: 'resolve', index, content: encode('after-edit') })
  await edited
  const pendingDrop = flowEvent(engine, flow => flow.websocket?.pending?.length > 0)
  sendWs('drop-me')
  const toDrop = await pendingDrop
  const dropIndex = toDrop.websocket.pending[0]
  const didDrop = flowEvent(engine, flow => flow.websocket?.messages[dropIndex]?.dropped && !flow.websocket.pending.length)
  await engine.control({ action: 'websocket', flowId: ws.id, operation: 'resolve', index: dropIndex, drop: true })
  await didDrop
  await engine.control({ action: 'websocket', flowId: ws.id, operation: 'hold', enabled: false })
  const persisted = { ...emptyTools(), mapLocal: [{ id: 'persisted', enabled: true, filter: '~u /persisted', file: localFile, statusCode: 200, contentType: 'application/json' }] }
  await saveTools(engine, persisted)
  assert.deepEqual(await loadTools(directory), persisted)
  await engine.stop()
  await engine.start({ port })
  assert.deepEqual((await engine.control({ action: 'status' })).tools, persisted)
  assert.equal((await fetchProxy(port, base + '/persisted')).body, '{"mapped":"local"}')
  const recorded = [...engine.flows.values()].find(flow => flow.response?.statusCode === 201)
  assert.ok(recorded)
  const count = received.length
  const replay = await engine.control({ action: 'serverReplay', flows: [recorded], reuse: true, extra: 'forward' })
  assert.equal(replay.serverReplayCount, 1)
  assert.equal((await fetchProxy(port, recorded.request.url)).body, 'mocked response')
  assert.equal(received.length, count)
  assert.equal((await engine.control({ action: 'serverReplay', stop: true })).serverReplayCount, 0)
})

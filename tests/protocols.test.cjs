const { test } = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { mkdtemp, rm } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const dgram = require('node:dgram')
const { ProxyEngine } = require('../src-electron/engine.cjs')
const net = require('node:net')

test('DNS query and response reach desktop and survive native flow export', { timeout: 30000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-dns-'))
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'), vendorDir: path.resolve(__dirname, '../vendor'), confdir })
  const client = dgram.createSocket('udp4')
  client.bind(0, '127.0.0.1'); await once(client, 'listening')
  const reservation = dgram.createSocket('udp4')
  reservation.bind(0, '127.0.0.1'); await once(reservation, 'listening')
  const port = reservation.address().port
  reservation.close(); await once(reservation, 'close')
  t.after(async () => { client.close(); await engine.stop(); await rm(confdir, { recursive: true, force: true }) })
  await engine.start({ captureProxy: false, captureLocal: false, extraModes: [`dns@${port}`] })
  const received = once(client, 'message')
  const query = Buffer.from('123401000001000000000000096c6f63616c686f73740000010001', 'hex')
  client.send(query, port, '127.0.0.1')
  await received
  const flow = await new Promise((resolve, reject) => {
    const match = [...engine.flows.values()].find(flow => flow.kind === 'dns' && flow.response)
    if (match) return resolve(match)
    const timer = setTimeout(() => reject(new Error(JSON.stringify(engine.logs))), 5000)
    engine.on('flow', flow => { if (flow.kind === 'dns' && flow.response) { clearTimeout(timer); resolve(flow) } })
  })
  assert.equal(flow.request.host, 'localhost')
  assert.equal(flow.protocolData.request.questions[0].type, 'A')
  assert.ok(flow.protocolData.response.answers.length)
  const archive = await engine.dataTask({ operation: 'writeNative', flows: [flow] })
  const restored = await engine.dataTask({ operation: 'readNative', content: archive.content })
  assert.equal(restored.flows[0].kind, 'dns')
})

for (const protocol of ['tcp', 'udp']) test(`${protocol} reverse capture preserves both message directions`, { timeout: 30000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-raw-'))
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'), vendorDir: path.resolve(__dirname, '../vendor'), confdir })
  const origin = protocol === 'tcp' ? net.createServer(socket => socket.on('data', data => socket.write(data))) : dgram.createSocket('udp4')
  if (protocol === 'tcp') origin.listen(0, '127.0.0.1')
  else { origin.on('message', (data, address) => origin.send(data, address.port, address.address)); origin.bind(0, '127.0.0.1') }
  await once(origin, 'listening')
  const reservation = net.createServer().listen(0, '127.0.0.1')
  await once(reservation, 'listening')
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  let client
  t.after(async () => {
    if (protocol === 'tcp') client?.destroy(); else client?.close()
    await engine.stop()
    if (protocol === 'tcp') await new Promise(resolve => origin.close(resolve)); else origin.close()
    await rm(confdir, { recursive: true, force: true })
  })
  await engine.start({ captureProxy: false, captureLocal: false, extraModes: [`reverse:${protocol}://127.0.0.1:${origin.address().port}@${port}`] })
  const captured = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(JSON.stringify(engine.logs))), 10000)
    engine.on('flow', flow => { if (flow.kind === protocol && flow.protocolData.messages.length >= 2) { clearTimeout(timer); resolve(flow) } })
  })
  if (protocol === 'tcp') {
    client = net.connect(port, '127.0.0.1'); await once(client, 'connect')
    const reply = once(client, 'data')
    client.write('raw-test'); await reply
  } else {
    client = dgram.createSocket('udp4'); client.bind(0, '127.0.0.1'); await once(client, 'listening')
    const reply = once(client, 'message')
    client.send(Buffer.from('raw-test'), port, '127.0.0.1'); await reply
  }
  const flow = await captured
  assert.deepEqual(flow.protocolData.messages.map(message => message.fromClient), [true, false])
  assert.equal(Buffer.from(flow.protocolData.messages[1].content, 'base64').toString(), 'raw-test')
})

test('WireGuard exposes a generated client configuration through the control channel', { timeout: 30000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-wireguard-'))
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'), vendorDir: path.resolve(__dirname, '../vendor'), confdir })
  const reservation = dgram.createSocket('udp4')
  reservation.bind(0, '127.0.0.1'); await once(reservation, 'listening')
  const port = reservation.address().port
  reservation.close(); await once(reservation, 'close')
  t.after(async () => { await engine.stop(); await rm(confdir, { recursive: true, force: true }) })
  await engine.start({ captureProxy: false, captureLocal: false, extraModes: [`wireguard@${port}`] })
  const status = await engine.control({ action: 'status' })
  const server = status.servers.find(server => server.type === 'wireguard')
  assert.equal(server.is_running, true)
  assert.ok(server.wireguard_conf.includes('[Interface]'))
  assert.ok(server.wireguard_conf.includes('PrivateKey = '))
  assert.ok(server.wireguard_conf.includes(`Endpoint = 127.0.0.1:${port}`))
})

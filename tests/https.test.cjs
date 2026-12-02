const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const tls = require('node:tls')
const net = require('node:net')
const { once } = require('node:events')
const { mkdtemp, readFile, rm } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { ProxyEngine } = require('../src-electron/engine.cjs')

for (const useUpstream of [false, true]) test(`HTTPS CONNECT validates the local CA and captures a decrypted response (${useUpstream ? 'via upstream' : 'direct'})`, { timeout: 60000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-desktop-https-'))
  const engine = new ProxyEngine({
    addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'),
    vendorDir: path.resolve(__dirname, '../vendor'), confdir,
  })
  const upstream = http.createServer()
  const sockets = new Set()
  const tunnels = []
  const track = socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); return socket }
  upstream.on('connection', track)
  upstream.on('connect', (request, client, head) => {
    if (request.url !== 'example.com:443') { client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return }
    tunnels.push(request.url)
    const remote = track(net.connect(443, 'example.com', () => {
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
  t.after(async () => {
    await engine.stop()
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => upstream.close(resolve))
    await rm(confdir, { recursive: true, force: true })
  })
  const portServer = http.createServer()
  portServer.listen(0, '127.0.0.1')
  await once(portServer, 'listening')
  const port = portServer.address().port
  await new Promise(resolve => portServer.close(resolve))
  const keylog = path.join(confdir, 'tls-keys.log')
  await engine.start({ port, upstreamEnabled: useUpstream, upstreamUrl: `http://127.0.0.1:${upstream.address().port}`, tlsKeyLog: keylog })
  const ca = await readFile(path.join(confdir, 'mitmproxy-ca-cert.pem'))
  const result = await new Promise((resolve, reject) => {
    const connect = http.request({ host: '127.0.0.1', port, method: 'CONNECT', path: 'example.com:443' })
    connect.setTimeout(20000, () => connect.destroy(new Error('CONNECT timeout')))
    connect.on('error', reject)
    connect.on('connect', (response, socket) => {
      if (response.statusCode !== 200) { socket.destroy(); reject(new Error(`CONNECT ${response.statusCode}`)); return }
      const secure = tls.connect({ socket, servername: 'example.com', ca })
      t.after(() => secure.destroy())
      secure.setTimeout(20000, () => secure.destroy(new Error('TLS response timeout')))
      secure.on('error', reject)
      let data = ''
      let issuer = ''
      secure.on('secureConnect', () => {
        assert.equal(secure.authorized, true)
        issuer = secure.getPeerCertificate().issuer.CN
        secure.write('GET / HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n')
      })
      secure.on('data', chunk => { data += chunk.toString() })
      secure.on('end', () => resolve({ data, issuer }))
    })
    connect.end()
  })
  assert.equal(result.issuer, 'mitmproxy')
  assert.match(result.data, /^HTTP\/1\.1 200/)
  assert.match(result.data, /Example Domain/)
  const flow = [...engine.flows.values()].find(flow => flow.response)
  assert.equal(flow.request.scheme, 'https')
  assert.equal(flow.response.statusCode, 200)
  assert.match(Buffer.from(flow.response.body, 'base64').toString(), /Example Domain/)
  assert.equal(tunnels.length > 0, useUpstream)
  await engine.stop()
  assert.match(await readFile(keylog, 'utf8'), /(?:CLIENT_HANDSHAKE_TRAFFIC_SECRET|CLIENT_RANDOM)/)
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const zlib = require('node:zlib')
const { once } = require('node:events')
const { mkdtemp, rm } = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { ProxyEngine } = require('../src-electron/engine.cjs')

for (const compressed of [false, true]) test(`SSE reaches client and desktop before response ends (${compressed ? 'gzip' : 'plain'})`, { timeout: 30000 }, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mitm-sse-'))
  let sendNext, finish
  const origin = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', ...(compressed ? { 'content-encoding': 'gzip' } : {}) })
    response.flushHeaders()
    const output = compressed ? zlib.createGzip() : response
    if (compressed) output.pipe(response)
    const write = data => { output.write(data); if (compressed) output.flush(zlib.constants.Z_SYNC_FLUSH) }
    write(':heartbeat\nid: 1\nevent: update\ndata: {"text":"你好"}\n\n')
    sendNext = () => write('data: [DONE]\n\n')
    finish = () => output.end()
  }).listen(0, '127.0.0.1')
  await once(origin, 'listening')
  const reservation = http.createServer().listen(0, '127.0.0.1')
  await once(reservation, 'listening')
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'), vendorDir: path.resolve(__dirname, '../vendor'), confdir: directory })
  let client
  t.after(async () => { client?.destroy(); finish?.(); await engine.stop(); await new Promise(resolve => origin.close(resolve)); await rm(directory, { recursive: true, force: true }) })
  function event(predicate) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { engine.off('flow', listener); reject(new Error(JSON.stringify(engine.logs))) }, 5000)
      const listener = flow => { if (predicate(flow)) { clearTimeout(timer); engine.off('flow', listener); resolve(flow) } }
      engine.on('flow', listener)
    })
  }
  await engine.start({ port })
  const first = event(flow => flow.sse && !flow.sse.closed && Buffer.from(flow.response.body, 'base64').toString().includes('你好'))
  const received = new Promise((resolve, reject) => {
    client = http.get({ host: '127.0.0.1', port, path: `http://127.0.0.1:${origin.address().port}/events` }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve(Buffer.concat(chunks)))
    })
    client.on('error', reject)
  })
  const partial = await first
  assert.equal(partial.response.timestampEnd, null)
  const second = event(flow => flow.id === partial.id && Buffer.from(flow.response.body, 'base64').toString().includes('[DONE]'))
  sendNext()
  await second
  const ended = event(flow => flow.id === partial.id && flow.sse?.closed)
  finish()
  const captured = await ended
  const wire = await received
  const content = compressed ? zlib.gunzipSync(wire).toString() : wire.toString()
  assert.equal(content, Buffer.from(captured.response.body, 'base64').toString())
  assert.equal(captured.sse.error, null)
})

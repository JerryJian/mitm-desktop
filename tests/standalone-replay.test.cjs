const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { mkdtemp, rm } = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { ProxyEngine } = require('../src-electron/engine.cjs')

test('replay uses a listener-free independent engine when stopped and the live engine when running', { timeout: 30000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-standalone-'))
  const received = []
  const origin = http.createServer((req, res) => { received.push(req.url); res.end('standalone-response') }).listen(0, '127.0.0.1')
  await once(origin, 'listening')
  // An occupied proxy port proves replay does not start the configured listener.
  const occupied = http.createServer().listen(0, '127.0.0.1')
  await once(occupied, 'listening')
  const port = occupied.address().port
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'), vendorDir: path.resolve(__dirname, '../vendor'), confdir })
  t.after(async () => {
    await engine.stop()
    await new Promise(resolve => origin.close(resolve))
    if (occupied.listening) await new Promise(resolve => occupied.close(resolve))
    await rm(confdir, { recursive: true, force: true })
  })
  const states = []
  engine.on('state', state => states.push(state.status))
  const settings = { port, captureProxy: true, captureLocal: true, systemProxy: true,
    extraModes: ['socks5@1080'], nativeOptions: { anticache: true, client_replay: ['nonexistent-file'] } }
  const command = { action: 'replay', requests: [{
    method: 'GET', url: `http://127.0.0.1:${origin.address().port}/replayed`, headers: [], body: '',
  }] }
  const pending = engine.replay(command, settings)
  assert.ok(engine.replayEngine)
  await assert.rejects(engine.replay(command, settings), /独立重发/)
  const result = await pending
  assert.equal(result.job.status, 'completed')
  assert.equal(result.job.failed, 0)
  assert.equal(engine.state.status, 'stopped')
  assert.equal(engine.child, null)
  assert.equal(engine.replayEngine, null)
  assert.deepEqual(states, [])
  assert.deepEqual(received, ['/replayed'])
  const flow = engine.flows.get(result.job.flowIds[0])
  assert.equal(Buffer.from(flow.response.body, 'base64').toString(), 'standalone-response')
  assert.ok(flow.replayJobId)
  await assert.rejects(engine.replay({ action: 'replay', requests: [{ ...command.requests[0], body: 'invalid!!!!' }] }, settings), /Base64/)
  assert.equal(engine.replayEngine, null)

  await new Promise(resolve => occupied.close(resolve))
  await engine.start({ port, captureProxy: true, captureLocal: false })
  const child = engine.child
  const done = new Promise(resolve => {
    const listener = job => { if (job.status === 'completed') { engine.off('job', listener); resolve(job) } }
    engine.on('job', listener)
  })
  await engine.replay(command, settings)
  await done
  assert.equal(engine.child, child)
  assert.equal(engine.replayEngine, null)
  assert.equal(engine.state.status, 'running')
})

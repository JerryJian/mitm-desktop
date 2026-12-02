const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { mkdtemp, rm } = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { ProxyEngine } = require('../src-electron/engine.cjs')

test('explicit proxy captures a loopback service without calling the real business endpoint', { timeout: 30000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-loopback-'))
  const requests = []
  // A separate ephemeral service: never call or modify the user's actual 4135 service.
  const origin = http.createServer((request, response) => {
    requests.push(request.url)
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ mock: true, path: request.url }))
  }).listen(0, '127.0.0.1')
  await once(origin, 'listening')
  const reservation = http.createServer().listen(0, '127.0.0.1')
  await once(reservation, 'listening')
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'),
    vendorDir: path.resolve(__dirname, '../vendor'), confdir })
  t.after(async () => {
    await engine.stop()
    await new Promise(resolve => origin.close(resolve))
    await rm(confdir, { recursive: true, force: true })
  })
  await engine.start({ port, captureProxy: true, captureLocal: false })
  const target = `http://127.0.0.1:${origin.address().port}/Dongle/CheckDog`
  const captured = new Promise(resolve => {
    const listener = flow => { if (flow.response) { engine.off('flow', listener); resolve(flow) } }
    engine.on('flow', listener)
  })
  const result = await new Promise((resolve, reject) => {
    // Connect explicitly to the proxy; do not use environment/system bypass settings.
    const request = http.get({ host: '127.0.0.1', port, path: target,
      headers: { host: new URL(target).host } }, response => {
      let body = ''
      response.on('data', chunk => { body += chunk })
      response.on('end', () => resolve({ status: response.statusCode, body }))
    })
    request.setTimeout(10000, () => request.destroy(new Error('Loopback proxy request timed out')))
    request.on('error', reject)
  })
  assert.equal(result.status, 200)
  assert.equal(JSON.parse(result.body).mock, true)
  const flow = await captured
  assert.equal(flow.request.url, target)
  assert.equal(flow.request.host, '127.0.0.1')
  assert.equal(flow.request.path, '/Dongle/CheckDog')
  assert.deepEqual(requests, ['/Dongle/CheckDog'])
})

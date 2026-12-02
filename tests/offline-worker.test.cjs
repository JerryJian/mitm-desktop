const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, rm } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { ProxyEngine } = require('../src-electron/engine.cjs')
test('offline engine filters decoded bodies and response status using mitmproxy expressions', { timeout: 30000 }, async t => {
  const confdir = await mkdtemp(path.join(os.tmpdir(), 'mitm-offline-'))
  t.after(() => rm(confdir, { recursive: true, force: true }))
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'), vendorDir: path.resolve(__dirname, '../vendor'), confdir })
  const message = { body: Buffer.from('needle').toString('base64'), bodySize: 6, headers: [], httpVersion: 'HTTP/1.1', contentType: '', timestampStart: 1, timestampEnd: 2, truncated: false }
  const flow = { id: 'a', request: { ...message, method: 'POST', url: 'http://example.test/api', host: 'example.test', port: 80, path: '/api', scheme: 'http' },
    response: { ...message, statusCode: 201, reason: 'Created' }, error: null, client: '', server: '' }
  assert.deepEqual(await engine.dataTask({ operation: 'filter', expression: '~m POST & ~c 201 & ~b needle', flows: [flow] }), { ids: ['a'] })
  assert.deepEqual(await engine.dataTask({ operation: 'filter', expression: '~m GET', flows: [flow] }), { ids: [] })
  await assert.rejects(engine.dataTask({ operation: 'filter', expression: '~invalid', flows: [flow] }))
  const native = await engine.dataTask({ operation: 'writeNative', flows: [flow] })
  const imported = await engine.dataTask({ operation: 'readNative', content: native.content })
  assert.equal(imported.flows[0].request.url, flow.request.url)
  assert.equal(imported.flows[0].response.body, flow.response.body)
  assert.equal(imported.flows[0].response.statusCode, 201)
})

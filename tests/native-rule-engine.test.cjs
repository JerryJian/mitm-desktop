const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { mkdtemp, writeFile, rm } = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { ProxyEngine } = require('../src-electron/engine.cjs')

test('native visual rules block, modify headers and bodies, and map regex URLs and directories', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mitm-native-rules-'))
  const received = []
  const origin = http.createServer((req, res) => {
    received.push(req.url)
    res.setHeader('content-type', 'text/plain')
    res.end(`old:${req.headers['x-debug'] || ''}:${req.url}`)
  }).listen(0, '127.0.0.1')
  await once(origin, 'listening')
  const reservation = http.createServer().listen(0, '127.0.0.1')
  await once(reservation, 'listening')
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'),
    vendorDir: path.resolve(__dirname, '../vendor'), confdir: directory })
  t.after(async () => {
    await engine.stop()
    await new Promise(resolve => origin.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  await writeFile(path.join(directory, 'asset.txt'), 'directory-mapped')
  const base = `http://127.0.0.1:${origin.address().port}`
  await engine.start({ port, nativeOptions: {
    block_list: ['|~u /blocked|403'],
    modify_headers: ['|~q|X-Debug|enabled', '|~s|X-Response|modified'],
    modify_body: ['|~s|old|new'],
    map_remote: ['|~q|/source/(.*)|/target/\\1'],
    map_local: [`|~m GET|${base}/static/|${directory}`],
  } })
  function get(route) {
    return new Promise((resolve, reject) => {
      const request = http.get({ host: '127.0.0.1', port, path: base + route,
        headers: { host: new URL(base).host } }, res => {
        let body = ''
        res.on('data', chunk => { body += chunk })
        res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }))
      })
      request.on('error', reject)
      request.setTimeout(10000, () => request.destroy(new Error('timeout')))
    })
  }
  assert.equal((await get('/blocked')).status, 403)
  assert.equal(received.includes('/blocked'), false)
  const mapped = await get('/source/item')
  assert.equal(mapped.body, 'new:enabled:/target/item')
  assert.equal(mapped.headers['x-response'], 'modified')
  assert.equal((await get('/static/asset.txt')).body, 'directory-mapped')
})

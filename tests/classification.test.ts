import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyFlow, categories } from '../src/classification.ts'
import type { Flow, Header } from '../src/types.ts'

function flow(mime = '', path = '/resource', headers: Header[] = []): Flow {
  const message = { headers: [] as Header[], httpVersion: 'HTTP/2.0', body: '', bodySize: 0,
    truncated: false, contentType: '', timestampStart: 1, timestampEnd: 2 }
  return { id: 'example', request: { ...message, method: 'GET', host: 'example.com', port: 443,
    url: `https://example.com${path}`, path, scheme: 'https' },
    response: { ...message, contentType: mime, headers, statusCode: 200, reason: 'OK' },
    error: null, client: '', server: '' }
}
test('coarse types distinguish interfaces, documents, assets, media and downloads', () => {
  for (const [mime, category] of [
    ['Application/Problem+JSON; charset=utf-8', 'api'], ['application/soap+xml', 'api'],
    ['application/grpc+proto', 'api'], ['application/xhtml+xml', 'document'],
    ['image/svg+xml', 'assets'], ['font/woff2', 'assets'], ['text/javascript', 'assets'],
    ['video/mp4', 'media'], ['audio/ogg', 'media'], ['application/vnd.apple.mpegurl', 'media'],
    ['application/dash+xml', 'media'], ['application/pdf', 'file'], ['application/zip', 'file'],
    ['application/octet-stream', 'file'], ['text/plain', 'other'],
  ]) assert.equal(classifyFlow(flow(mime!)).category, category, mime)
})
test('explicit MIME wins; extension is only a fallback and query extensions are ignored', () => {
  assert.equal(classifyFlow(flow('', '/photo.avif?v=1')).category, 'assets')
  assert.equal(classifyFlow(flow('application/octet-stream', '/playlist.m3u8')).category, 'media')
  assert.equal(classifyFlow(flow('text/html', '/report.pdf')).category, 'document')
  assert.equal(classifyFlow(flow('text/plain', '/data.json')).category, 'other')
  assert.equal(classifyFlow(flow('', '/api?download=photo.png')).category, 'other')
})
test('attachments override content category and preserve an exclusive count', () => {
  assert.equal(classifyFlow(flow('image/png', '/image.png', [['Content-Disposition', 'Attachment; filename="image.png"']])).category, 'file')
  assert.equal(classifyFlow(flow('image/png', '/image.png', [['content-disposition', 'inline']])).category, 'assets')
})
test('WebSocket handshakes, HTTP/2 extended CONNECT and SSE are long connections', () => {
  const websocket = flow()
  websocket.request.headers = [['Upgrade', 'WebSocket']]
  assert.deepEqual(classifyFlow(websocket), { category: 'connection', kind: 'WebSocket' })
  websocket.request.headers = [[':protocol', 'websocket']]
  assert.equal(classifyFlow(websocket).category, 'connection')
  websocket.request.headers = []
  websocket.request.url = 'wss://example.com/socket'
  assert.equal(classifyFlow(websocket).category, 'connection')
  assert.deepEqual(classifyFlow(flow('text/event-stream; charset=utf-8')), { category: 'connection', kind: 'SSE' })
  const pending = flow()
  pending.response = null
  pending.request.headers = [['Accept', 'text/event-stream']]
  assert.equal(classifyFlow(pending).kind, 'SSE')
})
test('all classified flows have exactly one available category', () => {
  const valid = new Set(categories.filter(tab => tab.value !== 'all').map(tab => tab.value))
  for (const type of ['', 'application/json', 'text/html', 'image/png', 'video/webm', 'application/pdf', 'text/event-stream']) {
    assert.ok(valid.has(classifyFlow(flow(type)).category))
  }
})

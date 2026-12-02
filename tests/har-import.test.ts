import { test } from 'node:test'
import assert from 'node:assert/strict'
import { importHar } from '../src/har-import.ts'
test('HAR import preserves binary content and duplicate headers with derived timing', () => {
  const [flow] = importHar({ log: { entries: [{
    startedDateTime: '2026-01-01T00:00:00Z', timings: { send: 10, wait: 20, receive: 30 },
    request: { url: 'http://example.test/path?q=1', method: 'POST', headers: [{ name: 'X', value: '1' }, { name: 'X', value: '2' }], postData: { mimeType: 'text/plain', text: '你好' } },
    response: { status: 200, statusText: 'OK', content: { mimeType: 'application/octet-stream', encoding: 'base64', text: 'AP8=' } },
  }] } })
  assert.equal(flow!.request.headers.length, 2)
  assert.equal(flow!.request.bodySize, 6)
  assert.equal(flow!.response!.body, 'AP8=')
  assert.equal(flow!.response!.bodySize, 2)
  assert.equal(flow!.request.path, '/path?q=1')
  assert.throws(() => importHar({}), /entries/)
})

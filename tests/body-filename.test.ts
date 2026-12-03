import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bodyFilename } from '../src/body-filename.ts'
import type { Flow, Message } from '../src/types'
function filename(url: string, contentType: string, side: 'request' | 'response' = 'response') {
  return bodyFilename({ request: { url, host: '', path: '' } } as Flow, side, { contentType, headers: [] } as unknown as Message)
}
test('body save names use URL path, omit query secrets and preserve asset extensions', () => {
  assert.equal(filename('https://example.test/assets/app.min.js?v=3#part', 'application/javascript'), 'app.min.js')
  assert.equal(filename('https://example.test/api/users?token=secret', 'application/json'), 'users.json')
  assert.equal(filename('https://example.test/api/users', 'application/problem+json', 'request'), 'request-users.json')
  assert.equal(filename('https://example.test/', 'text/html'), 'example.test.html')
  assert.equal(filename('https://example.test/%E6%8A%A5%E5%91%8A', 'application/pdf'), '报告.pdf')
})
test('body names sanitize Windows characters, reserved names and very long paths', () => {
  assert.equal(filename('https://example.test/CON', 'text/plain'), '_CON.txt')
  assert.equal(filename('https://example.test/a%2Fb%3Fc', 'text/plain'), 'a_b_c.txt')
  assert.equal(filename('https://example.test/data', 'application/octet-stream'), 'data.bin')
  assert.ok(filename('https://example.test/' + 'x'.repeat(500) + '.png', 'image/png').length < 160)
})

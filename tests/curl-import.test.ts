import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCurl } from '../src/curl-import.ts'
test('curl import preserves quoted headers, JSON, empty data and line continuations', () => {
  const request = parseCurl("curl 'http://example.test/path?q=1&x=2' \\\n-H 'X-Test: a b' --json '{\"x\":1}'")
  assert.equal(request.method, 'POST')
  assert.equal(atob(request.body), '{"x":1}')
  assert.deepEqual(request.headers[0], ['X-Test', 'a b'])
  assert.equal(parseCurl("curl http://example.test -d ''").method, 'POST')
  assert.throws(() => parseCurl('curl http://example.test; echo secret'), /shell/)
  assert.throws(() => parseCurl('curl http://example.test --data @file'), /文件/)
  assert.throws(() => parseCurl('curl http://example.test --unknown'), /不支持/)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requestType, allRequestTypes } from '../src/request-types.ts'
import type { Flow } from '../src/types'
function flow(method: string, scheme: string, extra: Partial<Flow> = {}): Flow {
  return { request: { method, scheme, url: `${scheme}://example.test/`, headers: [] }, ...extra } as Flow
}
test('request types distinguish transport, CONNECT, WebSocket and DNS records', () => {
  assert.equal(requestType(flow('GET', 'https')), 'http')
  assert.equal(requestType(flow('GET', 'http')), 'http')
  assert.equal(requestType(flow('CONNECT', 'https')), 'other')
  assert.equal(requestType(flow('GET', 'wss')), 'http')
  assert.equal(requestType(flow('A', 'dns', { kind: 'dns' })), 'dns')
  assert.equal(requestType(flow('AAAA', 'dns', { kind: 'dns' })), 'dns')
  assert.equal(requestType(flow('TXT', 'dns', { kind: 'dns' })), 'dns')
  assert.equal(requestType(flow('TCP', 'tcp', { kind: 'tcp' })), 'transport')
  assert.equal(requestType(flow('UDP', 'udp', { kind: 'udp' })), 'transport')
  const selected = new Set(['http', 'dns'])
  assert.equal([flow('GET', 'https'), flow('A', 'dns'), flow('TCP', 'tcp')].filter(item => selected.has(requestType(item))).length, 2)
  assert.equal(new Set(allRequestTypes()).size, allRequestTypes().length)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSSE, sseRowData } from '../src/sse.ts'
import type { Message } from '../src/types'
function message(text: string, ended = false) {
  return { body: Buffer.from(text).toString('base64'), timestampEnd: ended ? 1 : null } as Message
}
test('SSE handles BOM, comments, multi-line data, IDs, retry and incomplete events', () => {
  const result = parseSSE(message('\uFEFF:heartbeat\r\nretry: 1500\r\nid: 42\r\nevent: delta\r\ndata: 你好\r\ndata: second\r\n\r\ndata: [DONE]\n\ndata: partial'))
  assert.equal(result.retry, 1500)
  assert.deepEqual(result.messages.map(event => [event.event, event.data]), [['delta', '你好\nsecond'], ['message', '[DONE]']])
  assert.equal(result.messages[0]!.id, '42')
  assert.equal(parseSSE(message('data: unfinished', true)).messages.length, 0)
})
test('SSE rows show complete data without schema assumptions or numeric precision loss', () => {
  const data = '{"id":9007199254740993,\n"choices":[{"delta":{"reasoning_content":"Qu"}}]}'
  assert.equal(sseRowData(data), '{"id":9007199254740993, "choices":[{"delta":{"reasoning_content":"Qu"}}]}')
  assert.equal(sseRowData('[DONE]'), '[DONE]')
  assert.equal(sseRowData('plain\ntext'), 'plain text')
})

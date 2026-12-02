import { test } from 'node:test'
import assert from 'node:assert/strict'
import { protobufFields, formFields } from '../src/content-views.ts'
test('protobuf reads wire types and rejects truncated or invalid fields', () => {
  assert.deepEqual(protobufFields(Uint8Array.from([8, 150, 1, 18, 2, 104, 105])), [
    { number: 1, wire: 0, value: '150' }, { number: 2, wire: 2, value: 'hi' },
  ])
  assert.throws(() => protobufFields(Uint8Array.from([18, 10, 1])), /范围/)
  assert.throws(() => protobufFields(Uint8Array.from([0])), /编号/)
})
test('form views retain duplicate keys and multipart parts', () => {
  assert.deepEqual(formFields('x=1&x=2&text=hello+world', 'application/x-www-form-urlencoded'), [['x', '1'], ['x', '2'], ['text', 'hello world']])
  assert.deepEqual(formFields('--b\r\nContent-Disposition: form-data; name="a"\r\n\r\nvalue\r\n--b--\r\n', 'multipart/form-data; boundary=b'), [['a', 'value']])
})

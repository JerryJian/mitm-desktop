import { test } from 'node:test'
import assert from 'node:assert/strict'
import { protobufFields, formFields, detectPreview, decodeJwt, previewText } from '../src/content-views.ts'
import type { Message } from '../src/types'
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

function message(contentType: string, text = ''): Message {
  return { contentType, body: Buffer.from(text).toString('base64'), headers: [], httpVersion: 'HTTP/1.1', bodySize: Buffer.byteLength(text), truncated: false, timestampStart: 0, timestampEnd: 0 }
}
const token = (header: object, payload: object) => `${Buffer.from(JSON.stringify(header)).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.c2ln`
test('body preview selects by each message Content-Type and falls back to headers', () => {
  for (const [mime, format] of [
    ['Application/JSON; charset=utf-8', 'json'], ['application/problem+json', 'json'],
    ['image/png', 'image'], ['application/x-www-form-urlencoded', 'form'],
    ['multipart/form-data; boundary=CaseSensitive', 'form'], ['application/grpc+proto', 'protobuf'],
    ['application/jwt', 'jwt'], ['text/html', 'text'],
  ]) assert.equal(detectPreview(message(mime!)), format)
  const legacy = message('')
  legacy.headers = [['Content-Type', 'application/json']]
  assert.equal(detectPreview(legacy), 'json')
  assert.equal(previewText(message('text/plain', '{"x":1}'), 'json'), '{\n  "x": 1\n}')
})
test('JWT decodes unpadded Base64URL Unicode objects without claiming signature verification', () => {
  const jwt = token({ alg: 'HS256', typ: 'JWT' }, { name: '张三', exp: 1800000000 })
  const result = decodeJwt(`Bearer ${jwt}`)
  assert.equal(result.payload.name, '张三')
  assert.equal(result.verified, false)
  assert.equal(result.signature, 'c2ln')
  assert.equal(detectPreview(message('text/plain', jwt)), 'jwt')
  assert.throws(() => decodeJwt('bad'), /三段/)
  assert.throws(() => decodeJwt('a.b.c.d.e'), /JWE/)
  assert.throws(() => decodeJwt('!!!!.e30.c2ln'), /三段/)
  assert.throws(() => decodeJwt(`${Buffer.from('[]').toString('base64url')}.e30.`), /对象/)
})

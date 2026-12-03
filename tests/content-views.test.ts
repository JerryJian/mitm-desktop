import { test } from 'node:test'
import assert from 'node:assert/strict'
import { protobufFields, inspectProtobuf, formFields, detectPreview, decodeJwt, previewText, formatXml } from '../src/content-views.ts'
import type { Message } from '../src/types'
test('protobuf reads wire types and rejects truncated or invalid fields', () => {
  assert.deepEqual(protobufFields(Uint8Array.from([8, 150, 1, 18, 2, 104, 105])), [
    { number: 1, wire: 0, value: '150' }, { number: 2, wire: 2, value: 'hi' },
  ])
  assert.throws(() => protobufFields(Uint8Array.from([18, 10, 1])), /范围/)
  assert.throws(() => protobufFields(Uint8Array.from([0])), /编号/)
})
test('protobuf supports matched legacy groups and reports invalid closing tags', () => {
  const fields = protobufFields(Uint8Array.from([0x0b, 0x10, 0x01, 0x0c]))
  assert.deepEqual(fields.map(field => [field.number, field.wire]), [[1, 3], [2, 0], [1, 4]])
  assert.throws(() => protobufFields(Uint8Array.from([0x0c])), /0x0000.*未配对/)
  assert.throws(() => protobufFields(Uint8Array.from([0x0b, 0x14])), /不匹配/)
  assert.throws(() => protobufFields(Uint8Array.from([0x0b, 0x10, 1])), /缺少结束/)
  assert.throws(() => protobufFields(Uint8Array.from([8, ...Array(9).fill(0xff), 2])), /uint64/)
})
test('reported binary payload keeps its first field and identifies the unmatched end group at 0x39', () => {
  const bytes = Uint8Array.from(Buffer.from(
    '1a374c43cd086e5def77f4c4bfe09f9c02243ba36adcfd279e4295b6d76255b70c72c2263b99b1d71e3ef8a53df9b9af2b8e3a97c4c7dee26ee49b5836b50dd26e2e43ee65570c701bce6db4bda95edb0b9603a11b3e9a183a2d9b9974b4605a22dec789ac2d63011a3a2e02d43a3b7e75d788bc36cf80edcb22b4ff90628fa6ccac7667edbd668ca8888807613290388ebab46c8fe3af849672e4ed171cbd97', 'hex'))
  const result = inspectProtobuf(bytes)
  assert.equal(result.fields.length, 1)
  assert.equal(result.fields[0]!.number, 3)
  assert.equal(result.fields[0]!.wire, 2)
  assert.match(result.error!, /0x0039.*180668.*未配对/)
})
test('form views retain duplicate keys and multipart parts', () => {
  assert.deepEqual(formFields('x=1&x=2&text=hello+world', 'application/x-www-form-urlencoded'), [['x', '1'], ['x', '2'], ['text', 'hello world']])
  assert.deepEqual(formFields('--b\r\nContent-Disposition: form-data; name="a"\r\n\r\nvalue\r\n--b--\r\n', 'multipart/form-data; boundary=b'), [['a', 'value']])
})
test('XML library formats nested elements and preserves mixed content and xml:space', () => {
  assert.equal(formatXml('<root><item>hello</item><note>before <b>bold</b> after</note></root>'),
    '<root>\n  <item>hello</item>\n  <note>before <b>bold</b> after</note>\n</root>')
  assert.ok(formatXml('<root><p xml:space="preserve">  x <b>y</b> z  </p></root>').includes('>  x <b>y</b> z  </p>'))
  assert.throws(() => formatXml('<root><x></root>'), /XML/)
})
test('HTML doctype does not trigger strict XML validation', () => {
  const html = '<!doctype html>\n<html>\n  <head><title>Acme Dashboard</title></head>\n  <body><main id="app">Welcome to Acme</main></body>\n</html>'
  assert.equal(detectPreview(message('text/html; charset=utf-8', html)), 'html')
  assert.equal(previewText(message('text/html', html), 'html'), html)
  assert.equal(previewText(message('text/html', html), 'xml'), html)
  assert.throws(() => formatXml('<root><child></root>'), /XML/)
})

function message(contentType: string, text = ''): Message {
  return { contentType, body: Buffer.from(text).toString('base64'), headers: [], httpVersion: 'HTTP/1.1', bodySize: Buffer.byteLength(text), truncated: false, timestampStart: 0, timestampEnd: 0 }
}
const token = (header: object, payload: object) => `${Buffer.from(JSON.stringify(header)).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.c2ln`
test('body preview selects by each message Content-Type and falls back to headers', () => {
  for (const [mime, format] of [
    ['Application/JSON; charset=utf-8', 'json'], ['application/problem+json', 'json'],
    ['application/xml', 'xml'], ['text/xml; charset=utf-8', 'xml'], ['application/soap+xml', 'xml'],
    ['image/svg+xml', 'image'],
    ['image/png', 'image'], ['application/x-www-form-urlencoded', 'form'],
    ['multipart/form-data; boundary=CaseSensitive', 'form'], ['application/grpc+proto', 'protobuf'],
    ['application/jwt', 'jwt'], ['text/html', 'html'],
    ['application/javascript', 'code:JavaScript'], ['text/css', 'code:CSS'],
    ['application/yaml', 'code:YAML'], ['text/markdown', 'code:Markdown'],
    ['text/x-protobuf', 'code:ProtoBuf'],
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

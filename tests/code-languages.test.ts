import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codeFormats, codeFormatForMime, loadCodeLanguage } from '../src/code-languages.ts'

test('language catalog exposes syntax formats and maps common web Content-Types', () => {
  assert.ok(codeFormats.length <= 15)
  assert.ok(codeFormats.some(item => item.label === 'JavaScript'))
  assert.ok(codeFormats.some(item => item.label === 'CSS'))
  assert.ok(!codeFormats.some(item => ['Python', 'SQL', 'Shell', 'Java', 'Rust'].includes(item.label)))
  assert.equal(new Set(codeFormats.map(item => item.value)).size, codeFormats.length)
  assert.equal(codeFormatForMime('application/javascript; charset=utf-8'), 'code:JavaScript')
  assert.equal(codeFormatForMime('text/x-protobuf'), 'code:ProtoBuf')
  assert.equal(codeFormatForMime('text/css'), 'code:CSS')
  assert.equal(codeFormatForMime('application/yaml'), 'code:YAML')
  assert.equal(codeFormatForMime('application/octet-stream'), undefined)
})
test('native and legacy language plugins load on demand and are reused', async () => {
  for (const name of ['JavaScript', 'TypeScript', 'CSS', 'SQL', 'Python', 'Rust', 'Markdown', 'YAML', 'Shell', 'ProtoBuf', 'PowerShell']) {
    const language = await loadCodeLanguage(name)
    assert.ok(language.language)
    assert.equal(await loadCodeLanguage(name), language)
  }
  await assert.rejects(loadCodeLanguage('not-a-language'), /未知/)
})

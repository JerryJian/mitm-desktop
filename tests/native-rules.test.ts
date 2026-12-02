import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joinRule, splitRule } from '../src/native-rules.ts'
test('native rule editor round-trips regexes, replacements and legacy separators', () => {
  for (const parts of [['~u /ads/', '403'], ['~q', 'Host', 'example.com'], ['~s', '(foo)', '\\1/bar']]) {
    assert.deepEqual(splitRule(joinRule(parts), parts.length), parts)
  }
  assert.deepEqual(splitRule('/foo/bar', 3), ['.*', 'foo', 'bar'])
  assert.equal(splitRule('/too/many/fields/extra', 2), null)
})

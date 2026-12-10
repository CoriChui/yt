import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findBannedWord, findEmDashes } from '../lib/text-rules.mjs'
import { runtimeName } from '../lib/foundation.mjs'

test('findBannedWord finds any casing with line and col', () => {
  const w = runtimeName()
  const mixed = w[0].toUpperCase() + w.slice(1)
  const text = `first line\nmade with ${mixed} and ${w.toUpperCase()}`
  assert.deepEqual(findBannedWord(text), [{ line: 2, col: 11 }, { line: 2, col: 11 + w.length + 5 }])
})

test('findBannedWord returns nothing for clean text', () => {
  assert.deepEqual(findBannedWord('plain words only'), [])
})

test('findEmDashes finds U+2014 only', () => {
  const text = 'a \u2014 b\nen \u2013 dash - hyphen'
  assert.deepEqual(findEmDashes(text), [{ line: 1, col: 3 }])
})

test('the helper setting line is the one place the runtime name may stand, and only as that whole line', async () => {
  const { helperSettingLine } = await import('../lib/text-rules.mjs')
  const key = helperSettingLine().source.slice(1, helperSettingLine().source.indexOf(':'))
  assert.deepEqual(findBannedWord(`---\nname: x\n${key}: true\n---`), [])
  assert.equal(findBannedWord(`see ${key}: true`).length, 1)
  assert.equal(findBannedWord(`${key}: maybe`).length, 1)
})

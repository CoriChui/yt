import assert from 'node:assert/strict'
import { test } from 'node:test'
import { staleLines } from '../lib/retime.mjs'

const saved = [{ voice: 'one' }, { voice: 'two' }, { voice: 'three' }]
const cut = (...v) => ({ beats: v.map((voice) => (voice ? { voice } : {})) })

test('staleLines is empty when the lines match, whatever silent beats were added', () => {
  assert.deepEqual(staleLines(cut('one', '', 'two', 'three'), saved), { changed: [], added: [], removed: 0 })
})
test('staleLines names a changed line by beat', () => {
  assert.deepEqual(staleLines(cut('one', '', 'two b', 'three'), saved).changed, [3])
})
test('staleLines names an added line and counts a removed one', () => {
  assert.deepEqual(staleLines(cut('one', 'new', 'two', 'three'), saved), { changed: [], added: [2], removed: 0 })
  assert.deepEqual(staleLines(cut('one', 'three'), saved), { changed: [], added: [], removed: 1 })
})

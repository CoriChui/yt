import assert from 'node:assert/strict'
import { test } from 'node:test'

import { numberFindings } from '../lib/numberlint.mjs'
import { lintDraft } from '../lib/draft.mjs'

const ids = (t) => numberFindings(t).map((f) => f.id)

test('an exact big number warns, digits or words, unless it is hedged', () => {
  assert.deepEqual(ids('it had 1,112 rooms'), ['big-number'])
  assert.deepEqual(ids('it had 400 rooms'), ['big-number'])
  assert.deepEqual(ids('four hundred and twelve rooms'), ['big-number'])
  assert.deepEqual(ids('twenty-five thousand people'), ['big-number'])
  assert.deepEqual(ids('one thousand two hundred fifty'), ['big-number'])
  for (const h of ['about', 'like', 'around', 'almost', 'nearly', 'over', 'under', 'roughly']) assert.deepEqual(ids(`${h} four hundred rooms`), [], h)
  assert.deepEqual(ids('like 400 rooms'), [])
})

test('small numbers and years are fine', () => {
  assert.deepEqual(ids('five rooms and 12 doors'), [])
  assert.deepEqual(ids('twenty tanks'), [])
  assert.deepEqual(ids('back in 2026 we tried'), [])
})

test('a game clock time, a dollar amount and sorry warn', () => {
  assert.deepEqual(ids('at 3:45 it died'), ['clock-time'])
  assert.deepEqual(ids('it cost $20'), ['dollars'])
  assert.deepEqual(ids('it cost $ 20 sorry, five'), ['dollars', 'sorry'])
  assert.deepEqual(ids('Sorry, I mean the tank'), ['sorry'])
  assert.deepEqual(numberFindings('at 3:45 it died')[0].text, '3:45')
})

test('a clock time is not also an exact number', () => {
  assert.deepEqual(ids('at 12:30 and then 300 more'), ['clock-time', 'big-number'])
})

test('lintDraft carries them as warnings on the version', () => {
  const beats = [{ label: 'b', beat: 1, sec: 20, maxWords: 60, facts: [{ id: 'f1' }], picture: '' }]
  const draft = { version: 1, bankRead: [], beats: [{ label: 'b', versions: [{ id: '1a', text: 'It had 1,112 rooms at 3:45.', template: 't', bank: 'monologue', facts: ['f1'] }] }] }
  const found = lintDraft({ draft, beats, bank: null }).filter((w) => ['big-number', 'clock-time'].includes(w.id))
  assert.deepEqual(found.map((w) => [w.id, w.beat, w.version]), [['big-number', 'b', '1a'], ['clock-time', 'b', '1a']])
  assert.equal(found.length, 2)
})

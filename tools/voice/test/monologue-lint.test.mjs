// A version written from a monologue (bank "monologue") has no phrase-bank key, and may not copy a run of words from a passage.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { lintDraft, MONO } from '../lib/draft.mjs'

const beats = [{ beat: 1, label: 'a', start: 0, sec: 20, maxWords: 46, ownSound: false, covered: false, voice: '', facts: [{ id: 'f1', text: 'x', source: 's' }] }]
const draft = (text, bank = MONO) => ({ version: 1, bankRead: [], beats: [{ label: 'a', versions: [{ id: '1a', text, template: 'monologue 1', bank, facts: ['f1'] }] }] })
const bank = [{ key: 'b001', situation: 'x', quote: 'Oh boy. Very strategic.' }]
const passages = [{ id: 'p007', situation: 'failure', channel: 'A', text: "and honestly it just kept walking into the wall for like a long time which I did not expect at all" }]
const ids = (text, o = {}) => lintDraft({ draft: draft(text, o.bank), beats, bank, passages: o.passages === undefined ? passages : o.passages }).filter((w) => w.id !== 'bank-not-read').map((w) => w.id)

test('monologue is a bank value of its own: no unknown-bank', () => {
  assert.equal(MONO, 'monologue')
  assert.deepEqual(ids('It broke, and the flap is gone.'), [])
  assert.ok(ids('It broke.', { bank: 'b999' }).includes('unknown-bank'))
})

test('8 words in a row from a passage is copied-passage, with its id', () => {
  const found = lintDraft({ draft: draft('So it just kept walking into the wall for like a long time, again.'), beats, bank, passages }).filter((w) => w.id === 'copied-passage')
  assert.equal(found.length, 1)
  assert.match(found[0].detail, /p007/)
})

test('a few shared words are not a copy, and no passages is no check', () => {
  assert.deepEqual(ids('It kept walking into the wall.'), [])
  assert.deepEqual(ids('So it just kept walking into the wall for like a long time, again.', { passages: null }), [])
})

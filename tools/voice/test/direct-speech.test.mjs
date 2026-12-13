import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lintDraft, lintLines } from '../lib/draft.mjs'

const draftOf = (text) => ({
  draft: { version: 1, bankRead: [], beats: [{ label: 'dogs', versions: [{ id: '1a', text, bank: 'live', template: 'live', facts: ['f1'] }] }] },
  beats: [{ label: 'dogs', beat: 1, start: 0, sec: 20, maxWords: 50, facts: [{ id: 'f1', text: 'the card announces a win' }] }],
  bank: null,
})
const warnings = (text) => lintDraft(draftOf(text)).filter((w) => w.id === 'direct-speech')

test('voice lint warns once per version on speech after a colon or in quote marks', () => {
  for (const text of [
    'It just says: win.',
    'The model said: go around the wall.',
    'The card reads: dogs win.',
    'The rules sheet tells me: keep going.',
    'It says "go".',
    'The reply was “go”.',
    "The card says 'go'.",
    'The card says ‘go’.',
    'The card says: "go".',
    '"Keep going," it said.',
  ]) {
    const found = warnings(text)
    assert.equal(found.length, 1, text)
    assert.equal(found[0].beat, 'dogs')
    assert.equal(found[0].version, '1a')
    assert.match(found[0].detail, /own words/)
    assert.match(found[0].detail, /cards on screen keep the real words/i)
  }
})

test('an aside colon, time, reported speech and apostrophes do not warn', () => {
  for (const text of [
    'Quick thing about the dogs round:',
    'Quick thing about the dogs round: they ran away.',
    'It says the dogs won.',
    'The rules sheet told it to keep going.',
    'The clock reads 1:30.',
    "It's the owner's card and the dogs' round.",
    'It’s the owner’s card and the dogs’ round.',
  ]) assert.deepEqual(warnings(text), [], text)
})

test('owner edits get a warning without changing a pick or its text', () => {
  const input = draftOf('The dogs won.')
  Object.assign(input.draft.beats[0], { picked: '1a', words: 'yes', edited: 'It just says: win.' })
  const before = structuredClone(input)
  assert.deepEqual(lintDraft(input).filter((w) => w.id === 'direct-speech').map((w) => [w.beat, w.version]), [['dogs', '1a']])
  assert.deepEqual(input, before)
})

test('guide lines warn on direct speech and keep aside colons and apostrophes', () => {
  const lines = [
    { n: 1, slug: 'quote', text: 'It says "go".', slotStart: 0, slotEnd: 10 },
    { n: 2, slug: 'colon', text: 'It just says: win.', slotStart: 10, slotEnd: 20 },
    { n: 3, slug: 'aside', text: "Quick thing about the dogs round: it's over.", slotStart: 20, slotEnd: 30 },
  ]
  const before = structuredClone(lines)
  assert.deepEqual(lintLines(lines).filter((w) => w.id === 'direct-speech').map((w) => [w.n, w.slug]), [[1, 'quote'], [2, 'colon']])
  assert.deepEqual(lines, before)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countWords, readingSec, shownTexts, beatReadText, READING } from '../lib/reading.mjs'

test('countWords: words as written, numbers count once', () => {
  assert.equal(countWords('Built. Judged.'), 2)
  assert.equal(countWords('  82,922   tests '), 2)
  assert.equal(countWords(''), 0)
  assert.equal(countWords(null), 0)
})

test('readingSec: 2 s plus 1 s per 3 words, nothing for no words', () => {
  assert.equal(readingSec(0), 0)
  assert.equal(readingSec(3), 3)
  assert.equal(readingSec(9), 5)
  assert.ok(Math.abs(readingSec(4) - (2 + 4 / 3)) < 1e-9)
})

test('readingSec: the numbers can be changed', () => {
  assert.equal(readingSec(6, { readBaseSec: 1, readWordsPerSec: 2 }), 4)
  assert.deepEqual(READING, { readBaseSec: 2, readWordsPerSec: 3 })
})

test('shownTexts: drawn text only, no file refs, no repeats', () => {
  const props = { heading: 'One', items: [{ text: 'a b', image: 'file:x.png' }, { text: 'a b' }], theme: { text: 'skip me' } }
  assert.deepEqual(shownTexts(props), ['One', 'a b'])
})

test('beatReadText: a graphic reads its shots, footage reads its held label only, never verify or the voice', () => {
  const shots = [{ beat: 2, props: { text: 'one two three' } }, { beat: 3, props: { text: 'other' } }]
  assert.equal(beatReadText({ type: 'graphic', voice: 'lots of spoken words here' }, 2, shots), 'one two three')
  assert.equal(beatReadText({ type: 'footage', src: 'A', held: 'a held label', verify: ['PASS 12', 'done'] }, 1, shots), 'a held label')
  assert.equal(beatReadText({ type: 'footage', src: 'A', voice: 'x y z' }, 1, shots), '')
})

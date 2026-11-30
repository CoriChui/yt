// The sheet before the voice: what each beat holds and how much room it has, as a writer's sheet or a talking sheet.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { factProblems, sampleFrom, sheetBeats, sheetText } from '../lib/sheet.mjs'

const cut = (secs, labels = secs.map((_, i) => 'abcdef'[i])) => ({
  name: 'T', fps: 60, width: 1920, height: 1080,
  beats: secs.map((s, i) => ({ scene: 'S01', ...(labels[i] === undefined ? {} : { label: labels[i] }), placeholder: s, note: `note ${i}` })),
})
const fact = (id, text, kind) => ({ id, text, source: 's', ...(kind ? { kind } : {}) })

test('a 10 s beat has room for 23 words', () => assert.equal(sheetBeats(cut([10]), {}, {})[0].maxWords, 23))

test('two beats with one label are refused by name', () => assert.throws(() => sheetBeats(cut([2, 2], ['a', 'a']), {}, {}), /two beats are labelled "a"/))

test('a beat with no label is refused', () => assert.throws(() => sheetBeats(cut([2], [undefined]), {}, {}), /beat 1 has no label/))

test('beats carry their timeline start and their facts', () => {
  const b = sheetBeats(cut([5, 7]), {}, { b: [fact('f1', 'it broke')] })
  assert.deepEqual(b.map((x) => [x.label, x.start, x.sec, x.facts.length]), [['a', 0, 5, 0], ['b', 5, 7, 1]])
})

test('a beat with no facts says so', () => assert.match(sheetText(sheetBeats(cut([5]), {}, {}), { free: false }), /no facts yet/))

test('the writer sheet has the budget, the picture, the facts with ids and the owner\'s words apart', () => {
  const t = sheetText(sheetBeats(cut([10]), {}, { a: [fact('f1', 'it broke'), fact('f2', 'make it fly', 'owner')] }), { free: false, sample: 'Honestly, it built a city.' })
  assert.match(t, /10\.0 s, up to 23 words/)
  assert.match(t, /f1: it broke/)
  assert.match(t, /owner.*f2.*"make it fly"/)
  assert.match(t, /note 0/)
  assert.match(t, /Honestly, it built a city\./)
})

test('the free sheet has prompts and no word budget', () => {
  const t = sheetText(sheetBeats(cut([5]), {}, { a: [fact('f1', 'it broke'), fact('f2', 'make it fly', 'owner')] }), { free: true, sample: 'Honestly.' })
  assert.match(t, /it broke/)
  assert.match(t, /make it fly/)
  assert.match(t, /not lines to read/)
  assert.doesNotMatch(t, /up to \d+ words/)
})

test('the free sheet gives at most three prompts a beat, the owner\'s messages first', () => {
  const facts = { a: [fact('f1', 'one'), fact('f2', 'two'), fact('f3', 'three'), fact('f4', 'mine', 'owner')] }
  const t = sheetText(sheetBeats(cut([5]), {}, facts), { free: true })
  const prompts = t.split('\n').filter((l) => l.startsWith('- say:'))
  assert.equal(prompts.length, 3)
  assert.match(prompts[0], /mine/)
})

test('the free sheet keeps the facts past the prompts, and prints no line from the cut', () => {
  const c = cut([5])
  c.beats[0].voice = 'A written line.'
  const t = sheetText(sheetBeats(c, {}, { a: [fact('f1', 'one'), fact('f2', 'two'), fact('f3', 'three'), fact('f4', 'four'), fact('f5', 'five')] }), { free: true })
  assert.match(t, /^also: four; five$/m)
  assert.doesNotMatch(t, /A written line/)
})

test('a beat that plays its own sound is marked, not prompted', () => {
  const c = cut([5])
  c.beats[0].ownSound = true
  assert.match(sheetText(sheetBeats(c, {}, {}), { free: true }), /its own sound/)
})

test('a fact id used twice, and facts for a beat that is gone, are named', () => {
  assert.deepEqual(factProblems({ a: [fact('f1', 'x')], b: [fact('f1', 'y')], old: [fact('f2', 'z')] }, ['a', 'b']), ['fact id "f1" is used twice', 'facts for "old", which is not a beat'])
})

test('the sample is the quoted paragraph under The model, and nothing when there is none', () => {
  assert.equal(sampleFrom('# V\n\n## The model\n\nAs they said it:\n\n"Honestly, look."\n\nIt runs on.\n\n## Next\n\n"no"'), 'Honestly, look.')
  assert.equal(sampleFrom('# V\n\nnothing'), null)
})

test('a run-on line has the room of every beat it runs over, and those beats take no line', () => {
  const c = cut([5, 5, 5])
  Object.assign(c.beats[0], { voice: 'It runs on.', voiceSpan: 1 })
  const b = sheetBeats(c, {}, {})
  assert.deepEqual(b.map((x) => [x.maxWords, x.covered]), [[23, false], [11, true], [11, false]])
  assert.match(sheetText(b, {}), /The line before runs on over this beat/)
})

test('a fact whose beat is gone is not on the sheet', () => {
  const c = cut([5])
  const text = sheetText(sheetBeats(c, {}, { a: [fact('f1', 'it stays')], gone: [fact('f2', 'it left')] }), {})
  assert.match(text, /it stays/)
  assert.doesNotMatch(text, /it left/)
})

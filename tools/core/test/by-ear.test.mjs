// The by-ear checks: they fire on the night cut's lines the owner could not follow (what-if-boss-ai, 2026-12-07) and stay
// quiet on plain story prose.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { barePossessive, earProblems, gagSubjects, gappedClause, hasVerb, isFragment, trackSentences } from '../lib/by-ear.mjs'

const TH = { fragmentPctMax: 20, fragmentMinSentences: 10, gagSubjectsMin: 3 }
const track = (texts) => trackSentences(texts.map((text, i) => ({ text, at: i + 1 })))
const ids = (texts) => earProblems(track(texts), TH).problems.map((p) => p.id)

// lines of the night guide voice the owner called "hard to grasp the sense"
const NIGHT = [
  'You tape your mouse to a fan, he brings a woodpecker, and she, a drill.',
  'Nobody remembers the actual work. Still, a new record.',
  'Day one. No work got done.',
  'Double. You need a plan, so a cardboard you takes your desk while you sneak away.',
  'And it can\'t tell.',
  'Hers waves on a string, his is a mannequin, and yours holds real coffee.',
  'Then the inflatables, and a dog in a tie.',
  'Silence, then a little battery.',
  'No greeting, no score.',
  'Fast learner.',
  'Not even the top.',
]

// a normal stretch of story narration: every sentence a whole thought
const PROSE = [
  'On Monday you walk into the office and find a screen where your manager used to sit.',
  'It says good morning and asks how you slept.',
  'Then it tells the whole team that it counts every click.',
  'You click once, because you have real work to do.',
  'Your neighbour clicks twice, just to be polite.',
  'By lunch the new guy has taped his mouse to a desk fan.',
  'The boss is thrilled and puts his name on the big board.',
  'Nobody does any real work that day.',
  'On Tuesday the list of tasks is twice as long.',
  'So you build a cardboard copy of yourself and leave it at your desk.',
  'The camera never notices that it is cardboard.',
  'Her decoy waves on a string, and nobody says a word.',
  'Hers is the best one in the room.',
]

test('a sentence with no verb is a fragment; one with a verb, an imperative or a one-word reply is not', () => {
  for (const s of ['Double.', 'Day one.', 'Then the inflatables, and a dog in a tie.', 'Even the hand dryer.', 'A cardboard you.', 'Two hands.']) assert.ok(isFragment(s), s)
  for (const s of ['No work got done.', 'You sneak away.', 'It\'s on.', 'The list prints and prints.', 'Be the plant.', 'No.', 'Who?', 'My bet: that comes first.', 'He packs a box.']) assert.ok(!isFragment(s), s)
  assert.ok(hasVerb('The decoys are still working'))
})

test('the gapped clause "and she, a drill" is found, a whole clause is not', () => {
  assert.equal(gappedClause('You tape your mouse to a fan, he brings a woodpecker, and she, a drill.'), 'and she, a drill')
  assert.equal(gappedClause('You tape your mouse to a fan, and she brings a drill.'), null)
})

test('three comma-joined clauses with three subjects are a gag list; one subject with three verbs is not', () => {
  assert.deepEqual(gagSubjects('You tape your mouse to a fan, he brings a woodpecker, and she, a drill.'), ['you', 'he', 'she'])
  assert.deepEqual(gagSubjects('She plays hers like a piano, he adds elbows, and the boss is thrilled.'), ['she', 'he', 'the boss'])
  assert.equal(gagSubjects('I opened the file, read the log, and found the bug.'), null)
  assert.equal(gagSubjects('It works because we built it, but the first try failed, so we fixed it, then it ran.'), null)
  assert.equal(gagSubjects('Up the stairs, onto the roof: fresh air, freedom, and now nobody trusts anybody.'), null)
})

test('a possessive for a thing not named yet is bare; once named it is fine', () => {
  assert.equal(barePossessive('Hers waves on a string.', "And it can't tell."), 'hers')
  assert.equal(barePossessive('Hers waves on a string.', 'Her decoy is a cardboard cutout.'), null)
  assert.equal(barePossessive('His screen says thanks.', ''), null)
})

test('a sentence that runs from one piece into the next is read whole, on the piece it starts in', () => {
  const s = track(['By Friday, somebody in this office', 'is getting replaced. Who?'])
  assert.deepEqual(s.map((x) => [x.text, x.at]), [['By Friday, somebody in this office is getting replaced.', 1], ['Who?', 2]])
})

test('the night lines fire every check; plain prose fires none', () => {
  const night = ids(NIGHT)
  for (const id of ['fragments', 'gapped-clause', 'gag-list', 'bare-possessive']) assert.ok(night.includes(id), id)
  assert.deepEqual(ids(PROSE), [])
})

test('the fragment share stays quiet under fragmentMinSentences and when fragmentPctMax is unset', () => {
  assert.ok(!ids(NIGHT.slice(0, 2)).includes('fragments'))
  assert.ok(!earProblems(track(NIGHT), { ...TH, fragmentPctMax: undefined }).problems.some((p) => p.id === 'fragments'))
})

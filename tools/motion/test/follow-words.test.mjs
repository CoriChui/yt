// Name tags anchored to voice words: after a retime the marks' times follow the words. Pure data, no render.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { followWords, shotStarts } from '../lib/follow-words.mjs'

const lines = [
  { beat: 2, words: [{ word: 'Alpha', t: 10.0, end: 10.4 }, { word: 'sent', t: 10.5, end: 10.8 }, { word: 'rhinos', t: 11.2, end: 11.7 }] },
]
const shot = () => ({
  name: 'nc-rhinos',
  composition: 'NameTags',
  props: { seconds: 5, marks: [
    { kind: 'tag', label: 'ALPHA', at: 1.2, out: 3.7, word: { beat: 2, phrase: 'Alpha' } },
    { kind: 'bracket', label: 'RHINOS', at: 0.5, out: 3.7, word: { beat: 2, phrase: 'rhinos', offset: -0.1 } },
    { kind: 'tag', label: 'FIXED', at: 2 },
  ] },
})

test('anchored marks take the word time minus the shot start; others stay', () => {
  const r = followWords({ shots: [shot()], lines, startOf: () => 9.5 })
  const m = r.shots[0].props.marks
  assert.equal(m[0].at, 0.5)
  assert.equal(m[0].out, 3.0) // out moves by the same amount, so the mark keeps its length
  assert.equal(m[1].at, 1.6) // 11.2 - 9.5 - 0.1
  assert.equal(m[2].at, 2)
  assert.deepEqual(r.stale, ['nc-rhinos'])
  assert.equal(r.changes.length, 2)
  assert.deepEqual(r.problems, [])
})

test('marks already on their word change nothing and flag nothing', () => {
  const s = shot()
  s.props.marks[0].at = 0.5
  s.props.marks[1].at = 1.6
  const r = followWords({ shots: [s], lines, startOf: () => 9.5 })
  assert.deepEqual(r.stale, [])
  assert.equal(r.changes.length, 0)
})

test('a word that is gone, or a shot with no place on the timeline, is a problem and the mark stays', () => {
  const r = followWords({ shots: [shot()], lines: [{ beat: 2, words: [{ word: 'Alpha', t: 10, end: 10.4 }] }], startOf: () => 9.5 })
  assert.equal(r.shots[0].props.marks[1].at, 0.5)
  assert.match(r.problems[0], /nc-rhinos.*RHINOS.*rhinos/)
  const r2 = followWords({ shots: [shot()], lines, startOf: () => null })
  assert.match(r2.problems[0], /nc-rhinos.*not placed on the timeline/)
})

test('a mark that would land before the shot start is a problem', () => {
  const r = followWords({ shots: [shot()], lines, startOf: () => 11 })
  assert.match(r.problems.join('\n'), /before the shot starts/)
})

test('a reveal starts early enough that the visible change lands on the word', () => {
  const s = shot()
  s.props.marks[0].word.reveal = { duration: 0.8, fraction: 0.25 }
  const r = followWords({ shots: [s], lines, startOf: () => 9.5 })
  assert.equal(r.shots[0].props.marks[0].at, 0.3)
  assert.equal(r.shots[0].props.marks[0].out, 2.8)
  assert.deepEqual(r.problems, [])
})

test('an invalid or too-early reveal leaves the mark in place', () => {
  const s = shot()
  s.props.marks[0].word.reveal = { duration: 2, fraction: 0.5 }
  const run = () => followWords({ shots: [s], lines, startOf: () => 9.5 })
  const early = run()
  assert.match(early.problems[0], /transition.*would start 0.5 s before the shot/)
  assert.equal(early.shots[0].props.marks[0].at, 1.2)
  s.props.marks[0].word.reveal.fraction = 1.1
  const invalid = run()
  assert.match(invalid.problems[0], /reveal fraction must be from 0 to 1/)
  assert.equal(invalid.shots[0].props.marks[0].at, 1.2)
})

test('shot starts: from the beat an overlay or a clip belongs to, or the shot beat number', () => {
  const read = {
    media: { B12_NAMES: '/o/ovl-b12-names.draft.mp4', TELE: '/o/tele-k54.mp4' },
    beats: [{ overlay: { src: 'B12_NAMES', atSec: 0.4 } }, { src: 'TELE' }, {}],
  }
  const starts = [{ start: 0 }, { start: 4 }, { start: 9 }]
  const at = shotStarts(read, starts, [{ name: 'ovl-b12-names' }, { name: 'tele-k54' }, { name: 'x', beat: 3 }, { name: 'lost' }])
  assert.deepEqual(at, [0.4, 4, 9, null])
})

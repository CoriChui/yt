// yt cut coverage: a decision that maps to no beat gets a suggestion of where it may belong, by its words. The scenes and
// the decision are from an animated story (what-if-boss-ai, night of 2026-12-08), where D42 mapped to no beat.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { suggestBeats, suggestionText } from '../lib/coverage.mjs'

const SCENES = [['S01 One week', 7], ['S02 Monday: the interview', 19], ['S03 Tuesday: the click race', 23], ['S04 Wednesday: made-up facts', 13], ['S05 Thursday: the daily limit', 18], ['S06 Friday: the cheaper AI', 25], ['S07 Next Monday: the new teammate', 9]]
const beats = SCENES.flatMap(([scene, n]) => Array.from({ length: n }, (_, k) => ({ scene, label: `${scene.slice(0, 3)}-${String(k + 1).padStart(2, '0')} ${['F-DESK', 'R-WIDE', 'F-SCREEN'][k % 3]}` })))
const D42 = { id: 'D42', at: '2026-12-08 22:10', text: 'build only Monday (new S02, the interview, 19 shots) overnight. Owner, to the storyboard: "ok overnight but only the monday for now".' }

test('a decision naming a day and a scene id points at that scene first, with its beats', () => {
  const s = suggestBeats(D42, beats)
  assert.equal(s.scenes[0].scene, 'S02 Monday: the interview')
  assert.equal(s.scenes[0].first, 8)
  assert.equal(s.scenes[0].last, 26)
  assert.deepEqual(s.scenes[0].hits.sort(), ['interview', 'monday', 's02'])
  assert.equal(s.scenes[1].scene, 'S07 Next Monday: the new teammate')
  assert.match(suggestionText(s), /^; by its words it may belong to scene "S02 Monday: the interview" \(beats 8 to 26; /)
})

test('a shot id in the text points at its beat; framings on many beats say nothing', () => {
  const s = suggestBeats({ text: 'S03-05 keeps the old cup; the desk stays' }, beats)
  assert.deepEqual(s.beats.map((b) => b.label), ['S03-05 R-WIDE'])
  assert.deepEqual(s.beats[0].hits, ['s03-05'])
})

test('nothing in the text points anywhere: no suggestion, the message stays as it was', () => {
  const s = suggestBeats({ text: 'the eyelid bars stay as they are now' }, beats)
  assert.deepEqual(s, { scenes: [], beats: [] })
  assert.equal(suggestionText(s), '')
})

// Word-level line edits on synthetic audio: sine bursts for words, silence between them, fake whisper words. No whisper, no ffmpeg.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkEdited, editedText, findPhrase, matchLevel, phraseTime, renderKept, resolveEdit, snapCut, wordAtTime } from '../lib/line-edit.mjs'

const R = 48000
/** words "a b c" each 0.3 s of sine at amp, 0.2 s of silence between; starts at 0.2 s. Returns { x, words } with whisper-ish times (start a bit late, end a bit late). */
function line(text, { amp = 0.3, gaps = {} } = {}) {
  const toks = text.split(' ')
  const words = []
  let t = 0.2
  for (let k = 0; k < toks.length; k++) {
    words.push({ word: toks[k], start: +(t + 0.02).toFixed(3), end: +(t + 0.34).toFixed(3), truth: [t, t + 0.3] })
    t += 0.3 + (gaps[k] ?? 0.2)
  }
  const x = new Float32Array(Math.round((t + 0.2) * R))
  for (const w of words) for (let i = Math.round(w.truth[0] * R); i < Math.round(w.truth[1] * R); i++) x[i] = amp * Math.sin(i / 5)
  return { x, words: words.map(({ word, start, end }) => ({ word, start, end })), end: x.length / R, truth: words.map((w) => w.truth) }
}
const span = (l) => ({ from: 0, to: l.end })
const text = 'Kin can take quite a lot of damage. I want it to feel fair'

test('a phrase is found; one said twice needs a number, a missing one is named', () => {
  const l = line('the cat and the dog')
  assert.deepEqual(findPhrase(l.words, 'cat and'), { i: 1, j: 2, nth: 1, text: 'cat and' })
  assert.throws(() => findPhrase(l.words, 'the'), /said 2 times.*the#2/)
  assert.equal(findPhrase(l.words, 'the#2').i, 3)
  assert.throws(() => findPhrase(l.words, 'bird'), /not in the line/)
  assert.throws(() => findPhrase(l.words, 'the#3'), /only 2 times/)
})

test('a cut goes to the pause beside the word, not to the whisper time', () => {
  const l = line('one two three')
  const c = snapCut(l.x, R, l.words[1].start)
  assert.ok(c.at > l.truth[0][1] && c.at < l.truth[1][0], `cut ${c.at} sits in the gap between the words`)
  assert.ok(c.db < -60)
})

test('no pause near the word: the cut is refused and says why', () => {
  const l = line('one two three', { gaps: { 0: 0.0 } })   // no gap after the first word
  assert.throws(() => snapCut(l.x, R, l.words[1].start, { windowSec: 0.05 }), /no pause there.*no cut made/)
})

test('start: everything before the phrase goes, text and words follow', () => {
  const l = line('Kin can take quite a lot of damage I want it to feel fair')
  const r = resolveEdit({ x: l.x, span: span(l), words: l.words, text, edit: { start: 'I want' } })
  assert.equal(r.text, 'I want it to feel fair')
  assert.equal(r.keep.length, 1)
  assert.ok(r.keep[0].from > l.truth[7][1] && r.keep[0].from < l.truth[8][0])
  assert.equal(r.words[0].word, 'I')
  assert.equal(r.words[0].start, +(l.words[8].start - r.keep[0].from).toFixed(3))
  assert.equal(r.cuts[0].kind, 'start')
})

test('end: everything after the phrase goes, and the text ends with a full stop', () => {
  const l = line('Kin can take quite a lot of damage. I want it to feel fair')
  const r = resolveEdit({ x: l.x, span: span(l), words: l.words, text: 'Kin can take quite a lot of damage, I want it to feel fair', edit: { end: 'damage' } })
  assert.equal(r.text, 'Kin can take quite a lot of damage.')
  assert.ok(r.keep[0].to > l.truth[7][1] && r.keep[0].to < l.truth[8][0])
})

test('drop a middle span: joins the two sides at the pauses, text loses the words', () => {
  const l = line('and look the crowd grows with it and more')
  const r = resolveEdit({ x: l.x, span: span(l), words: l.words, text: 'and look the crowd grows with it and more.', edit: { drop: ['the crowd grows with it'] } })
  assert.equal(r.text, 'and look and more.')
  assert.equal(r.keep.length, 2)
  const sec = r.keep.reduce((a, g) => a + g.to - g.from, 0)
  assert.ok(sec < l.end - 1.5)
  assert.deepEqual(r.words.map((w) => w.word), ['and', 'look', 'and', 'more'])
  const out = renderKept(l.x, R, r.keep)
  assert.equal(out.length, Math.round(r.keep[0].to * R) - Math.round(r.keep[0].from * R) + Math.round(r.keep[1].to * R) - Math.round(r.keep[1].from * R))
})

test('start and drop together; overlapping cuts are refused', () => {
  const l = line('a b c d e f g h')
  const t = 'a b c d e f g h'
  const r = resolveEdit({ x: l.x, span: span(l), words: l.words, text: t, edit: { start: 'c', drop: 'f g' } })
  assert.equal(r.text, 'C d e h')
  assert.throws(() => resolveEdit({ x: l.x, span: span(l), words: l.words, text: t, edit: { start: 'e', drop: ['b c'] } }), /overlap/)
})

test('a refused cut stops the edit: nothing half done', () => {
  const l = line('a b c d', { gaps: { 1: 0 } })
  assert.throws(() => resolveEdit({ x: l.x, span: span(l), words: l.words, text: 'a b c d', edit: { start: 'c' }, opts: { windowSec: 0.04 } }), /no pause/)
})

test('text edits: capital, trailing comma, a phrase the text does not hold', () => {
  const heard = []
  assert.equal(editedText('So, I want it, and more, and that is it', heard, { start: 'I want', end: 'and more' }), 'I want it, and more.')
  assert.throws(() => editedText('hello there', heard, { start: 'goodbye' }), /not in the line's text/)
})

test('a new take is matched to the old level with a 70 ms lead', () => {
  const old = line('one two').x
  const fresh = Float32Array.from(old, (v) => v * 0.25)
  const m = matchLevel(fresh, old)
  assert.equal(m.samples.length, fresh.length + Math.round(0.07 * R))
  assert.ok(Math.abs(m.gainDb - 12.04) < 0.3)
  const peak = Math.max(...m.samples.slice(Math.round(0.07 * R) + Math.round(0.2 * R), Math.round(0.07 * R) + Math.round(0.4 * R)))
  assert.ok(Math.abs(peak - 0.3) < 0.01)
  assert.throws(() => matchLevel(new Float32Array(100), old), /no speech/)
})

test('the re-transcribe check wants the first and last word', () => {
  const w = (s) => s.split(' ').map((word, i) => ({ word, start: i, end: i + 0.5 }))
  assert.equal(checkEdited(w('I want it to feel fair'), 'I want it to feel fair.').ok, true)
  const bad = checkEdited(w('want it to feel fair'), 'I want it to feel fair.')
  assert.equal(bad.ok, false)
  assert.match(bad.problems[0], /starts with "want", wanted "I"/)
  assert.equal(checkEdited(w('I want it to feel'), 'I want it to feel fair.').ok, false)
  assert.equal(checkEdited([], 'x y').ok, false)
  assert.equal(checkEdited(w('I wnat it to feel fair'), 'I want it to feel fair.').ok, true, 'one slip in the first three words is allowed')
})

test('phrase to timeline time and back', () => {
  const lines = [{ beat: 1, words: [{ word: 'hello', t: 1, end: 1.3 }, { word: 'big', t: 1.4, end: 1.6 }, { word: 'world', t: 1.7, end: 2 }] }, { beat: 2, words: [{ word: 'again', t: 5, end: 5.4 }] }]
  assert.deepEqual(phraseTime(lines, 1, 'big world'), { beat: 1, t: 1.4, end: 2, words: 'big world', from: 2, to: 3 })
  assert.throws(() => phraseTime(lines, 3, 'x'), /no voice line/)
  assert.throws(() => phraseTime(lines, 2, 'nope'), /not in the line/)
  const w = wordAtTime(lines, 1.5)
  assert.equal(w.word, 'big')
  assert.equal(w.context, 'hello [big] world')
  assert.equal(wordAtTime(lines, 3), null)
})

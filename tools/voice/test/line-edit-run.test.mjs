// The files side of line edits: the edits list, rendering with a fake whisper, splicing into a recording, the timeline index.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { decodeMono } from '../../audio/lib/pcm.mjs'
import { editProblems, readEdits, renderLineEdits, resolvedRecord, setEdit, spliceRecording, timelineLines, writeEdits } from '../lib/line-edit-run.mjs'

const R = 48000
// 24-bit mono wav, the same layout yt voice assemble writes (kept here so the test does not pull in the whole audio chain)
function writeWav(file, x) {
  const d = Buffer.alloc(x.length * 3)
  for (let i = 0; i < x.length; i++) d.writeIntLE(Math.max(-8388608, Math.min(8388607, Math.round(x[i] * 8388607))), i * 3, 3)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(R, 24); h.writeUInt32LE(R * 3, 28); h.writeUInt16LE(3, 32); h.writeUInt16LE(24, 34)
  h.write('data', 36); h.writeUInt32LE(d.length, 40)
  fs.writeFileSync(file, Buffer.concat([h, d]))
}
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-line-edit-')))
/** a recording of two lines of sine-burst words ("a b c d e f" at 0.2 s, "g h i j" at 5 s), words with whisper-ish times */
function recording() {
  const x = new Float32Array(10 * R)
  const words = []
  const put = (toks, t0) => toks.forEach((word, k) => {
    const t = t0 + k * 0.5
    for (let i = Math.round(t * R); i < Math.round((t + 0.3) * R); i++) x[i] = 0.3 * Math.sin(i / 5)
    words.push({ word, start: +(t + 0.02).toFixed(3), end: +(t + 0.34).toFixed(3) })
  })
  put('Kin can take lots of damage'.split(' '), 0.2)
  put('then the crowd grows'.split(' '), 5)
  return { x, words, spans: [{ beat: 1, from: 0, to: 3.4 }, { beat: 2, from: 4.8, to: 7.2 }] }
}
const lines = { 1: 'Kin can take lots of damage.', 2: 'Then the crowd grows.' }
const words = (s) => s.split(' ').map((word, i) => ({ word, start: i * 0.5, end: i * 0.5 + 0.3 }))

test('the edits list: set, validate, round trip, and what is refused', () => {
  const dir = tmp()
  const f = path.join(dir, 'voice-edits.json')
  assert.deepEqual(readEdits(f), { version: 1, lines: {} })
  let e = setEdit(readEdits(f), 6, { start: 'Since I have', said: 'start with since' })
  e = setEdit(e, 6, { drop: ['and look'] })
  e = setEdit(e, 6, { drop: ['the crowd'] })
  assert.deepEqual(e.lines['6'], { start: 'Since I have', said: 'start with since', drop: ['and look', 'the crowd'] })
  writeEdits(f, e)
  assert.deepEqual(readEdits(f), e)
  const r = setEdit(e, 6, { replace: { file: '/x.mp3' } })
  assert.deepEqual(r.lines['6'], { said: 'start with since', replace: { file: '/x.mp3' } }, 'a new take stands alone')
  assert.deepEqual(setEdit(r, 6, { end: 'damage' }).lines['6'].replace, undefined, 'a word edit after a replace takes the replace off')
  assert.match(editProblems({ version: 1, lines: { x: { start: 'a' } } })[0], /not a beat number/)
  assert.match(editProblems({ version: 1, lines: { 2: {} } })[0], /nothing to do/)
  assert.match(editProblems({ version: 1, lines: { 2: { start: 'a', zip: 1 } } })[0], /unknown key/)
  fs.writeFileSync(f, '{"version":2}')
  assert.throws(() => readEdits(f), /version/)
})

test('render: cuts, new wav, text, and the check passes on a good listen', () => {
  const rec = recording()
  const dir = tmp()
  const heard = { 1: words('can take lots of damage') }
  const out = renderLineEdits({
    edits: { version: 1, lines: { 1: { start: 'can take', said: 'drop Kin' } } }, spans: rec.spans, words: rec.words, samples: rec.x, lines,
    decode: decodeMono, writeWav, transcribe: (wav) => heard[Number(path.basename(wav, '.wav'))], dir,
  })
  assert.equal(out.length, 1)
  const r = out[0]
  assert.equal(r.ok, true, r.problems.join())
  assert.equal(r.text, 'Can take lots of damage.')
  assert.equal(r.cuts[0].kind, 'start')
  assert.ok(r.cuts[0].at > 0.5 && r.cuts[0].at < 0.7, `cut in the gap after "Kin": ${r.cuts[0].at}`)
  assert.equal(r.said, 'drop Kin')
  const wav = decodeMono(r.wav)
  assert.ok(Math.abs(wav.length / R - r.sec) < 0.01)
  assert.ok(r.sec < 3.4 - 0.4)
  assert.equal(resolvedRecord(out, { voice: 'v.wav' }).lines[0].beat, 1)
})

test('render: a wrong listen fails that line, and a missing pause is reported without stopping the others', () => {
  const rec = recording()
  const dir = tmp()
  for (let i = Math.round(5.25 * R); i < Math.round(5.55 * R); i++) rec.x[i] = 0.2 * Math.sin(i / 5) // no pause before "the" (it starts at 5.5)
  const out = renderLineEdits({
    edits: { version: 1, lines: { 1: { start: 'can take' }, 2: { start: 'the crowd' } } }, spans: rec.spans, words: rec.words, samples: rec.x, lines,
    decode: decodeMono, writeWav, transcribe: () => words('take lots of damage'), dir,
  })
  assert.equal(out[0].ok, false)
  assert.match(out[0].problems[0], /starts with "take", wanted "Can"/)
  assert.equal(out[1].wav, undefined, 'the second line also failed or is not done')
  assert.match(out[1].problems[0], /no pause there/)
})

test('render: a replace is level matched, checked, and a missing file is reported', () => {
  const rec = recording()
  const dir = tmp()
  const take = path.join(dir, 'new.wav')
  writeWav(take, Float32Array.from({ length: 2 * R }, (_, i) => 0.05 * Math.sin(i / 4)))
  const edits = { version: 1, lines: { 1: { replace: { file: take } }, 2: { replace: { file: path.join(dir, 'gone.mp3') } } } }
  const out = renderLineEdits({ edits, spans: rec.spans, words: rec.words, samples: rec.x, lines, decode: decodeMono, writeWav, transcribe: () => words('Kin can take lots of damage'), dir })
  assert.equal(out[0].ok, true, out[0].problems.join())
  assert.ok(out[0].gainDb > 10)
  assert.equal(out[0].text, 'Kin can take lots of damage.')
  const wav = decodeMono(out[0].wav)
  assert.equal(wav.length, Math.round(0.07 * R) + 2 * R)
  assert.ok(Math.max(...wav.slice(R, 2 * R)) > 0.25, 'level matched to the old line')
  assert.match(out[1].problems[0], /is not there/)
})

test('splice: the edited line goes at its own place, the rest of the slot goes quiet, other lines stay', () => {
  const rec = recording()
  const dir = tmp()
  const out = renderLineEdits({ edits: { version: 1, lines: { 1: { start: 'can take' } } }, spans: rec.spans, words: rec.words, samples: rec.x, lines, decode: decodeMono, writeWav, transcribe: () => words('can take lots of damage'), dir })
  const rendered = resolvedRecord(out, { voice: 'v' }).lines
  const s = spliceRecording(rec.x, rendered, rec.spans, { decode: decodeMono })
  assert.deepEqual(s.done, [1])
  assert.equal(s.samples.length, rec.x.length)
  assert.deepEqual(Array.from(s.samples.slice(5 * R, 8 * R)), Array.from(rec.x.slice(5 * R, 8 * R)), 'line 2 is untouched')
  assert.ok(Math.max(...s.samples.slice(0, Math.round(0.4 * R))) > 0.25, 'the first word kept now sits at the start of the slot')
  assert.equal(Math.max(...s.samples.slice(Math.round(rendered[0].sec * R) + 100, Math.round(3.4 * R))), 0, 'the rest of the slot is silent')
})

test('splice: a longer new take that would run into the next line is refused', () => {
  const rec = recording()
  const dir = tmp()
  const long = path.join(dir, 'long.wav')
  writeWav(long, Float32Array.from({ length: 6 * R }, (_, i) => 0.3 * Math.sin(i / 4)))
  const out = renderLineEdits({ edits: { version: 1, lines: { 1: { replace: { file: long } } } }, spans: rec.spans, words: rec.words, samples: rec.x, lines, decode: decodeMono, writeWav, transcribe: () => words('Kin can take lots of damage'), dir })
  const s = spliceRecording(rec.x, resolvedRecord(out, { voice: 'v' }).lines, rec.spans, { decode: decodeMono })
  assert.deepEqual(s.done, [])
  assert.match(s.problems[0], /beat 1: the new line is 6\.07 s and the room before the next line is 4\.75 s/)
})

test('timeline lines: the recording as it is, then an edited line moved to where the edit puts it, never twice', () => {
  const rec = recording()
  const pieces = [
    { beat: 1, from: 0.1, to: 3.4, toTimeline: (t) => 10 + t - 0.1 },
    { beat: 2, from: 4.9, to: 7.2, toTimeline: (t) => 20 + t - 4.9 },
  ]
  const plain = timelineLines(pieces, rec.words)
  assert.equal(plain[0].words[0].word, 'Kin')
  assert.equal(plain[0].words[0].t, 10.12)
  assert.equal(plain[1].words[0].t, 20.12)
  const resolved = { lines: [{ beat: 1, words: [{ word: 'can', start: 0, end: 0.3 }, { word: 'take', start: 0.5, end: 0.8 }] }] }
  const moved = timelineLines(pieces, rec.words, { resolved })
  assert.equal(moved[0].edited, true)
  assert.deepEqual(moved[0].words.map((w) => [w.word, w.t]), [['can', 10], ['take', 10.5]])
  assert.equal(moved[1].edited, false)
  const spliced = timelineLines(pieces, rec.words, { resolved, editedIn: true })
  assert.equal(spliced[0].words[0].word, 'Kin', 'the recording already has the edit: its own words are used')
})

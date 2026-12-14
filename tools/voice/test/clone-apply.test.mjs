// yt voice clone apply and takes with a stubbed service, a stubbed decoder and stubbed yt steps. No network, no real key.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { boothLines } from '../lib/booth-lines.mjs'
import { readItems, runRead, wav16 } from '../lib/clone.mjs'
import { applyAfterRead, applyFiles, beforeApply, mergeWords, setVoiceFile } from '../lib/clone-apply.mjs'
import { makeTakes, takesDir, useTake } from '../lib/clone-takes.mjs'

const RATE = 48000
const config = { audio: { lead: 0.25, tail: 0.3 }, timeline: { fps: 30, width: 320, height: 180 } }
const cut = { name: 't', beats: [
  { label: 'A', placeholder: 3, voice: 'One here.' },
  { label: 'B', placeholder: 3, voice: 'Two here.' },
  { label: 'C', placeholder: 3, voice: 'Three here.' },
] }
const lines = boothLines(cut, { config })
const tone = (sec) => wav16(Float32Array.from({ length: Math.round(sec * RATE) }, (_, i) => 0.3 * Math.sin(i / 7)))
const decode = (f) => {
  const b = fs.readFileSync(f)
  if (b.readUInt16LE(34) === 24) return Float32Array.from({ length: (b.length - 44) / 3 }, (_, i) => b.readIntLE(44 + i * 3, 3) / 8388607)
  return Float32Array.from({ length: (b.length - 44) / 2 }, (_, i) => b.readInt16LE(44 + i * 2) / 32767)
}
function setup() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-clone-apply-')))
  const cfg = { cache: path.join(dir, 'cache'), format: 'wav_48000', pronunciation: [], read: { model: 'eleven_v4', settings: { stability: 0.5 } } }
  const sent = []
  const client = {
    async voice(id) { return { voice_id: id, name: 'O', category: 'professional' } },
    async speak(_id, body) { sent.push(body); return tone(body.seed ? 1 + body.seed / 10 : 1) },
  }
  return { dir, cfg, sent, client, outDir: path.join(dir, 'audio'), voiceId: 'v', decode }
}

test('a line that stayed keeps its words, moved with it; a changed one takes the new ones', () => {
  const oldLines = [{ file: 'a', line: 'one', start: 0, end: 1 }, { file: 'b', line: 'two', start: 1.6, end: 2.6 }, { file: 'c', line: 'three', start: 3.2, end: 4.2 }]
  const newLines = [oldLines[0], { file: 'x', line: 'two new', start: 1.6, end: 3.6 }, { file: 'c', line: 'three', start: 4.2, end: 5.2 }]
  const w = (word, start) => ({ word, start, end: start + 0.2 })
  const m = mergeWords({ oldLines, newLines, oldWords: [w('one', 0.1), w('two', 1.7), w('three', 3.3)], newWords: [w('wun', 0.4), w('two', 1.8), w('new', 2.5), w('tree', 4.9)] })
  assert.deepEqual(m.words.map((x) => [x.word, x.start]), [['one', 0.1], ['two', 1.8], ['new', 2.5], ['three', 4.3]])
  assert.equal(m.kept, 2)
})

test('another take under the same file name is a changed line', () => {
  const l = { file: 'a', line: 'one', start: 0, end: 1 }
  const m = mergeWords({ oldLines: [{ ...l, take: '1' }], newLines: [{ ...l, take: '2' }], oldWords: [{ word: 'old', start: 0.1, end: 0.2 }], newWords: [{ word: 'new', start: 0.1, end: 0.2 }] })
  assert.deepEqual(m.words.map((x) => x.word), ['new'])
})

test('voice.file is set in place, and added when video.json has none', () => {
  const typed = '{ "slug": "x",\n  "voice": { "file": "~/a.wav", "mode": "lines" } }\n'
  assert.equal(setVoiceFile(typed, '~/b.wav'), typed.replace('~/a.wav', '~/b.wav'))
  assert.deepEqual(JSON.parse(setVoiceFile('{"slug": "x"}', '~/b.wav')), { slug: 'x', voice: { file: '~/b.wav' } })
})

function applySetup({ short = null } = {}) {
  const s = setup()
  const files = applyFiles({ outDir: s.outDir, chain: 'volume=10dB', short })
  fs.mkdirSync(s.outDir, { recursive: true })
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'x' }))
  const side = { clone: true, mode: 'read', sec: 2.6, lines: [{ beat: 1, line: 'One here.', file: '/none/a', start: 0, end: 1 }, { beat: 2, line: 'Old two.', file: '/none/b', start: 1.6, end: 2.6 }] }
  fs.writeFileSync(files.sidecar, JSON.stringify(side))
  fs.writeFileSync(files.raw, 'raw')
  const ran = []
  const run = (a, { allowFail = false } = {}) => {
    ran.push(a.join(' ').replaceAll(`${s.dir}/`, ''))
    if (a[1] === 'loudness') fs.writeFileSync(files.loud, 'loud')
    if (a[1] === 'transcribe') fs.writeFileSync(files.words, JSON.stringify([{ word: 'fresh', start: 0.1, end: 0.2 }]))
    if (a[1] === 'script-check') { assert.ok(allowFail); return { status: 1 } }
    return { status: 0 }
  }
  const go = (extra = {}) => applyAfterRead({ root: s.dir, cutFile: path.join(short?.dir ?? s.dir, 'cut.json'), files, chain: 'volume=10dB', short, before: null, lines, voiceValue: '~/v.wav', run, chainRun: (from, to) => fs.copyFileSync(from, to), seconds: () => 2.6, ...extra })
  return { ...s, files, ran, go, side }
}

test('apply runs every step in order, sets voice.file after the retime, and notes what to listen to', async () => {
  const a = applySetup()
  const r = await a.go()
  assert.deepEqual(a.ran, [
    'audio loudness audio/voice-clone.chain.wav --fix',
    'audio transcribe audio/voice-clone.chain.loud.wav',
    'audio script cut.json',
    'audio script-check audio/voice-clone.chain.loud.words.json',
    'audio retime audio/voice-clone.chain.loud.words.json cut.json --write',
    'voice clone mark cut.json --write',
  ])
  assert.equal(JSON.parse(fs.readFileSync(path.join(a.dir, 'video.json'), 'utf8')).voice.file, '~/v.wav')
  assert.match(r.notes[0], /script-check hears a difference/)
  assert.match(r.notes[1], /kept the old take \(beat 2\)/)
  // the next apply keeps from here
  const before = beforeApply(a.files)
  assert.equal(before.lines.length, 2)
  assert.equal(before.words[0].word, 'fresh')
})

test('a Short gets its voice.wav and voice.json, its own script, and video.json is left alone', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-clone-apply-s-')))
  const a = applySetup({ short: { name: 'demo', dir } })
  await a.go()
  assert.equal(fs.readFileSync(path.join(dir, 'voice.wav'), 'utf8'), 'loud')
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'voice.json'), 'utf8')).clone, true)
  assert.equal(fs.readFileSync(path.join(a.outDir, 'voiceover.txt'), 'utf8'), 'One here.\n\nTwo here.\n\nThree here.\n')
  assert.ok(!a.ran.some((x) => x.startsWith('audio script ')))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(a.dir, 'video.json'), 'utf8')), { slug: 'x' })
})

test('a failing step stops the apply before the cut and video.json change', async () => {
  const a = applySetup()
  await assert.rejects(a.go({ run: (x) => { if (x[1] === 'loudness') throw new Error('stopped at yt audio loudness') } }), /stopped at/)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(a.dir, 'video.json'), 'utf8')), { slug: 'x' })
})

test('beforeApply keeps nothing when the sidecar is not the length of the recording', () => {
  const a = applySetup()
  fs.writeFileSync(a.files.words, JSON.stringify([{ word: 'x', start: 0, end: 1 }]))
  assert.equal(beforeApply(a.files, { recordingSec: 9 }), null)
  assert.equal(beforeApply(a.files, { recordingSec: 2.6 }).lines.length, 2)
})

test('takes are made with other seeds beside the line as it was, and --use puts one in without touching the other lines', async () => {
  const s = setup()
  const base = { lines, cfg: s.cfg, voiceId: s.voiceId, outDir: s.outDir, client: s.client, decode }
  await runRead(base)
  const wav = path.join(s.outDir, 'voice-clone.wav')
  const at = (b) => JSON.parse(fs.readFileSync(path.join(s.outDir, 'voice-clone.json'), 'utf8')).lines.find((l) => l.beat === b)
  const cutOf = (b) => Buffer.from(decode(wav).slice(...at(b).samples).buffer)
  const first = [cutOf(1), cutOf(3)]
  s.sent.length = 0
  const r = await makeTakes({ ...base, beat: 2, n: 2 })
  assert.deepEqual(s.sent.map((b) => b.seed), [1, 2])
  assert.deepEqual(r.takes.map((t) => [t.n, t.seed]), [[0, null], [1, 1], [2, 2]])
  assert.ok(r.takes.every((t) => fs.existsSync(t.listen) && t.listen.startsWith(takesDir(s.outDir, 2))))
  // more takes append, with new seeds
  await makeTakes({ ...base, beat: 2, n: 1 })
  assert.equal(s.sent.at(-1).seed, 3)

  const was = at(2).end - at(2).start
  useTake({ ...base, beat: 2, n: 2 })
  s.sent.length = 0
  const w = await runRead({ ...base, only: new Set([2]), recut: new Set([2]) })
  assert.equal(s.sent.length, 0)
  assert.ok(w.wrote)
  assert.ok(at(2).end - at(2).start > was + 0.1)
  assert.deepEqual([cutOf(1), cutOf(3)], first)
  // and back
  useTake({ ...base, beat: 2, n: 0 })
  await runRead({ ...base, only: new Set([2]), recut: new Set([2]) })
  assert.ok(Math.abs(at(2).end - at(2).start - was) < 0.002)
  // the picked take is the line's cache file, so a whole read keeps it
  const it = readItems({ lines, cfg: s.cfg, voiceId: s.voiceId })[1]
  assert.equal(at(2).file, it.file)
})

test('a take of an older text is refused, and so is a take that is not there', async () => {
  const s = setup()
  const base = { lines, cfg: s.cfg, voiceId: s.voiceId, outDir: s.outDir, client: s.client, decode }
  await makeTakes({ ...base, beat: 2, n: 1 })
  const other = boothLines({ ...cut, beats: cut.beats.map((b, i) => (i === 1 ? { ...b, voice: 'New two.' } : b)) }, { config })
  assert.throws(() => useTake({ ...base, lines: other, beat: 2, n: 0 }), /another text or other rules/)
  assert.throws(() => useTake({ ...base, beat: 2, n: 7 }), /has no take 7/)
  assert.throws(() => useTake({ ...base, beat: 3, n: 0 }), /make some with/)
})

test('a dry run of takes sends nothing', async () => {
  const s = setup()
  const r = await makeTakes({ lines, beat: 2, n: 3, cfg: s.cfg, voiceId: s.voiceId, outDir: s.outDir, client: s.client, decode, dryRun: true })
  assert.equal(r.toMake, 3)
  assert.equal(s.sent.length, 0)
  assert.ok(!fs.existsSync(s.outDir))
})

test('apply runs yt motion follow-words after the retime only when motion.json has word-anchored marks', async () => {
  const plain = applySetup()
  fs.writeFileSync(path.join(plain.dir, 'motion.json'), JSON.stringify({ shots: [{ name: 'a', props: { marks: [{ at: 1 }] } }] }))
  await plain.go()
  assert.ok(!plain.ran.some((c) => c.startsWith('motion')))
  const anchored = applySetup()
  fs.writeFileSync(path.join(anchored.dir, 'motion.json'), JSON.stringify({ shots: [{ name: 'a', props: { marks: [{ at: 1, word: { beat: 1, phrase: 'One' } }] } }] }))
  await anchored.go()
  const i = anchored.ran.findIndex((c) => c.startsWith('audio retime'))
  assert.equal(anchored.ran[i + 1], 'motion follow-words --write')
})

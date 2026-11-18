// The retime planner and the retime step: a cut list moved to the trimmed voice. Pure data and a temp video folder, no mic, no whisper.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { applyEdits, planRetime } from '../lib/free-retime.mjs'
import { retimeStep, writeFree, freeDir } from '../free.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'

const ph = (voiceStart, pictureStart, voiceEnd = voiceStart + 1) => ({ n: 0, text: 'x', voiceStart, voiceEnd, pictureStart, pictureEnd: pictureStart + 1, take: 'seg-0001.wav' })
const place = (...durs) => ({ fps: 10, beats: durs.map((d, i) => ({ label: `B${i + 1}`, placeholder: d })) })
const run = (raw, phrases, opts = {}) => planRetime({ raw, fps: 10, map: { sec: opts.sec, phrases }, trims: opts.trims ?? [], hookBeats: opts.hookBeats ?? 0 })
const startsOf = (plan) => plan.beats.map((b) => b.newStart)

test('phrases that came earlier on the trimmed voice pull their beats earlier, and the picture under each stays the same', () => {
  const plan = run(place(4, 4, 4), [ph(0.5, 0.5), ph(3, 4), ph(6.5, 8.5)])
  assert.deepEqual(startsOf(plan), [0, 3, 6])
  assert.deepEqual(plan.beats.map((b) => b.newEnd), [3, 6, 10], 'the last beat keeps its length')
  assert.deepEqual(plan.problems, [])
})

test('a phrase that began part way into a beat keeps its lead-in', () => {
  const plan = run(place(4, 4), [ph(0.5, 0.5), ph(4.5, 6)])
  assert.deepEqual(startsOf(plan), [0, 2.5])
})

test('a beat with no phrase over it is kept at its length and listed', () => {
  const plan = run(place(4, 2, 4), [ph(0.5, 0.5), ph(5.5, 6.5)])
  assert.deepEqual(startsOf(plan), [0, 3, 5])
  assert.equal(plan.beats[1].status, 'kept')
  assert.match(plan.problems.join('\n'), /beat 2 "B2".*no phrase/)
  assert.equal(plan.beats[0].newEnd - plan.beats[0].newStart, 3, 'the beat before gives the difference')
})

test('a trim that covers a beat start keeps that beat and lists it', () => {
  const plan = run(place(4, 4, 4), [ph(0.5, 0.5), ph(3.2, 4.8), ph(6.5, 8.5)], { trims: [{ id: 2, start: 3.5, end: 4.5 }] })
  assert.equal(plan.beats[1].status, 'kept')
  assert.match(plan.problems.join('\n'), /beat 2 .*trim 2.*crosses/)
  assert.deepEqual(startsOf(plan), [0, 2, 6])
})

test('hook beats are not moved and are reported', () => {
  const plan = run(place(4, 4, 4), [ph(0.5, 0.5), ph(3, 4), ph(6.5, 8.5)], { hookBeats: 1 })
  assert.equal(plan.beats[0].status, 'hook')
  assert.deepEqual(startsOf(plan), [0, 4, 6])
  assert.match(plan.problems.join('\n'), /beat 2.*lands 1\.0 s late/)
  assert.match(plan.problems.join('\n'), /hook beat 1/)
})

test('a beat that would need under one frame keeps its length and the shortfall is listed', () => {
  const plan = run(place(4, 4, 4), [ph(0.5, 0.5), ph(0, 4), ph(6, 8)])
  assert.equal(plan.beats[0].newEnd - plan.beats[0].newStart, 4)
  assert.match(plan.problems.join('\n'), /beat 1.*no room/)
})

test('a phrase after the end of the cut is listed, not placed', () => {
  const plan = run(place(4), [ph(0.5, 0.5), ph(5, 30)])
  assert.match(plan.problems.join('\n'), /after the end of the cut/)
})

test('the voice length against the new cut length is listed when they differ by a frame or more', () => {
  const plan = run(place(4, 4), [ph(0.5, 0.5), ph(3, 4)], { sec: 9 })
  assert.match(plan.problems.join('\n'), /voice is 9\.0 s.*cut is 7\.0 s/)
})

test('longer beats are listed as needing more source', () => {
  const plan = run(place(2, 2), [ph(0.5, 0.5), ph(3, 2)])
  assert.equal(plan.beats[0].grows, 1)
  assert.match(plan.notes.join('\n'), /beat 1.*1\.0 s longer/)
})

test('edits rewrite dur, out and placeholder and keep speed', () => {
  const raw = { fps: 10, media: { A: '/x/a.mp4' }, beats: [
    { label: 'one', placeholder: 4 },
    { label: 'two', src: 'A', in: 10, dur: 4 },
    { label: 'three', src: 'A', in: 20, pad: 1, out: 24 },
    { label: 'four', src: 'A', in: 30, dur: 8, speed: 2 },
    { label: 'five', placeholder: 3 },
  ] }
  const plan = planRetime({ raw, fps: 10, map: { phrases: [ph(0.5, 0.5), ph(3, 4), ph(5.5, 8.5), ph(8.5, 13.5), ph(10.5, 17.5)] }, trims: [], hookBeats: 0 })
  const out = applyEdits(raw, plan.edits)
  assert.equal(out.beats[0].placeholder, 3)
  assert.equal(out.beats[1].dur, 2)
  assert.equal(out.beats[2].out, 22)
  assert.equal(out.beats[3].dur, 4)
  assert.equal(out.beats[3].speed, 2)
  const cut = readCut(out, { config: null, root: '/' })
  assert.deepEqual(timelineStarts(cut).map((s) => s.start), plan.beats.map((b) => b.newStart))
  assert.equal(raw.beats[0].placeholder, 4, 'the input is not changed')
})

// ---- the step ----

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg'
void skip

function folder({ mode = 'free', cutRaw = { fps: 10, beats: [{ label: 'a', placeholder: 4 }, { label: 'b', placeholder: 4 }] } } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-retime-')))
  const root = path.join(dir, 'video')
  fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, ...(mode ? { voice: { mode } } : {}) }))
  fs.writeFileSync(path.join(root, 'cut.json'), `${JSON.stringify(cutRaw, null, 2)}\n`)
  const config = loadConfig(root).config
  const audio = path.join(config.paths.output, 'audio')
  fs.mkdirSync(freeDir(config), { recursive: true })
  writeFree(config, { version: 1, picture: { file: '/p.mp4', name: 'p.mp4' }, takes: [{ file: 'seg-0001.wav', offset: 0, dur: 8, at: 'now' }] })
  fs.writeFileSync(path.join(freeDir(config), 'trims.json'), JSON.stringify({ version: 1, takes: ['seg-0001.wav'], trims: [{ id: 1, take: 'seg-0001.wav', kind: 'stall', start: 3.5, end: 4, status: 'approved' }] }))
  fs.writeFileSync(path.join(audio, 'voice-free.map.json') , JSON.stringify({ version: 1, mode: 'free', picture: 'p.mp4', voice: 'voice-free.wav', sec: 7, takes: [], trims: [1], phrases: [ph(0.5, 0.5), ph(3, 4.5)] }))
  const old = new Date(Date.now() - 60000)
  fs.utimesSync(path.join(freeDir(config), 'trims.json'), old, old)
  return { dir, root, config, ctx: { root, config }, audio }
}
const readCutFile = (f) => JSON.parse(fs.readFileSync(path.join(f.root, 'cut.json'), 'utf8'))

test('retime refuses outside free mode', () => {
  const f = folder({ mode: null })
  assert.throws(() => retimeStep(f.ctx, {}), /free-take mode/)
})

test('retime refuses with no map', () => {
  const f = folder()
  fs.rmSync(path.join(f.audio, 'voice-free.map.json'))
  assert.throws(() => retimeStep(f.ctx, {}), /yt voice free build/)
})

test('retime refuses when the map is older than the approved trims', () => {
  const f = folder()
  const t = path.join(freeDir(f.config), 'trims.json')
  const later = new Date(Date.now() + 60000)
  fs.utimesSync(t, later, later)
  assert.throws(() => retimeStep(f.ctx, {}), /older than the approved trims/)
})

test('retime refuses when the approved trims are not the ones the map was built with', () => {
  const f = folder()
  const t = path.join(freeDir(f.config), 'trims.json')
  const doc = JSON.parse(fs.readFileSync(t, 'utf8'))
  doc.trims[0].status = 'rejected'
  fs.writeFileSync(t, JSON.stringify(doc))
  const old = new Date(Date.now() - 60000)
  fs.utimesSync(t, old, old)
  assert.throws(() => retimeStep(f.ctx, {}), /older than the approved trims/)
})

test('propose writes only the proposal', () => {
  const f = folder()
  const before = fs.readFileSync(path.join(f.root, 'cut.json'), 'utf8')
  const r = retimeStep(f.ctx, {})
  assert.equal(fs.readFileSync(path.join(f.root, 'cut.json'), 'utf8'), before)
  assert.ok(fs.existsSync(path.join(f.audio, 'voice-free.retime.json')))
  assert.match(r.text, /beat 1 "a"/)
})

test('apply keeps a backup and moves the beats', () => {
  const f = folder()
  const before = fs.readFileSync(path.join(f.root, 'cut.json'), 'utf8')
  retimeStep(f.ctx, {})
  const r = retimeStep(f.ctx, { apply: true })
  const bak = fs.readdirSync(f.root).filter((n) => n.startsWith('cut.json.bak-'))
  assert.equal(bak.length, 1)
  assert.equal(fs.readFileSync(path.join(f.root, bak[0]), 'utf8'), before)
  assert.equal(readCutFile(f).beats[0].placeholder, 2.5)
  assert.match(r.text, /cut\.json/)
  assert.throws(() => retimeStep(f.ctx, {}), /already moved/)
  assert.throws(() => retimeStep(f.ctx, { apply: true }), /already moved/)
})

test('apply without a proposal, or after cut.json changed, is refused', () => {
  const f = folder()
  assert.throws(() => retimeStep(f.ctx, { apply: true }), /no proposal/)
  retimeStep(f.ctx, {})
  const c = readCutFile(f)
  c.beats[0].note = 'edited'
  fs.writeFileSync(path.join(f.root, 'cut.json'), JSON.stringify(c))
  assert.throws(() => retimeStep(f.ctx, { apply: true }), /cut\.json changed/)
})

test('a beat marked hookEnd is the end of the locked hook, and the file keeps its indent', () => {
  const f = folder({ cutRaw: { fps: 10, beats: [{ label: 'a', placeholder: 4, hookEnd: true }, { label: 'b', placeholder: 4 }] } })
  const r = retimeStep(f.ctx, {})
  assert.equal(r.plan.beats[0].status, 'hook')
  assert.match(r.text, /hook beat 1 "a" is locked/)
  assert.match(r.text, /On their yes: yt voice free retime --apply/)
  retimeStep(f.ctx, { apply: true })
  assert.match(fs.readFileSync(path.join(f.root, 'cut.json'), 'utf8'), /^\{\n  "fps"/)
})

test('--hook-beats keeps that many beats when nothing is marked', () => {
  const f = folder()
  assert.equal(retimeStep(f.ctx, { hookBeats: 1 }).plan.beats[0].status, 'hook')
})

test('sound cues move with their beat, keep their offset, clamp when the beat got short, and apply writes them', () => {
  const raw = { fps: 10, sfx: [{ at: 0.5, file: 'a.wav' }, { at: 5, file: 'b.wav' }, { at: 7.8, file: 'c.wav' }, { at: '0:09.5', file: 'd.wav' }], beats: [{ label: 'B1', placeholder: 4 }, { label: 'B2', placeholder: 4 }, { label: 'B3', placeholder: 4 }] }
  const plan = planRetime({ raw, fps: 10, map: { phrases: [ph(0.5, 0.5), ph(3, 4), ph(6, 8)] }, trims: [], hookBeats: 0 })
  assert.deepEqual(plan.cues.map((c) => [c.oldAt, c.newAt]), [[0.5, 0.5], [5, 4], [7.8, 5.9], [9.5, 7.5]])
  assert.equal(plan.cues[2].clamped, true)
  assert.match(plan.problems.join('\n'), /sfx cue 3 .*last frame/)
  assert.match(plan.notes.join('\n'), /sfx cue 2 \(b\.wav\): 0:05\.0 to 0:04\.0/)
  assert.doesNotMatch(plan.notes.join('\n'), /not moved/)
  const out = applyEdits(raw, plan.edits, plan.cues)
  assert.deepEqual(out.sfx.map((c) => c.at), [0.5, 4, 5.9, 7.5])
  assert.equal(raw.sfx[1].at, 5)
})

test('a cue in a kept hook beat does not move', () => {
  const raw = { fps: 10, sfx: [{ at: 1, file: 'a.wav' }], beats: [{ label: 'B1', placeholder: 4 }, { label: 'B2', placeholder: 4 }] }
  const plan = planRetime({ raw, fps: 10, map: { phrases: [ph(0.5, 0.5), ph(3, 4)] }, trims: [], hookBeats: 1 })
  assert.equal(plan.cues[0].newAt, 1)
})

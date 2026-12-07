// Beat lengths before the voice: room in the booth, pauses by kind, shots cut to the phrase. Off unless asked for.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { pacePlan, pauseKind, phraseWords, roomProblem, splitBeat } from '../lib/pace.mjs'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
const base = loadConfig(null).config
const cfg = (voice) => ({ ...base, voice: { ...base.voice, ...voice } })
const ROOM = { booth: { ...base.voice.booth, room: { before: 0.5, after: 2.5 } } }
const raw = () => ({ name: 'T', fps: 30, width: 1280, height: 720, media: { A: 'a.mp4' }, beats: [
  { label: 'a', src: 'A', in: 0, dur: 4, voice: 'one two three four' },
  { label: 'quiet', placeholder: 3 },
  { label: 'b', src: 'A', in: 10, dur: 20, voice: 'five six', peak: 'fail' },
  { label: 'b2', src: 'A', in: 40, dur: 10 },
] })
const secs = (cut, config = base) => timelineStarts(readCut(cut, { config })).map((s) => +(s.end - s.start).toFixed(2))

test('nothing is on by default', () => {
  assert.equal(base.voice.pauses ?? null, null)
  assert.equal(base.voice.booth.room ?? null, null)
  assert.equal(pacePlan(raw(), { config: base }).changed, false)
})

test('the room is at most 3 seconds a line', () => {
  assert.match(roomProblem(null), /not set/)
  assert.match(roomProblem({ before: 1, after: 2.5 }), /at most 3 s/)
  assert.equal(roomProblem({ before: 0.5, after: 2.5 }), null)
})

test('the booth copy: the guide plus the room, longer or shorter, silent beats out, the cut itself untouched', () => {
  const r = raw()
  const p = pacePlan(r, { config: cfg(ROOM), booth: true, guide: (l) => (l === 'a' ? 5 : 2) })
  assert.deepEqual(p.cut.beats.map((b) => b.label), ['a', 'b'])
  assert.deepEqual(secs(p.cut), [8, 5])
  assert.deepEqual([p.cut.beats[0].voiceAt, p.dropped], [0.5, ['quiet', 'b2']])
  assert.deepEqual(r, raw())
})

test('a recording too short for the room plays slower in the copy', () => {
  const p = pacePlan(raw(), { config: cfg(ROOM), booth: true, guide: () => 5, sourceLen: { A: 6 } })
  assert.equal(secs(p.cut)[0], 8)
  assert.ok(p.cut.beats[0].speed < 1)
})

test('pauses by kind: a peak, a join and a plain line', () => {
  const pauses = { join: 1, line: 2.5, peak: 6, joins: ['a'] }
  assert.deepEqual([pauseKind(raw().beats, 0, pauses), pauseKind(raw().beats, 2, pauses), pauseKind(raw().beats, 0, { ...pauses, joins: [] })], ['join', 'peak', 'line'])
  const p = pacePlan(raw(), { config: cfg({ pauses }), guide: () => 3 })
  assert.deepEqual(secs(p.cut), [4.27, 3, 9.27, 10])
  assert.equal(validate('cut', p.cut).length, 0)
})

test('an ownSound beat keeps its length', () => {
  const r = raw()
  r.beats[2].ownSound = true
  assert.equal(secs(pacePlan(r, { config: cfg({ pauses: { join: 1, line: 1, peak: 1 } }), guide: () => 3 }).cut)[2], 20)
})

test('a phrase is found by its words, in order', () => {
  assert.deepEqual(phraseWords("It's one, and it's two.", ["it's one", "it's two"]), [0, 3])
  assert.throws(() => phraseWords('one two', ['two', 'one']), /"one" is not in/)
})

test('a beat cut by phrase: the line runs on over its shots, each from where its words start', () => {
  const b = { label: 'b', src: 'A', in: 10, dur: 10, voice: 'one two three four', peak: 'fail', hookEnd: true }
  const got = splitBeat(b, [{ phrase: 'one', src: 'A', in: 1 }, { phrase: 'three', src: 'B', in: 2, speed: 2 }], { sec: 10, lead: 1, guide: 8 })
  assert.deepEqual(got.map((x) => [x.label, x.src, x.in, x.dur, x.speed, x.voice, x.voiceSpan, x.peak, x.hookEnd]), [
    ['b', 'A', 1, 5, undefined, 'one two three four', 1, 'fail', undefined], ['b (2)', 'B', 2, 10, 2, undefined, undefined, undefined, true],
  ])
  assert.throws(() => splitBeat({ ...b, type: 'graphic' }, [{ phrase: 'one' }], { sec: 1, lead: 0, guide: 1 }), /only a plain footage beat/)
  const p = pacePlan(raw(), { config: base, guide: () => 3, shots: { a: [{ phrase: 'one', src: 'A', in: 0 }, { phrase: 'three', src: 'A', in: 5 }] } })
  assert.deepEqual([p.split, +(secs(p.cut)[0] + secs(p.cut)[1]).toFixed(2), validate('cut', p.cut)], [['a'], 4, []])
  assert.throws(() => pacePlan(raw(), { config: base, shots: { nope: [] } }), /"nope"/)
})

test('the command: a proposal first, --write changes the cut, and it refuses what it can\'t do', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-pace-')))
  const put = (f, x) => fs.writeFileSync(path.join(dir, f), JSON.stringify(x))
  const video = (voice) => put('video.json', { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode: 'lines', ...voice } })
  const run = (...args) => {
    const r = spawnSync(process.execPath, [VOICE, 'pace', '--estimate', ...args], { cwd: dir, encoding: 'utf8', timeout: 20000, env: { ...process.env, YT_PROJECT: '' } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const cut = { name: 'T', fps: 30, width: 1280, height: 720, beats: [{ label: 'a', placeholder: 2, voice: 'one two three four five' }] }
  put('cut.json', cut)
  video({})
  assert.match(run().err, /nothing to do/)
  assert.match(run('--booth').err, /voice\.booth\.room is not set/)
  video({ pauses: { join: 1, line: 2, peak: 4 }, booth: { room: { before: 0.5, after: 2.5 } } })
  assert.match(run().out, /pace-cut\.json[\s\S]*nothing in cut\.json changed/)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'cut.json'), 'utf8')), cut)
  assert.match(run('--booth').out, /yt voice booth .*booth-cut\.json/)
  assert.match(run('--booth', '--write').err, /never changes the cut/)
  assert.match(run('--write').out, /wrote .*cut\.json/)
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'cut.json'), 'utf8')).beats[0].placeholder > 4)
  video({ pauses: { join: 1, line: 2, peak: 4 }, file: 'voice/x.wav' })
  assert.match(run('--write').err, /timed to a recording/)
})

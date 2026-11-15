// yt audio tighten: the dead air after a line closed once the voice is timed. Idle tails trimmed, moving tails sped up
// (frame change measured on tiny generated clips), ownSound and cue limits, nothing written without --write, sound cues moved.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { writeSource } from '../lib/source.mjs'
import { measureMovement, tightenPlan } from '../lib/tighten.mjs'

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs')
const { config: defaults } = loadConfig(null)
const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { timeout: 10000 }).status === 0
const skip = !hasFfmpeg && 'ffmpeg is missing'
const clone = (x) => JSON.parse(JSON.stringify(x))
const say = (text, t0, per = 0.4) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * per).toFixed(3), end: +(t0 + i * per + 0.3).toFixed(3) }))

const dir = mkdtempSync(join(tmpdir(), 'yt-tighten-'))
const STILL = join(dir, 'still.mp4')
const MOVING = join(dir, 'moving.mp4')
if (hasFfmpeg) {
  // 30 s at 5 fps and 64x48: a held gray frame, and a bar sweeping across the picture
  const make = (out, src) => assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', src, '-pix_fmt', 'yuv420p', out]).status, 0)
  make(STILL, 'color=c=gray:s=64x48:r=5:d=30')
  make(MOVING, "nullsrc=s=64x48:r=5:d=30,geq=lum='mod(X*4+T*300,256)':cb=128:cr=128")
}

// Beat 1 is 6 s and its line ends at about 1.35 s: a 4.9 s pause to the next line, 0.6 wanted, so 4.3 s can go.
const CUT = {
  name: 'Tighten test',
  fps: 30,
  media: { S: STILL, M: MOVING },
  beats: [
    { label: 'Hook', src: 'S', in: 0, dur: 6, voice: 'One two three.', voiceAt: 0.25 },
    { label: 'Next', src: 'S', in: 20, dur: 1.7, voice: 'Four five six.', voiceAt: 0.25 },
    { label: 'Last', src: 'S', in: 10, dur: 4, voice: 'Seven eight nine.', voiceAt: 0.25 },
  ],
}
const SPANS = [{ beat: 1, voice: 'One two three.', from: 0.5, to: 1.6 }, { beat: 2, voice: 'Four five six.', from: 3, to: 4.1 }, { beat: 3, voice: 'Seven eight nine.', from: 5, to: 6.1 }]
const OPT = { lead: 0.25, tail: 0.3, config: defaults }
const frames = (raw, k, config = defaults) => { const s = timelineStarts(readCut(raw, { config }))[k]; return s.endFrame - s.startFrame }

test('measureMovement tells a held picture from a moving one', { skip }, () => {
  assert.ok(measureMovement(STILL, 1, 3) < 0.3)
  assert.ok(measureMovement(MOVING, 1, 3) > 5)
  assert.equal(measureMovement(join(dir, 'missing.mp4'), 1, 3), null)
})

test('an idle tail is trimmed, to keepSec after the voice at most, and the pause becomes the target', { skip }, () => {
  const plan = tightenPlan(clone(CUT), SPANS, OPT)
  assert.equal(plan.changes.length, 1)
  const c = plan.changes[0]
  assert.equal(c.beat, 1)
  assert.equal(c.action, 'trim')
  assert.ok(c.tailMotion < 0.3)
  assert.ok(Math.abs(c.trimSec - 4.3) < 0.1, `trimmed ${c.trimSec}`)
  assert.ok(Math.abs(c.gapAfter - 0.6) < 0.1)
  assert.equal(frames(plan.cut, 0), 180 - Math.round(c.trimSec * 30))
  assert.equal(plan.cut.beats[0].speed, undefined)
  assert.match(plan.report, /beat 1 "Hook": the tail is idle/)
  // nothing is left to close on the tightened cut
  assert.equal(tightenPlan(plan.cut, SPANS, OPT).changes.length, 0)
})

test('a moving tail is sped up instead, by at most maxSpeed, and says so in speedBy', { skip }, () => {
  const cut = clone(CUT)
  cut.beats[0].src = 'M'
  const plan = tightenPlan(cut, SPANS, OPT)
  const c = plan.changes[0]
  assert.equal(c.action, 'speed')
  assert.ok(c.tailMotion > 0.3)
  assert.ok(c.speed > 1 && c.speed <= 1.25 + 1e-3, `speed ${c.speed}`)
  assert.deepEqual(plan.cut.beats[0].speedBy, { by: 'tighten', speed: c.speed })
  assert.equal(plan.cut.beats[0].speed, c.speed)
  assert.equal(plan.cut.beats[0].dur, 6, 'the source range is unchanged')
  const saved = 180 - frames(plan.cut, 0)
  assert.ok(Math.abs(saved / 30 - c.savedSec) < 1 / 30 + 1e-6)
  assert.ok(c.savedSec > 0.1 && c.savedSec < 4.3, 'the cap leaves the rest of the pause')
})

test('a slice that the next beat goes on from is sped up even when its tail is idle', { skip }, () => {
  const cut = clone(CUT)
  cut.beats[1].in = 6 // beat 1 plays S 0 to 6, beat 2 goes on from 6
  const plan = tightenPlan(cut, SPANS, OPT)
  assert.equal(plan.changes[0].action, 'speed')
  assert.match(plan.changes[0].why, /goes on from the same recording/)
})

test('a beat marked ownSound is left alone, and said so', { skip }, () => {
  const cut = clone(CUT)
  cut.beats[0].ownSound = true
  const plan = tightenPlan(cut, SPANS, OPT)
  assert.deepEqual(plan.changes, [])
  assert.equal(plan.changed, false)
  assert.match(plan.skipped[0].why, /ownSound/)
  assert.deepEqual(plan.cut, cut)
})

test('a sound cue in the tail stops the trim at the cue plus its hold; one at the very end leaves nothing', { skip }, () => {
  const lib = mkdtempSync(join(tmpdir(), 'yt-tighten-sfx-'))
  writeFileSync(join(lib, 'c.wav'), '')
  const config = { ...clone(defaults), audio: { ...defaults.audio, sfx: { ...defaults.audio.sfx, dir: lib } } }
  const at = (t) => tightenPlan({ ...clone(CUT), sfx: [{ at: t, file: 'c.wav' }] }, SPANS, { ...OPT, config })
  const p = at(5)
  assert.equal(p.changes.length, 1)
  assert.ok(Math.abs(p.changes[0].trimSec - 0.4) < 0.05, `trimmed ${p.changes[0].trimSec}`)
  assert.ok(frames(p.cut, 0, config) / 30 >= 5.6 - 1e-6, 'the beat still holds the cue and its 0.6 s')
  const q = at(5.7)
  assert.deepEqual(q.changes, [])
  assert.match(q.skipped[0].why, /sound cue at 5\.70 s/)
})

test('cues move with their beats: a cue in a later beat moves earlier by exactly the trim', { skip }, () => {
  const lib = mkdtempSync(join(tmpdir(), 'yt-tighten-sfx-'))
  for (const f of ['a.wav', 'b.wav']) writeFileSync(join(lib, f), '')
  const config = { ...clone(defaults), audio: { ...defaults.audio, sfx: { ...defaults.audio.sfx, dir: lib } } }
  const plan = tightenPlan({ ...clone(CUT), sfx: [{ at: 1, file: 'a.wav' }, { at: 7, file: 'b.wav', gain: -9 }] }, SPANS, { ...OPT, config })
  const trim = plan.changes[0].trimSec
  assert.deepEqual(plan.cut.sfx, [{ at: 1, file: 'a.wav' }, { at: Math.round((7 - trim) * 1000) / 1000, file: 'b.wav', gain: -9 }])
  assert.deepEqual(plan.cues.map((c) => [c.at, c.beat]), [[7, 2]])
})

// ---- the command ----

function project(extra = {}) {
  const root = join(dir, `video-${Math.random().toString(36).slice(2)}`)
  mkdirSync(join(root, 'out'), { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(root, 'out') } }))
  const text = `${JSON.stringify(CUT, null, 2)}\n`
  writeFileSync(join(root, 'cut.json'), text)
  const take = join(root, 'take.wav')
  writeFileSync(take, 'a take')
  const words = join(root, 'take.words.json')
  writeFileSync(words, JSON.stringify([...say('One two three.', 0.5), ...say('Four five six.', 3), ...say('Seven eight nine.', 5)]))
  writeSource(words, take)
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(root, 'out') }, voice: { file: take }, ...extra }))
  const run = (...a) => spawnSync(process.execPath, [cli, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  return { root, text, words, run }
}

test('yt audio tighten writes tighten.json and changes cut.json only with --write', { skip }, () => {
  const p = project()
  assert.equal(p.run('retime', p.words, '--write').status, 0)
  const timed = readFileSync(join(p.root, 'cut.json'), 'utf8')
  const r = p.run('tighten')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /beat 1 "Hook": the tail is idle/)
  assert.match(r.stdout, /cut\.json not changed; run again with --write to apply/)
  assert.equal(readFileSync(join(p.root, 'cut.json'), 'utf8'), timed)
  const saved = JSON.parse(readFileSync(join(p.root, 'out', 'audio', 'tighten.json'), 'utf8'))
  assert.equal(saved.written, false)
  assert.equal(saved.changes[0].action, 'trim')
  assert.equal(typeof saved.changes[0].why, 'string')
  const w = p.run('tighten', '--write')
  assert.equal(w.status, 0, w.stderr)
  const after = JSON.parse(readFileSync(join(p.root, 'cut.json'), 'utf8'))
  assert.ok(after.beats[0].dur < 6)
  assert.equal(JSON.parse(readFileSync(join(p.root, 'out', 'audio', 'tighten.json'), 'utf8')).written, true)
  assert.match(p.run('tighten').stdout, /nothing to tighten/)
})

test('yt audio tighten refuses before the voice is timed, and while OBS records', { skip }, () => {
  const p = project()
  const early = p.run('tighten')
  assert.notEqual(early.status, 0)
  assert.match(early.stderr, /no voice timed yet.*yt audio retime/)
  mkdirSync(join(p.root, 'out', 'state'), { recursive: true })
  writeFileSync(join(p.root, 'out', 'state', 'recording.json'), JSON.stringify({ recording: true }))
  const r = p.run('tighten')
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /recording/i)
})

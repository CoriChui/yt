import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { loadConfig } from '../../core/lib/project.mjs'
import { listConfig } from '../../core/lib/short.mjs'
import { lint } from '../lib/lint.mjs'
import { viewAspect } from '../lib/short-lint.mjs'
import { cutStampOf } from '../lib/stamp.mjs'
import { plainStyle } from '../../motion/test/helpers/styles.mjs'

const base = loadConfig(null).config
const lc = { ...base, paths: { ...base.paths, output: '/m' }, shorts: { ...base.shorts, style: plainStyle() } }
const longRaw = { name: 'Tiny cut', fps: 30, width: 320, height: 180, media: { A: '/m/a.mp4', B: '/m/b.mp4' }, beats: [
  { label: 'Hook', src: 'A', in: 10, dur: 6 },
  { label: 'Fail', src: 'A', in: 30, dur: 8, pad: 1 },
  { label: 'Win', src: 'A', in: 50, dur: 10, speed: 2 },
  { label: 'Card', placeholder: 3 },
  { label: 'Log', src: 'B', in: 30, dur: 8 },
] }

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'yt-frame-lint-'))
  writeFileSync(join(root, 'cut.json'), JSON.stringify(longRaw))
  mkdirSync(join(root, 'shorts', 'fast-fail'), { recursive: true })
  const file = join(root, 'shorts', 'fast-fail', 'cut.json')
  const sc = listConfig(lc, { root, file, exists: () => false })
  const stamp = cutStampOf({ raw: longRaw, file: join(root, 'cut.json'), root })
  return { root, file, sc, stamp }
}

const good = (stamp) => ({
  name: 'Fast fail', fps: 30, width: 1080, height: 1920, media: { A: '/m/a.mp4', B: '/m/b.mp4' },
  short: { from: '../../cut.json', fromStamp: stamp },
  beats: [
    { label: 'Hook', src: 'A', in: 11, dur: 4, hookEnd: true, voice: 'It failed in nine seconds flat.', from: { beat: 1, label: 'Hook' } },
    { label: 'Fail', src: 'A', in: 29, out: 37, from: { beat: 2, label: 'Fail' } },
    { label: 'Win', src: 'A', in: 52, dur: 6, from: { beat: 3, label: 'Win' } },
  ],
})
const withFrames = (raw) => {
  for (const b of raw.beats) if (b.src) Object.assign(b, { frame: { mode: 'follow' }, fx: { ...(b.fx ?? {}), target: 'TIMER' } })
  return raw
}
const run = (raw, s, motion = []) => lint(raw, { config: s.sc, root: s.root, file: s.file, motion })
const problemsOf = (raw, s, motion) => run(raw, s, motion).problems.join('\n')

test('a Short with a frame on every footage beat lints clean, with no reframe warning', () => {
  const s = setup()
  const r = run(withFrames(good(s.stamp)), s)
  assert.deepEqual(r.problems, [])
  assert.equal(r.warnings.filter(w => /no reframe yet/.test(w)).length, 0)
})

test('a footage beat with no frame in a portrait cut is an error', () => {
  const s = setup()
  const b = withFrames(good(s.stamp))
  delete b.beats[1].frame
  assert.match(problemsOf(b, s), /beat 2 "Fail" at .*: a footage beat in a portrait cut needs frame \(follow, crop, fit or stack\), or its 16:9 picture shows with bars/)
})

test('frame on a landscape cut is refused', () => {
  const s = setup()
  const raw = { ...longRaw, width: 3840, height: 2160, beats: longRaw.beats.map((b, i) => (i === 0 ? { ...b, frame: { mode: 'follow' } } : b)) }
  const p = lint(raw, { config: lc, root: s.root, file: join(s.root, 'cut.json') }).problems.join('\n')
  assert.match(p, /beat 1 "Hook" at .*: frame is for a portrait cut; this cut is 3840x2160/)
})

test('a crop that is not 9:16 names both aspects; one within 1% passes', () => {
  const s = setup()
  const b = withFrames(good(s.stamp))
  b.beats[0].frame = { mode: 'crop', crop: [0, 0, 1000, 1000] }
  assert.match(problemsOf(b, s), /beat 1 "Hook" at .*: crop 1000x1000 is 1:1, the view is 0\.5625:1 \(1080x1920\); fix the rect/)
  b.beats[0].frame = { mode: 'crop', crop: [108, 0, 102, 180] }
  assert.deepEqual(run(b, s).problems, [])
})

test('crop sizes must be even', () => {
  const s = setup()
  const b = withFrames(good(s.stamp))
  b.beats[0].frame = { mode: 'crop', crop: [0, 0, 1215, 2160] }
  assert.match(problemsOf(b, s), /beat 1 "Hook" at .*: crop width and height must be even \(1215x2160\)/)
})

test('follow needs a target; frame replaces zoom, stage and drift', () => {
  const s = setup()
  const b = withFrames(good(s.stamp))
  delete b.beats[1].fx
  assert.match(problemsOf(b, s), /beat 2 "Fail" at .*: follow needs a target: fx\.target or a verify text/)
  b.beats[1].verify = 'TIMER'
  assert.doesNotMatch(problemsOf(b, s), /follow needs a target/)
  const z = withFrames(good(s.stamp))
  z.beats[2].fx.zoom = true
  assert.match(problemsOf(z, s), /beat 3 "Win" at .*: frame replaces fx\.zoom, fx\.stage and fx\.drift in a portrait cut/)
})

test('a stack bottom needs its own from and stays inside the long beat', () => {
  const s = setup()
  const b = withFrames(good(s.stamp))
  b.beats[1].frame = { mode: 'stack', top: { crop: [0, 0, 180, 160] }, bottom: { src: 'B', in: 30, from: { beat: 5, label: 'Log' }, follow: { target: 'ok' } } }
  assert.deepEqual(run(b, s).problems, [])
  b.beats[1].frame.bottom.in = 25
  assert.match(problemsOf(b, s), /beat 2 "Fail" at .*: the stack bottom runs 25 to 33 s of \/m\/b\.mp4, past long beat 5's 30 to 38 s; say which moment it shows in reach: \{ "moment": "\.\.\." \}/)
  b.beats[1].reach = { moment: 'the crash' }
  assert.match(problemsOf(b, s), /the stack bottom runs 25 to 33 s/, 'the beat\'s reach does not cover its stack bottom')
  b.beats[1].frame.bottom.reach = { moment: 'the log before the crash' }
  assert.doesNotMatch(problemsOf(b, s), /the stack bottom runs/)
  b.beats[1].frame.bottom.in = 30
  delete b.beats[1].frame.bottom.from
  assert.match(problemsOf(b, s), /beat 2 "Fail" at .*: the stack bottom needs from: \{ "beat": <long beat number>, "label": "<its label>" \}/)
  b.beats[1].frame.bottom = { src: 'Z', in: 1, follow: { target: 'ok' } }
  assert.match(problemsOf(b, s), /beat 2 "Fail" at .*: the stack bottom's src "Z" is not in media/)
})

test('a stack panel crop is checked against the panel aspect', () => {
  const s = setup()
  const b = withFrames(good(s.stamp))
  b.beats[1].frame = { mode: 'stack', top: { crop: [0, 0, 100, 160] }, bottom: { src: 'B', in: 30, from: { beat: 5, label: 'Log' }, follow: { target: 'ok' } } }
  assert.match(problemsOf(b, s), /crop 100x160 is 0\.625:1, the view is 1\.1273:1 \(1080x958\)/)
  assert.equal(+viewAspect(b, s.sc, 'top').toFixed(4), 1.1273)
  assert.equal(viewAspect(b, s.sc), 0.5625)
})

test('emphasis must be a word of the voice line', () => {
  const s = setup()
  const b = withFrames(good(s.stamp))
  b.beats[0].emphasis = 'Nine'
  assert.deepEqual(run(b, s).problems, [])
  b.beats[0].emphasis = 'ten'
  assert.match(problemsOf(b, s), /beat 1 "Hook" at .*: emphasis "ten" is not a word of this beat's voice line/)
})

test('memes and Quote shots are refused in a Short; a portrait list outside shorts/ keeps the Card and Lines checks', () => {
  const s = setup()
  const b = withFrames(good(s.stamp))
  b.beats.push({ label: 'Card', placeholder: 2 })
  assert.match(problemsOf(b, s, [{ name: 'q', composition: 'Quote', beat: 4 }]), /beat 4 "Card" at .*: Quote is not in a Short's drafting menu; draw this beat with the Short scene/)
  const m = withFrames(good(s.stamp))
  m.beats.push({ label: 'Meme', meme: 'yes', placeholder: 1 })
  assert.match(problemsOf(m, s), /beat 4 "Meme" at .*: memes are not in a portrait cut/)
  // the same list outside shorts/ is a portrait cut, not a Short
  const p = { ...s, file: join(s.root, 'portrait.json'), sc: lc }
  const raw = withFrames(good(s.stamp))
  delete raw.short
  raw.beats.push({ label: 'Card', placeholder: 2 })
  assert.match(problemsOf(raw, p, [{ name: 'q', composition: 'Quote', beat: 4 }]), /beat 4 "Card" at .*: Quote has no portrait layout yet; use footage with a frame, a Card or Lines/)
  assert.match(problemsOf(raw, p, [{ name: 'c', composition: 'Card', beat: 4, props: { heading: 'x', lines: [{ text: 'one two three four' }] } }]), /beat 4 "Card" at .*: a portrait Card holds 0 to 3 words and no heading \(this one has 4 words\)/)
  assert.match(problemsOf(raw, p, [{ name: 'l', composition: 'Lines', beat: 4, props: { lines: [{ text: 'ok', value: '3' }] } }]), /beat 4 "Card" at .*: the 06 devices are not drawn in a portrait cut yet/)
  assert.doesNotMatch(problemsOf(raw, p, [{ name: 'c', beat: 4, props: { lines: [{ text: 'It boots' }] } }]), /beat 4/)
})

test('the stack panels must show the same moment, or say why', async () => {
  const { stackWarnings, stackTimes } = await import('../lib/short-lint.mjs')
  const raw = { media: { A: '/m/a.mp4', B: '/m/b.mp4' } }
  const beat = (o = {}) => ({ src: 'A', in: 10, frame: { mode: 'stack', top: { crop: [0, 0, 2, 2] }, bottom: { src: 'B', in: 5, follow: { target: 'x' } }, ...o } })
  const probeOf = (a, b) => (f) => (f.endsWith('a.mp4') ? a : b)
  const opts = (probe) => ({ config: base, probe, root: '/' })
  // A started at 12:00:00, B 5 s later: top at +10 s and bottom at +5 s are the same moment
  assert.deepEqual(stackWarnings(raw, beat(), 'beat 1', opts(probeOf('2026-11-10T12:00:00Z', '2026-11-10T12:00:05Z'))), { warnings: [], notes: [] })
  assert.deepEqual(stackWarnings(raw, beat(), 'beat 1', opts(probeOf('2026-11-10T12:00:00Z', '2026-11-10T12:00:06Z'))).warnings, [])
  const far = stackWarnings(raw, beat(), 'beat 1', opts(probeOf('2026-11-10T12:00:00Z', '2026-11-10T12:00:35Z'))).warnings.join('\n')
  assert.match(far, /^beat 1: the stack panels are 30 s apart in real time \(top 12:00:10, bottom 12:00:40\); both should show the same moment, or say why in frame\.apart$/)
  assert.match(stackWarnings(raw, beat(), 'beat 1', opts(probeOf('2026-11-10T12:00:00Z', null))).warnings.join('\n'), /cannot tell whether the stack panels show the same moment \(no recording time on b\.mp4\); check by eye, or say why in frame\.apart/)
  assert.match(stackWarnings(raw, beat(), 'beat 1', opts(probeOf('2026-11-10', '2026-11-10'))).warnings.join('\n'), /no recording time on a\.mp4 and b\.mp4/)
  assert.deepEqual(stackWarnings(raw, beat({ apart: 'the build log is later' }), 'beat 1', opts(probeOf(null, null))), { warnings: [], notes: ['beat 1: stack panels apart on purpose: the build log is later'] })
  assert.equal(stackTimes(raw, beat(), { probe: probeOf('2026-11-10T12:00:00Z', null), root: '/' }).bottom, null)
})

test('Card and Lines are not in a Short\'s drafting menu; one Short shot draws the whole Short', () => {
  const s = setup()
  const b = withFrames(good(s.stamp))
  b.beats.push({ label: 'Card', placeholder: 2 })
  const menu = /beat 4 "Card" at .*: Card and Lines are not in a Short's drafting menu; draw this beat with the Short scene \(skills\/shorts\/SKILL\.md\)/
  assert.match(problemsOf(b, s, [{ name: 'c', composition: 'Card', beat: 4, props: { lines: [{ text: 'It boots' }] } }]), menu)
  assert.match(problemsOf(b, s, [{ name: 'l', composition: 'Lines', beat: 4, props: { lines: [{ text: 'ok' }] } }]), /beat 4 "Card" at .*: Card and Lines are not in a Short's drafting menu/)
  assert.deepEqual(run(b, s, [{ name: 'short', composition: 'Short', props: { beats: { 4: { type: [{ text: 'IT BOOTS', at: 0 }] } } } }]).problems, [])
  assert.match(problemsOf(b, s, [{ name: 'a', composition: 'Short', props: { beats: {} } }, { name: 'b', composition: 'Short', props: { beats: {} } }]), /a Short's motion list holds one Short shot; this one has 2 \(a, b\)/)
})

test('the transition budget: follow moves plus depth moves plus 1 for a spine, however many steps it has', async () => {
  const { transitionCount } = await import('../lib/short-lint.mjs')
  const shot = { name: 'short', composition: 'Short', props: { beats: { 2: { depth: { cause: { x: 1, y: 2 } } }, 3: { depth: { cause: { x: 1, y: 2 } } } }, spine: { steps: [1, 2, 3] } } }
  const c = transitionCount({ follow: 1, shot }, { motion: { transitions: { budget: 3 } } })
  assert.deepEqual(c, { follow: 1, depth: 2, spine: 1, total: 4, budget: 3, over: 'shorts-follow-moves: 1 follow move, 2 depth moves and the spine count 4 transitions, over the budget of 3' })
  assert.equal(transitionCount({ follow: 0, shot: { props: { beats: {} } } }, { motion: { transitions: { budget: 3 } } }).over, null)
})

test('a Short keeps its own transition budget when the long video raises the shared one', async () => {
  const { transitionCount } = await import('../lib/short-lint.mjs')
  const shot = { props: { beats: {}, spine: { steps: [1, 2] } } }
  const raised = { motion: { transitions: { budget: 12 } } }
  assert.equal(transitionCount({ follow: 4, shot }, raised).over, null)
  const c = transitionCount({ follow: 4, shot }, { ...raised, shorts: { transitions: { budget: 3 } } })
  assert.equal(c.budget, 3)
  assert.match(c.over, /count 5 transitions, over the budget of 3/)
})

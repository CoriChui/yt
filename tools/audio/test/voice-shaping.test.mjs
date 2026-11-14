// yt audio level, shape and calibrate: the line positions, the level maths and a run on a generated reading, Praat shaping
// on a generated voice (skipped when parselmouth is missing: the doctor's shape voice line has the install command), and the
// word-onset measurement on a fixture with known onsets.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { SHAPE_FIX, checkShapeVoice } from '../../doctor/lib/checks.mjs'
import { writeWav } from '../../voice/lib/assemble.mjs'
import { fmtDb, gainCurve, levelPlan, median, quietestPoint, spreadDb } from '../lib/level.mjs'
import { baseStem, locate, locateWords, parsePositions, readingPositions, spanPositions } from '../lib/lines.mjs'
import { measureOffset, onsetNear, windowLevels } from '../lib/onset.mjs'
import { RATE, decodeMono, lufsOf } from '../lib/pcm.mjs'
import { checkShape, findShapePython, parsePace, shapePlan, shapePythons, shapedPositions, warp } from '../lib/shape.mjs'

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs')
const { config: defaults } = loadConfig(null)
const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { timeout: 10000 }).status === 0
// the Python with parselmouth: YT_SHAPE_PYTHON when set, else the doctor's own search
const PY = process.env.YT_SHAPE_PYTHON || findShapePython(defaults)
const noPraat = !PY && 'parselmouth is not installed; the doctor prints the install line'

// ---------- positions ----------

const report = () => ({
  lines: [
    { n: 1, slug: 'a', file: 't1.wav', from: 10.0, to: 12.0 },
    { n: 2, slug: 'b', file: 't2.wav', from: 30.0, to: 31.0 },
    { n: 3, slug: 'c', file: 't2.wav', from: 31.5, to: 33.0 },
    { n: 4, slug: 'd', missing: true },
  ],
  pieces: [
    { file: 't1.wav', offset: 9, from: 10.0, to: 12.0, lines: [1], at: 0, sec: 2 },
    { file: 't2.wav', offset: 29, from: 30.0, to: 33.0, lines: [2, 3], at: 2.6, sec: 3 },
  ],
})

test('a line in a run piece sits at the piece start plus its own offset into it', () => {
  const p = readingPositions(report())
  assert.deepEqual(p.lines.map((l) => [l.n, l.start, l.end]), [[1, 0, 2], [2, 2.6, 3.6], [3, 4.1, 5.6]])
  assert.deepEqual(p.pieces, [{ start: 0, end: 2, lines: [1] }, { start: 2.6, end: 5.6, lines: [2, 3] }])
})

test('the lines file is found by stripping the chain suffixes, the report last', () => {
  const have = new Set(['/a/voice.json', '/a/voice.shape.lines.json'])
  const ex = (f) => have.has(f)
  assert.equal(locate('/a/voice.clean.wav', [], ex), '/a/voice.json')
  assert.equal(locate('/a/voice.shape.level.wav', [], ex), '/a/voice.shape.lines.json')
  assert.equal(locate('/a/voice.shape.wav', [], ex), '/a/voice.shape.lines.json', 'a shaped file has its own lines file')
  assert.equal(locate('/x/voice.clean.loud.wav', ['/a'], ex), '/a/voice.json')
  assert.equal(locate('/a/other.wav', [], ex), null)
  assert.equal(baseStem('/a/voice.clean.shape.level.wav'), 'voice')
  assert.equal(locateWords('/a/v.clean.wav', [], (f) => f === '/a/v.words.json'), '/a/v.words.json')
})

test('a single take: each heard line is its own piece, cut back to the middle where two lines come close', () => {
  const p = spanPositions([{ beat: 1, from: 1, to: 3 }, { beat: 2, from: 3.2, to: 5 }, { beat: 3, from: null, to: null }, { beat: 4, from: 9, to: 10 }], { total: 10.1 })
  assert.deepEqual(p.lines.map((l) => l.n), [1, 2, 4])
  assert.deepEqual(p.pieces[0], { start: 0.88, end: 3.1, lines: [1] })
  assert.equal(p.pieces[1].start, 3.1)
  assert.equal(p.pieces[2].end, 10.1)
  assert.deepEqual(parsePositions({ lines: p.lines, pieces: p.pieces }).lines.length, 3)
})

// ---------- level maths ----------

test('lines move to the median, a line far off by at most maxDb, lines inside the tolerance stay', () => {
  const plan = levelPlan([{ n: 1, lufs: -24 }, { n: 2, lufs: -24.3 }, { n: 3, lufs: -26 }, { n: 4, lufs: -21 }, { n: 5, lufs: -35 }], { toleranceDb: 0.5, maxDb: 3 })
  assert.equal(plan.median, -24.3)
  const by = Object.fromEntries(plan.gains.map((g) => [g.n, g]))
  assert.equal(by[1], undefined, '0.3 dB off is inside the tolerance')
  assert.equal(by[2], undefined)
  assert.equal(by[3].db, 1.7)
  assert.equal(by[4].db, -3)
  assert.equal(by[4].wanted, -3.3)
  assert.equal(by[5].db, 3)
  assert.ok(by[5].wanted > 10)
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([1, 2, 3, 4]), 2.5)
  assert.equal(fmtDb(1.25), '+1.3')
})

test('the spread is the 5th to 95th percentile range', () => {
  assert.equal(spreadDb([-20, -20, -20]), 0)
  assert.equal(Math.round(spreadDb(Array.from({ length: 101 }, (_, i) => -30 + i / 10)) * 10) / 10, 9)
})

test('ramps sit in the silence around a line: a line has its one gain, the gap has the ramps', () => {
  const r = 100
  const lines = [{ start: 1, end: 2, db: 6 }, { start: 3, end: 4, db: 0 }, { start: 5, end: 6, db: -6 }]
  const g = gainCurve(800, r, lines, 0.5)
  const lin = (db) => 10 ** (db / 20)
  for (const l of lines) for (let i = Math.round(l.start * r); i < Math.round(l.end * r); i++) assert.ok(Math.abs(g[i] - lin(l.db)) < 1e-6, `inside a line at ${i / r}`)
  for (let i = 0; i < 50; i++) assert.equal(g[i], 1, 'before the first ramp')
  assert.ok(g[Math.round(0.75 * r)] > 1 && g[Math.round(0.75 * r)] < lin(6), 'the ramp up is in the silence before line 1')
  assert.equal(g[Math.round(2.6 * r)], 1, 'between two ramps the gap is unity')
  assert.ok(g[Math.round(2.25 * r)] < lin(6) && g[Math.round(2.25 * r)] > 1, 'the ramp down is in the silence after line 1')
  assert.equal(g[790], 1)
})

test('lines that touch change gain at the quietest point between them, never inside speech', () => {
  const r = 1000
  const x = new Float32Array(3000).fill(0.5)
  for (let i = 1400; i < 1440; i++) x[i] = 0.001 // a breath at 1.40 to 1.44 s
  const lines = [{ start: 0.5, end: 1.5, db: 3 }, { start: 1.5, end: 2.5, db: -3 }]
  assert.ok(Math.abs(quietestPoint(x, r, 1.3, 1.7) - 1.42) < 0.02)
  const g = gainCurve(3000, r, lines, 0.05, x)
  assert.ok(Math.abs(g[1300] - 10 ** (3 / 20)) < 1e-6, 'line 1 keeps its gain up to the breath')
  assert.ok(Math.abs(g[1600] - 10 ** (-3 / 20)) < 1e-6)
  const steps = []
  for (let i = 1; i < 3000; i++) if (g[i] !== g[i - 1]) steps.push(i)
  assert.ok(steps.some((i) => i > 1380 && i < 1470), 'the change is at the breath')
})

// ---------- generated voice ----------

/** A harmonic "voice": f0 follows hz(t). amp is the peak. 20 ms fades. Deterministic. */
function voiced(sec, hz, amp) {
  const n = Math.round(sec * RATE)
  const x = new Float32Array(n)
  let ph = 0
  for (let i = 0; i < n; i++) {
    ph += (2 * Math.PI * hz(i / RATE)) / RATE
    let s = 0
    for (let k = 1; k <= 8; k++) s += Math.sin(k * ph) / k
    const fade = Math.min(1, i / (0.02 * RATE), (n - i) / (0.02 * RATE))
    x[i] = (s / 2) * amp * fade
  }
  return x
}
const glide = (sec) => (t) => 150 * 2 ** ((3 * Math.sin((2 * Math.PI * t) / sec)) / 12) // +-3 semitones around 150 Hz

/** pieces: [{ at, lines: [{ n, from, to, amp }] }] in reading seconds; each line is a voiced stretch. Returns the samples and the report. */
function reading(total, pieces) {
  const x = new Float32Array(Math.round(total * RATE))
  const rep = { lines: [], pieces: [] }
  for (const p of pieces) {
    for (const l of p.lines) {
      const v = voiced(l.to - l.from, glide(l.to - l.from), l.amp)
      x.set(v, Math.round(l.from * RATE))
      rep.lines.push({ n: l.n, slug: `l${l.n}`, file: 't.wav', from: l.from, to: l.to })
    }
    rep.pieces.push({ file: 't.wav', offset: 0, from: p.at, to: p.end, lines: p.lines.map((l) => l.n), at: p.at, sec: p.end - p.at })
  }
  return { x, rep }
}

function project(x, rep, over = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-shaping-'))
  const root = join(dir, 'video')
  const audio = join(dir, 'out', 'audio')
  mkdirSync(root, { recursive: true })
  mkdirSync(audio, { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') }, audio: { shape: { python: PY ?? null } }, ...over }))
  writeWav(join(audio, 'reading.wav'), x)
  writeFileSync(join(audio, 'reading.json'), JSON.stringify(rep))
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  return { dir, root, audio, run, file: join(audio, 'reading.wav') }
}

test('level: lines come into tolerance, a far line gains at most maxDb, a run of lines is levelled line by line',
  { skip: !hasFfmpeg && 'ffmpeg is not installed' }, () => {
    const amp = [0.1, 0.1, 0.075, 0.13, 0.03]
    const pieces = amp.map((a, i) => ({ at: i * 3, end: i * 3 + 2.4, lines: [{ n: i + 1, from: i * 3 + 0.2, to: i * 3 + 2.0, amp: a }] }))
    // two lines read in one run of a take: one piece, 7 at the level of the median, 8 about 2.5 dB under it
    pieces.push({ at: 15, end: 20, lines: [{ n: 6, from: 15.2, to: 16.8, amp: 0.1 }, { n: 7, from: 18.0, to: 19.6, amp: 0.075 }] })
    const { x, rep } = reading(21, pieces)
    const v = project(x, rep)
    const r = v.run('level', v.file)
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /spread of the lines .*: [\d.]+ dB before, [\d.]+ dB after/)
    const out = decodeMono(join(v.audio, 'reading.level.wav'))
    const before = (n) => lufsOf(x.subarray(...span(rep, n)))
    const after = (n) => lufsOf(out.subarray(...span(rep, n)))
    const mid = median(Array.from({ length: 7 }, (_, i) => before(i + 1)))
    for (const n of [1, 2, 3, 4, 6, 7]) assert.ok(Math.abs(after(n) - mid) <= 0.5 + 0.1, `line ${n} is ${after(n)} against the median ${mid}`)
    assert.ok(Math.abs(after(5) - before(5) - 3) < 0.15, `line 5 (10 dB under) rose by ${after(5) - before(5)}, not past 3`)
    assert.ok(Math.abs(after(1) - before(1)) < 0.15, 'a line already at the median is not touched')
    assert.ok(after(7) - before(7) > 1.5 && Math.abs(after(6) - before(6)) < 0.5, 'the two lines of a run each got their own gain')
    assert.match(r.stdout, /line\s+5 .*retake it/)
    const sp = (p) => spreadDb(Array.from({ length: 7 }, (_, i) => lufsOf(p.subarray(...span(rep, i + 1)))))
    assert.ok(sp(out) < sp(x), 'the spread went down')
    assert.ok(readFileSync(join(v.audio, 'reading.level.wav')).length > 1000)
    assert.ok(!existsSync(join(v.root, 'reading.level.wav')))
  })

const span = (rep, n) => {
  const l = rep.lines.find((q) => q.n === n)
  return [Math.round(l.from * RATE), Math.round(l.to * RATE)]
}

// ---------- shape ----------

test('shape refuses values outside the config limits and quotes the config\'s why', () => {
  const cfg = defaults.audio.shape
  assert.deepEqual([cfg.tempo, cfg.lift, cfg.tempoMin, cfg.tempoMax, cfg.liftMax], [1, 1, 0.85, 1.15, 1.5])
  assert.doesNotThrow(() => checkShape({ tempo: 1.15, lift: 1.5, pace: {} }, cfg))
  assert.throws(() => checkShape({ tempo: 1.3, lift: 1, pace: {} }, cfg), (e) => e.message.includes('0.85 to 1.15') && e.message.includes('Rubber Band'))
  assert.throws(() => checkShape({ tempo: 0.8, lift: 1, pace: {} }, cfg), /0\.85 to 1\.15/)
  assert.throws(() => checkShape({ tempo: 1, lift: 1.8, pace: {} }, cfg), (e) => e.message.includes('1.8 measured hoarse'))
  assert.throws(() => checkShape({ tempo: 1, lift: 0.9, pace: {} }, cfg), /1 to 1\.5/)
  assert.throws(() => checkShape({ tempo: 1.1, lift: 1, pace: { 3: 1.1 } }, cfg), /line 3 would run at 1\.21/)
  assert.throws(() => checkShape({ tempo: Number('x'), lift: 1, pace: {} }, cfg), /tempo must be a number/)
  assert.deepEqual(parsePace({ _note: 'x', 2: 0.9 }), { 2: 0.9 })
  assert.throws(() => parsePace([1]), /pace file/)
})

test('the CLI refuses a tempo past the limit before it needs Praat', () => {
  const { x, rep } = reading(3, [{ at: 0, end: 3, lines: [{ n: 1, from: 0.2, to: 2.5, amp: 0.1 }] }])
  const v = project(x, rep)
  const r = v.run('shape', v.file, '--tempo', '1.4')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /tempo 1\.4 is outside 0\.85 to 1\.15: Praat's pitch-synchronous/)
  assert.ok(!existsSync(join(v.audio, 'reading.shape.wav')))
  const l = v.run('shape', v.file, '--lift', '1.8')
  assert.match(l.stderr, /lift 1\.8 is outside 1 to 1\.5/)
})

test('the plan: speed per line, a point list per piece, untouched pieces left out, the limit short of the next piece', () => {
  const pos = readingPositions(report())
  const plan = shapePlan(pos, { tempo: 1.1, lift: 1, pace: { 3: 1.05 } }, 20)
  assert.equal(plan.pieces.length, 2)
  assert.equal(plan.pieces[0].limit, 2.55)
  assert.equal(plan.pieces[1].limit, 20)
  const run = plan.pieces[1]
  assert.deepEqual(run.lines.map((l) => [l.n, l.speed]), [[2, 1.1], [3, 1.155]])
  assert.ok(run.points.every(([, d], i, a) => i === 0 || a[i][0] > a[i - 1][0]), 'times increase')
  assert.equal(shapePlan(pos, { tempo: 1, lift: 1, pace: {} }, 20).pieces.length, 0, 'tempo 1 and lift 1 touch nothing')
  assert.equal(shapePlan(pos, { tempo: 1, lift: 1, pace: { 3: 0.9 } }, 20).pieces.length, 1, 'only the piece with a paced line')
  assert.equal(shapePlan(pos, { tempo: 1, lift: 1.2, pace: {} }, 20).pieces.length, 2)
})

test('after a speed change the lines move by the duration tier, and stay inside the piece\'s limit', () => {
  const pos = { lines: [{ n: 1, start: 0.2, end: 2.2 }, { n: 2, start: 5.2, end: 7.2 }], pieces: [{ start: 0, end: 2.4, lines: [1] }, { start: 5, end: 7.4, lines: [2] }] }
  const plan = shapePlan(pos, { tempo: 1, lift: 1, pace: { 1: 1.1 } }, 10)
  assert.ok(Math.abs(warp(plan.pieces[0].points, 2.4) - 2.4 / 1.1) < 1e-9)
  const moved = shapedPositions(pos, plan, [0])
  assert.ok(Math.abs(moved.lines[0].end - 2.2 / 1.1) < 0.01)
  assert.equal(moved.lines[1].start, 5.2, 'the other piece does not move')
  assert.ok(Math.abs(moved.pieces[0].end - 2.4 / 1.1) < 0.01)
  const slow = shapePlan(pos, { tempo: 1, lift: 1, pace: { 1: 0.85 } }, 10)
  assert.ok(shapedPositions(pos, slow, [0]).pieces[0].end <= slow.pieces[0].limit)
  assert.deepEqual(shapedPositions(pos, plan, []).lines, pos.lines, 'a piece Praat could not track is unchanged')
})

test('the Python to use: the config path first, then the guide voice\'s, then python3; the doctor names the install line', () => {
  const c = { audio: { shape: { python: '/p/py' } }, voice: { booth: { guidePython: '/g/py' } } }
  assert.deepEqual(shapePythons(c), ['/p/py', '/g/py', 'python3'])
  assert.deepEqual(shapePythons({ audio: { shape: { python: null } }, voice: { booth: { guidePython: '/g/py' } } }), ['/g/py', 'python3'])
  assert.equal(findShapePython(c, (p) => p === '/g/py'), '/g/py')
  assert.equal(findShapePython(c, () => false), null)
  assert.equal(checkShapeVoice(['/p/py'], { canImport: () => true }).level, 'ok')
  const w = checkShapeVoice(['/p/py', 'python3'], { canImport: () => false })
  assert.equal(w.level, 'warn')
  assert.ok(w.fix.includes('praat-parselmouth') && w.fix === SHAPE_FIX)
})

const measure = (file, from, to) => {
  const r = spawnSync(PY, ['-I', '-c', 'import parselmouth,sys,json,numpy as np\ns=parselmouth.Sound(sys.argv[1]).extract_part(float(sys.argv[2]),float(sys.argv[3]))\np=s.to_pitch(time_step=0.01,pitch_floor=75,pitch_ceiling=400).selected_array["frequency"]\np=p[p>0]\nst=12*np.log2(p/100)\nprint(json.dumps({"med":float(np.median(st)),"range":float(np.percentile(st,95)-np.percentile(st,5)),"n":len(p)}))', file, String(from), String(to)], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout)
}
const voicedSpan = (x, from, to) => {
  let a = null
  let b = null
  for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) if (Math.abs(x[i]) > 0.01) { a ??= i; b = i }
  return [a / RATE, b / RATE]
}

test('shape: tempo shortens a line by the factor with the pitch kept, and nothing outside its piece changes',
  { skip: noPraat || (!hasFfmpeg && 'ffmpeg is not installed') }, () => {
    const { x, rep } = reading(10, [
      { at: 1, end: 3.6, lines: [{ n: 1, from: 1.2, to: 3.4, amp: 0.1 }] },
      { at: 5, end: 7.6, lines: [{ n: 2, from: 5.2, to: 7.4, amp: 0.1 }] },
    ])
    const v = project(x, rep)
    writeFileSync(join(v.dir, 'pace.json'), JSON.stringify({ 1: 1.1 }))
    const r = v.run('shape', v.file, '--pace', join(v.dir, 'pace.json'))
    assert.equal(r.status, 0, r.stderr)
    const out = decodeMono(join(v.audio, 'reading.shape.wav'))
    assert.equal(out.length, x.length)
    const [a0, a1] = voicedSpan(out, 1, 4.9)
    assert.ok(Math.abs((a1 - a0) - 2.2 / 1.1) < 0.08, `line 1 is ${(a1 - a0).toFixed(3)} s, wanted ${(2.2 / 1.1).toFixed(3)}`)
    const was = measure(v.file, 1.2, 3.4)
    const now = measure(join(v.audio, 'reading.shape.wav'), a0 + 0.1, a1 - 0.1)
    assert.ok(Math.abs(was.med - now.med) < 0.4, `pitch kept: ${was.med.toFixed(2)} against ${now.med.toFixed(2)} semitones`)
    // outside piece 1's region [1, 4.95) not one sample differs: piece 2 and the silence around it
    let worst = 0
    for (let i = 0; i < x.length; i++) if (i < 1 * RATE || i >= 4.95 * RATE) worst = Math.max(worst, Math.abs(out[i] - x[i]))
    assert.ok(worst < 5e-7, `a sample outside the piece changed by ${worst}`)
    const lines = JSON.parse(readFileSync(join(v.audio, 'reading.shape.lines.json'), 'utf8'))
    assert.ok(Math.abs(lines.lines[0].end - (1 + 2.4 / 1.1)) < 0.05 && lines.lines[1].start === 5.2)
    // the next step reads those places, and a second shaping of the shaped file is refused to change nothing outside either
    assert.equal(locate(join(v.audio, 'reading.shape.wav')), join(v.audio, 'reading.shape.lines.json'))
  })

test('shape: lift widens a line\'s own pitch movement around its own average, by about the factor',
  { skip: noPraat || (!hasFfmpeg && 'ffmpeg is not installed') }, () => {
    const { x, rep } = reading(5, [{ at: 0.5, end: 3.5, lines: [{ n: 1, from: 0.7, to: 3.3, amp: 0.1 }] }])
    const v = project(x, rep)
    const r = v.run('shape', v.file, '--lift', '1.5')
    assert.equal(r.status, 0, r.stderr)
    const was = measure(v.file, 0.8, 3.2)
    const now = measure(join(v.audio, 'reading.shape.wav'), 0.8, 3.2)
    assert.ok(now.range > was.range * 1.3, `the range went from ${was.range.toFixed(1)} to ${now.range.toFixed(1)} semitones`)
    assert.ok(Math.abs(now.med - was.med) < 0.8, 'the line keeps its own average')
    const none = v.run('shape', v.file)
    assert.equal(none.status, 1)
    assert.match(none.stderr, /nothing to shape/)
  })

// ---------- calibration ----------

test('the onset of a word is where the voice comes back after a quiet stretch; the median difference is the offset', () => {
  // a line of 8 words, each a 0.45 s burst at a known onset with 0.2 s of room noise between, whisper 60 ms late; one word after
  // a long pause is not used, and neither is the first word of the line
  let seed = 7
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed / 0x7fffffff - 0.5) * 0.002 }
  const total = 9
  const x = new Float32Array(total * RATE)
  for (let i = 0; i < x.length; i++) x[i] = noise()
  const onsets = [0.5, 1.15, 1.8, 2.45, 3.1, 3.75, 4.4, 6.0]
  const words = []
  for (const [k, t] of onsets.entries()) {
    x.set(voiced(0.45, () => 140 + 10 * k, 0.1), Math.round(t * RATE))
    words.push({ word: `w${k}`, start: t + 0.06, end: t + 0.45 })
  }
  const m = measureOffset(x, RATE, words, [{ n: 1, start: 0.4, end: 7 }])
  assert.equal(m.n, 6, 'words 2 to 7: the first word and the one after the long pause are left out')
  assert.ok(Math.abs(m.median - 0.06) <= 0.011, `median ${m.median}`)
  assert.ok(m.spread <= 0.02)
  const db = windowLevels(x, RATE)
  assert.ok(Math.abs(onsetNear(db, 2.45 + 0.06) - 2.45) <= 0.011)
  assert.equal(onsetNear(db, 8.5), null, 'silence has no onset')
})

test('the calibrated offset is in the config, with the old and new values and the material in its why', () => {
  const w = defaults.audio.wordTiming
  assert.equal(w.calibrated, true)
  assert.equal(w.offsetSec, 0.13)
  assert.match(w.why.offsetSec, /0\.14.*0\.13/)
  assert.match(w.why.offsetSec, /2026-11-14/)
  assert.match(w.why.offsetSec, /53 lines/)
})

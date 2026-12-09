// yt capture replay, calibrate and plan: the pure parts (game config, minimap, clock OCR, speed math, camera plans),
// and one real headless run that is skipped unless a game profile and a replay are named.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { decodePng } from '../lib/png.mjs'
import { loadTemplates, readClock } from '../lib/clock-ocr.mjs'
import { acceptRead, calibratedTs, clockTracker, gamePerFrame, gameProblems, loadGame, minimapPoint, slowTs, speedOff } from '../lib/game.mjs'
import { parseOverride, planBoth, planSide, pyRound, trackProblems } from '../lib/plan.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const FIX = path.join(here, 'fixtures')
const CAPTURE = path.join(here, '..', 'capture.mjs')
const CD = path.join(here, '..', '..', '..', 'config', 'capture', 'chrono-divide', 'game.json')
const track = () => JSON.parse(fs.readFileSync(path.join(FIX, 'track-r1-part.json'), 'utf8'))

test('the Chrono Divide config loads clean, and a broken config names every problem', () => {
  const g = loadGame(CD)
  assert.deepEqual(g.problems, [])
  assert.equal(g.cfg.url, 'https://game.chronodivide.com/')
  assert.ok(fs.existsSync(g.templates))
  const bad = gameProblems({ url: 'ftp://x', viewport: { width: 0 }, load: { steps: [{ nope: 1 }] }, clock: { crop: { x: 1 } }, minimap: { sx: 'a' } })
  for (const want of [/url/, /viewport/, /load step 1/, /clock.crop/, /clock.templates/, /minimap.sx/]) assert.ok(bad.some((p) => want.test(p)), `${want} in ${bad.join(' | ')}`)
  assert.equal(gameProblems(null).length, 1)
})

test('a map tile becomes the minimap point the camera is aimed by', () => {
  const mm = { sx: 0.7105, sy: 0.6957, ax: 1194.5, ay: -15.8, ox: 0, oy: 1 }
  const [x, y] = minimapPoint(mm, 77, 134)
  assert.ok(Math.abs(x - (1194.5 + 0.7105 * -57)) < 1e-9)
  assert.ok(Math.abs(y - (-15.8 + 0.6957 * 211 + 1)) < 1e-9)
  assert.deepEqual(minimapPoint(mm, 0, 0), [1194.5, -14.8])
})

test('the game clock is read from its own crop at 1.5x and 3x, the total too, and a crop with no clock reads null', () => {
  const T = loadTemplates(loadGame(CD).templates)
  const { clock } = loadGame(CD).cfg
  for (const f of fs.readdirSync(path.join(FIX, 'clock')).filter((n) => n.endsWith('.png'))) {
    // <scale>-<elapsed s>-t<total s>.png; 0:11:25 and 0:05:51 are two the first reader got wrong (the slash read as a 7)
    const [, want, total] = f.match(/-(\d+)-t(\d+)\.png$/).map(Number)
    const img = decodePng(fs.readFileSync(path.join(FIX, 'clock', f)))
    assert.equal(readClock(img, T, clock)?.seconds, want, f)
    assert.equal(readClock(img, T, clock, 'total')?.seconds, total, `${f} total`)
  }
  const blank = { width: 510, height: 66, channels: 3, data: new Uint8Array(510 * 66 * 3).fill(40) }
  assert.equal(readClock(blank, T, clock), null)
})

test('png: a small RGB and an RGBA file decode to the right pixels', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-png-'))
  if (spawnSync('ffmpeg', ['-version']).status !== 0) return
  for (const [fmt, ch] of [['rgb24', 3], ['rgba', 4]]) {
    const f = path.join(dir, `${fmt}.png`)
    const px = Buffer.alloc(7 * 3 * ch)
    for (let i = 0; i < 21; i++) px.set([0x20, 0x40, 0x80, 0xff].slice(0, ch), i * ch)
    spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', fmt, '-s', '7x3', '-i', '-', '-frames:v', '1', f], { input: px })
    const img = decodePng(fs.readFileSync(f))
    assert.deepEqual([img.width, img.height, img.channels], [7, 3, ch])
    assert.deepEqual([...img.data.slice(ch * 20, ch * 20 + 3)], [0x20, 0x40, 0x80])
  }
})

test('clock reads never go backwards and never jump ahead', () => {
  assert.equal(acceptRead(100, 101, 5), true)
  assert.equal(acceptRead(100, 100, 5), true)
  assert.equal(acceptRead(100, 99, 5), false)
  assert.equal(acceptRead(100, 106, 5), false)
  assert.equal(acceptRead(100, null, 5), false)
})

test('a clock that jumped while the Mac was busy is caught up with after three reads that agree, never on one stray read', () => {
  const c = clockTracker(20, 5)
  assert.deepEqual([c.take(21), c.take(22), c.now()], [true, true, 22])
  // one frame took long: the game is 40 s on, every read after it is out of range
  assert.deepEqual([c.take(62), c.take(63), c.now()], [false, false, 22])
  assert.equal(c.take(63), true)
  assert.equal(c.now(), 63)
  // a single misread far ahead, then normal reads: never taken
  assert.deepEqual([c.take(99), c.take(64), c.take(64), c.now()], [false, true, true, 64])
  // reads that don't agree with each other are not a jump
  assert.deepEqual([c.take(80), c.take(95), c.take(70), c.now()], [false, false, false, 64])
  assert.equal(c.bad, 6)
})

test('speed math: game s per frame from clock reads, the page clock scale that hits the asked speed, slow motion', () => {
  // 0.133 game s a frame, read every 5 frames and rounded down to whole seconds as the clock shows them
  const reads = Array.from({ length: 61 }, (_, i) => ({ frame: i * 5, s: Math.floor(20 + 0.133 * i * 5) }))
  assert.ok(Math.abs(gamePerFrame(reads) - 0.133) < 0.002)
  assert.equal(gamePerFrame([{ frame: 0, s: 3 }]), null)
  // the 4K run: 0.213 gave 0.133 a frame = 3.3 game s per video s at 25 fps; asking 2.5 scales it down in proportion
  assert.ok(Math.abs(calibratedTs({ ts: 0.213, gamePerFrame: 0.133, speed: 3.325, fps: 25 }) - 0.213) < 1e-9)
  assert.ok(Math.abs(calibratedTs({ ts: 0.213, gamePerFrame: 0.133, speed: 2.5, fps: 25 }) - 0.213 * 2.5 / 3.325) < 1e-9)
  assert.ok(Math.abs(slowTs(0.213, 3.3, 1.1) - 0.071) < 1e-9)
  assert.equal(speedOff(3.3, 3.35, 0.05), null)
  assert.match(speedOff(3.3, 3.8, 0.05), /15% fast/)
  assert.match(speedOff(3.3, 2.9, 0.05), /12% slow/)
})

test('a camera plan for one side matches the hand-built scripts on a piece of the round 1 track', () => {
  assert.deepEqual(trackProblems(track()), [])
  assert.match(trackProblems({ seconds: [] }).join(' '), /starts/)
  assert.deepEqual(planSide(track(), 'Red', { hold: 12 }), [
    { t: 170, rx: 77, ry: 134, why: 'base' }, { t: 208, rx: 85, ry: 114, why: 'march' }, { t: 223, rx: 86, ry: 107, why: 'fight' },
    { t: 239, rx: 86, ry: 80, why: 'march' }, { t: 249, rx: 86, ry: 62, why: 'fight' }, { t: 272, rx: 87, ry: 44, why: 'fight' },
    { t: 284, rx: 86, ry: 91, why: 'march' }, { t: 329, rx: 81, ry: 85, why: 'fight' }])
  // a shorter hold and a sell-off hold at the end: everything from 330 on is the override
  const blue = planSide(track(), 'Blue', { hold: 8, overrides: [parseOverride('330:88,31:selloff')] })
  assert.deepEqual(blue.map((a) => [a.t, a.why]), [[170, 'base'], [223, 'fight'], [231, 'base'], [239, 'march'], [249, 'fight'], [281, 'fight'], [289, 'march'], [308, 'march'], [329, 'fight'], [330, 'selloff']])
  assert.deepEqual(blue.at(-1), { t: 330, rx: 88, ry: 31, why: 'selloff' })
  assert.throws(() => planSide(track(), 'Green'), /no side "Green"/)
})

test('a plan for both sides follows the fight, then the front, then the march', () => {
  assert.deepEqual(planBoth(track(), { hold: 12 }).map((a) => [a.t, a.rx, a.ry, a.why]), [
    [170, 88, 31, 'base-Blue'], [182, 86, 56, 'march-Blue'], [194, 86, 68, 'march-Blue'], [206, 86, 81, 'march-Blue'], [218, 86, 98, 'front'],
    [223, 86, 107, 'fight'], [239, 88, 68, 'front'], [249, 86, 62, 'fight'], [281, 87, 44, 'fight'], [293, 84, 80, 'front'], [329, 81, 85, 'fight']])
})

test('overrides and rounding', () => {
  assert.deepEqual(parseOverride('816:76,133'), { t: 816, rx: 76, ry: 133, why: 'override' })
  assert.deepEqual(parseOverride('{"t":5,"rx":1,"ry":2,"why":"x"}'), { t: 5, rx: 1, ry: 2, why: 'x' })
  assert.throws(() => parseOverride('nope'), /override/)
  // Python's round, which the first plans were made with: halves go to the even number
  assert.deepEqual([pyRound(0.5), pyRound(1.5), pyRound(2.5), pyRound(-0.5), pyRound(2.6)], [0, 2, 2, 0, 3])
})

test('yt capture plan writes the plan file and says what is in it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-plan-'))
  const out = path.join(dir, 'aims-red.json')
  const r = spawnSync(process.execPath, [CAPTURE, 'plan', path.join(FIX, 'track-r1-part.json'), '--side', 'Red', '--out', out], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).length, 8)
  assert.match(r.stdout, /8 aims/)
  const bad = spawnSync(process.execPath, [CAPTURE, 'plan', path.join(FIX, 'track-r1-part.json')], { encoding: 'utf8' })
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /usage/)
})

test('yt capture replay refuses to start without a calibration, a profile or a replay', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-rep-'))
  const run = (...a) => spawnSync(process.execPath, [CAPTURE, ...a], { encoding: 'utf8', cwd: dir })
  assert.match(run('replay', CD).stderr, /usage/)
  fs.writeFileSync(path.join(dir, 'm.rpl'), 'x')
  fs.writeFileSync(path.join(dir, 'aims.json'), '[]')
  fs.mkdirSync(path.join(dir, 'prof'))
  const r = run('replay', CD, '--replay', 'm.rpl', '--plan', 'aims.json', '--out', 'o', '--profile', 'prof', '--end', '100')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /calibrat/)
  assert.match(run('replay', CD, '--replay', 'nope.rpl', '--plan', 'aims.json', '--out', 'o', '--profile', 'prof').stderr, /no replay/)
})

const SMOKE = process.env.YT_CAPTURE_SMOKE_PROFILE && process.env.YT_CAPTURE_SMOKE_REPLAY
test('one real calibration and a short capture of Chrono Divide', { skip: !SMOKE && 'set YT_CAPTURE_SMOKE_PROFILE and YT_CAPTURE_SMOKE_REPLAY to run it (needs the game files in that profile)', timeout: 900000 }, () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-cap-'))
  const prof = process.env.YT_CAPTURE_SMOKE_PROFILE
  const rpl = process.env.YT_CAPTURE_SMOKE_REPLAY
  const run = (...a) => spawnSync(process.execPath, [CAPTURE, ...a], { encoding: 'utf8', timeout: 800000 })
  const cal = run('calibrate', CD, '--replay', rpl, '--out', out, '--profile', prof, '--dpr', '1.5', '--frames', '150')
  assert.equal(cal.status, 0, cal.stdout + cal.stderr)
  const c = JSON.parse(fs.readFileSync(path.join(out, 'calibration.json'), 'utf8'))
  assert.ok(c.ts > 0 && c.passes.length >= 1)
  fs.writeFileSync(path.join(out, 'aims.json'), JSON.stringify([{ t: 0, rx: 77, ry: 134, why: 'base' }, { t: 30, rx: 88, ry: 31, why: 'base' }]))
  const rep = run('replay', CD, '--replay', rpl, '--plan', path.join(out, 'aims.json'), '--out', out, '--profile', prof, '--dpr', '1.5', '--end', '45')
  assert.equal(rep.status, 0, rep.stdout + rep.stderr)
  const log = JSON.parse(fs.readFileSync(path.join(out, 'aims-log.json'), 'utf8'))
  assert.ok(log.frames >= log.endFrame + 100 && log.endFrame > 0)
  assert.ok(log.aims.length >= 1)
  assert.ok(fs.statSync(path.join(out, 'follow.mp4')).size > 10000)
})

// yt audio mixcheck: the whole export measured against the loudness target. Fixtures come from ffmpeg's
// lavfi sources, never real footage. The CLI tests run the real ffmpeg.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { judgeMix, loudestWindow, parseSamplePeak, parseSilences } from '../lib/mixcheck.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const cli = join(here, '..', 'audio.mjs')
const { config: defaults } = loadConfig(null)
const a = defaults.audio
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skip = !hasFfmpeg && 'ffmpeg not installed'

test('the defaults hold the mix check limits', () => {
  assert.equal(a.mixcheck.maxJumpLu, 6)
  assert.equal(a.mixcheck.silenceSec, 3)
})

test('parsers read the ffmpeg logs', () => {
  const log = [
    '[Parsed_ebur128_0 @ 0x1] t: 2.9  TARGET:-23 LUFS    M: -10.0 S: -10.0     I: -10.0 LUFS       LRA:   0.0 LU',
    '[Parsed_ebur128_0 @ 0x1] t: 4.0  TARGET:-23 LUFS    M: -20.0 S: -18.0     I: -15.0 LUFS       LRA:   0.0 LU',
    '[Parsed_ebur128_0 @ 0x1] t: 6.0  TARGET:-23 LUFS    M: -20.0 S: -16.0     I: -15.0 LUFS       LRA:   0.0 LU',
    '[silencedetect @ 0x2] silence_start: 8',
    '[silencedetect @ 0x2] silence_end: 13.5 | silence_duration: 5.5',
    '[silencedetect @ 0x2] silence_start: 20',
    '[Parsed_astats_2 @ 0x3] Overall',
    '[Parsed_astats_2 @ 0x3] Peak level dB: -0.000000',
  ].join('\n')
  // the meter has not seen 3 s before t = 3, so its first frames do not count
  assert.deepEqual(loudestWindow(log), { start: 3, end: 6, s: -16 })
  assert.deepEqual(parseSilences(log, 24), [{ start: 8, end: 13.5, duration: 5.5 }, { start: 20, end: 24, duration: 4 }])
  assert.equal(parseSamplePeak(log), 0)
})

test('judgeMix: a good mix is all ok; each limit has its own level', () => {
  const mc = a.mixcheck
  const good = { i: -14.2, tp: -1.5, lra: 6, window: { start: 10, end: 13, s: -12 }, silences: [], samplePeak: -2 }
  assert.deepEqual(judgeMix(good, a, mc).map((c) => c.level), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok'])
  const lvl = (m, name) => judgeMix({ ...good, ...m }, a, mc).find((c) => c.name === name).level
  assert.equal(lvl({ i: -8 }, 'integrated'), 'fail')
  assert.equal(lvl({ i: -15.5 }, 'integrated'), 'fail')
  assert.equal(lvl({ tp: -0.4 }, 'truePeak'), 'fail')
  assert.equal(lvl({ lra: 14 }, 'range'), 'warn')
  assert.equal(lvl({ window: { start: 10, end: 13, s: -7.5 } }, 'loudest3s'), 'warn')
  assert.equal(lvl({ silences: [{ start: 2, end: 8, duration: 6 }] }, 'silence'), 'warn')
  assert.equal(lvl({ samplePeak: 0 }, 'clipping'), 'fail')
})

// A video folder with a stub-free PATH, so the real ffmpeg runs.
function folder({ recording = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-mix-'))
  const root = join(dir, 'video')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') } }))
  if (recording) {
    mkdirSync(join(dir, 'out', 'state'), { recursive: true })
    writeFileSync(join(dir, 'out', 'state', 'recording.json'), JSON.stringify({ recording: true }))
  }
  const make = (name, source, filter) => {
    const f = join(dir, name)
    const args = ['-nostdin', '-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', source, ...(filter ? ['-af', filter] : []), '-ar', '48000', '-c:a', 'pcm_s16le', f]
    const r = spawnSync('ffmpeg', args, { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return f
  }
  const run = (...args) => spawnSync(process.execPath, [cli, 'mixcheck', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  return { dir, make, run }
}

// lavfi's sine has amplitude 1/8, so levels are set with volume.
const sine = (sec) => `sine=f=440:r=48000:d=${sec}`

test('a sine at -14 LUFS passes', { skip }, () => {
  const v = folder()
  // lavfi's sine has amplitude 0.125; times 2.4 it reads -14.2 LUFS with a peak at -10.5 dBFS
  const f = v.make('ok.wav', sine(10), 'volume=2.4')
  const r = v.run(f)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^ok {4}integrated/m)
  assert.doesNotMatch(r.stdout, /\bfail\b/)
})

test('a -8 LUFS file fails on loudness', { skip }, () => {
  const v = folder()
  const f = v.make('loud.wav', sine(10), 'volume=4.8')
  const r = v.run(f)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^fail {2}integrated/m)
})

test('a hot peak fails on true peak', { skip }, () => {
  const v = folder()
  const f = v.make('hot.wav', sine(10), 'volume=7.4')
  const r = v.run(f)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^fail {2}true peak/m)
  assert.doesNotMatch(r.stdout, /^fail {2}clipping/m)
})

test('samples at 0 dBFS fail as clipping', { skip }, () => {
  const v = folder()
  const f = v.make('clip.wav', sine(10), 'volume=12')
  const r = v.run(f)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /^fail {2}clipping/m)
})

test('a quiet file with a loud 3 s burst warns with the time of the burst', { skip }, () => {
  const v = folder()
  // 30 s at -14 LUFS, about 8.5 LU louder from 15 to 18 s (the integrated gate must keep the quiet part)
  const f = v.make('burst.wav', sine(30), "volume='if(between(t,15,18),6.4,2.4)':eval=frame")
  const r = v.run(f)
  const line = r.stdout.split('\n').find((l) => /^\w+ +loudest 3 s/.test(l))
  assert.match(line, /^warn {2}/)
  assert.match(line, /a jump the viewer will notice at 0:1[45]\.\d/)
  assert.match(line, /0:1[45]\.\d-0:1[78]\.\d/)
})

test('a 5 s silence warns, with its timeline time', { skip }, () => {
  const v = folder()
  const f = v.make('gap.wav', 'sine=f=440:r=48000:d=4,volume=0.8', "volume='if(between(t,1,6),0,1)':eval=frame,apad=whole_dur=9")
  const r = v.run(f)
  const line = r.stdout.split('\n').find((l) => /^\w+ +silence/.test(l))
  assert.match(line, /^warn {2}/)
  assert.match(line, /1 over 3 s: 0:01\.0-0:0[6-9]\.\d/)
})

test('--json prints the same data as JSON', { skip }, () => {
  const v = folder()
  const f = v.make('j.wav', sine(10), 'volume=4.8')
  const r = v.run(f, '--json')
  assert.equal(r.status, 1)
  const j = JSON.parse(r.stdout)
  assert.equal(j.pass, false)
  assert.deepEqual(j.checks.map((c) => c.name), ['integrated', 'truePeak', 'range', 'loudest3s', 'silence', 'clipping'])
  const integrated = j.checks[0]
  assert.equal(integrated.level, 'fail')
  assert.equal(typeof integrated.value, 'number')
  assert.equal(integrated.target, -14)
  assert.equal(typeof j.checks[3].start, 'number')
  assert.ok(Array.isArray(j.checks[4].silences))
})

test('it refuses while OBS records', { skip }, () => {
  const v = folder({ recording: true })
  const f = v.make('r.wav', sine(3))
  const r = v.run(f)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /OBS is recording/)
  assert.equal(r.stdout, '')
})

test('a missing file and a missing argument are plain errors', () => {
  const v = folder()
  assert.match(v.run().stderr, /usage: yt audio mixcheck/)
  assert.match(v.run('/nope/x.wav').stderr, /no such file/)
})

test('the tolerance edges: -13.0 and -15.0 pass, -12.9 and -15.1 fail', () => {
  const mc = a.mixcheck
  const base = { tp: -3, lra: 5, window: { start: 4, end: 7, s: -13 }, silences: [], samplePeak: -4 }
  const level = (i) => judgeMix({ ...base, i }, a, mc).find((c) => c.name === 'integrated').level
  assert.equal(level(-13.0), 'ok')
  assert.equal(level(-15.0), 'ok')
  assert.equal(level(-12.9), 'fail')
  assert.equal(level(-15.1), 'fail')
})

test('a video.json can override audio.mixcheck, and bad values are config problems', () => {
  const own = (mixcheck) => {
    const dir = mkdtempSync(join(tmpdir(), 'yt-mixcfg-'))
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, audio: { mixcheck } }))
    return loadConfig(dir)
  }
  const ok = own({ maxJumpLu: 3, silenceSec: 5, silenceDb: -60 })
  assert.deepEqual(ok.errors, [])
  assert.deepEqual(ok.config.audio.mixcheck, { maxJumpLu: 3, silenceSec: 5, silenceDb: -60 })
  assert.equal(own({ maxJumpLu: 3 }).config.audio.mixcheck.silenceSec, 3)
  assert.ok(own({ maxJumpLu: 40 }).errors.length)
  assert.ok(own({ silenceSec: 0.1 }).errors.length)
  assert.ok(own({ silenceDb: -10 }).errors.length)
  assert.ok(own({ nope: 1 }).errors.length)
})

test('a silent file is one fail line and exit 1', { skip }, () => {
  const v = folder()
  const f = v.make('silent.wav', 'anullsrc=r=48000:cl=mono:d=6')
  const r = v.run(f)
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.equal(r.stdout.trim().split('\n')[0], 'fail  no sound in this file')
  assert.doesNotMatch(r.stderr, /loudnorm/)
  const j = JSON.parse(v.run(f, '--json').stdout)
  assert.equal(j.pass, false)
  assert.deepEqual(j.checks.map((c) => [c.name, c.level]), [['sound', 'fail']])
})

test('a file under 3 s warns that it is too short for the 3 s check', { skip }, () => {
  const v = folder()
  const f = v.make('short.wav', sine(2), 'volume=2.4')
  const r = v.run(f)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^warn {2}loudest 3 s +too short for the 3 s check/m)
  assert.doesNotMatch(r.stdout, /-120/)
})

test('a file with no audio track says so', { skip }, () => {
  const v = folder()
  const f = join(v.dir, 'video-only.mp4')
  const m = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=2', '-pix_fmt', 'yuv420p', f], { encoding: 'utf8' })
  assert.equal(m.status, 0, m.stderr)
  const r = v.run(f)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no audio track in .*video-only\.mp4/)
  assert.doesNotMatch(r.stderr, /could not read/)
})

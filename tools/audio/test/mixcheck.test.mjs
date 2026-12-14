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
import { judgeMix, loudestWindow, musicChecks, musicNotes, musicRoots, parseSamplePeak, parseSilences, SUBSCRIPTION_WARNING } from '../lib/mixcheck.mjs'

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
  assert.deepEqual(judgeMix(good, a, mc).map((c) => c.level), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok'])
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
function folder({ recording = false, music = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-mix-'))
  const root = join(dir, 'video')
  mkdirSync(root, { recursive: true })
  const lib = join(dir, 'music')
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') }, audio: { music: { library: lib } } }))
  if (music) {
    // a music library fixture: an index only, no audio (mixcheck reads the licence, not the track)
    mkdirSync(lib, { recursive: true })
    if (music !== 'no index') writeFileSync(join(lib, 'index.json'), JSON.stringify({ version: 1, entries: [ENTRY], notOffered: [] }))
    writeFileSync(join(root, 'cut.json'), JSON.stringify(musicCut(music === 'none' ? [] : [{ src: 'music-quiet-hours', from: 1, to: 2, underVoice: true }], join(lib, music === 'stale' ? 'ready/old-take-0a1b2c3d.wav' : ENTRY.ready))))
  }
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

const TRACK = '6f1c0a52-1b2c-4d3e-8f90-0a1b2c3d4e5f'
const ENTRY = { id: 'e1', file: 'epidemic/ES_Quiet Hours.wav', ready: 'ready/quiet-hours-6f1c0a52.wav', title: 'Quiet Hours', epidemicId: TRACK, source: 'epidemic', licence: 'Epidemic Sound subscription', licenceUrl: 'https://www.epidemicsound.com/licensing/', pageUrl: null, proof: `epidemic music id ${TRACK}`, durSec: 120, peakDb: -1, lufs: -16, bpm: 90, moods: ['calm'], genres: ['ambient'], words: ['quiet', 'hours', 'calm', 'ambient'] }
const musicCut = (music, readyFile) => ({
  name: 'v', fps: 30,
  media: { 'music-quiet-hours': readyFile, 'music-own': '/elsewhere/own-bed.wav' },
  beats: [{ scene: 'S01', label: 'a', placeholder: 5, voice: 'One.' }, { scene: 'S01', label: 'b', placeholder: 5 }, { scene: 'S01', label: 'c', placeholder: 5 }],
  ...(music.length ? { music } : {}),
})

test('musicNotes: one note naming each subscription track and its id, and the condition; none without music', () => {
  const cut = musicCut([{ src: 'music-quiet-hours', from: 1, to: 2 }, { src: 'music-quiet-hours', from: 3 }], `/lib/${ENTRY.ready}`)
  const r = musicNotes({ cut, entries: [ENTRY], today: '2026-11-13', until: null })
  assert.equal(r.notes.length, 2)
  assert.match(r.notes[0], /Quiet Hours \(epidemic id 6f1c0a52-1b2c-4d3e-8f90-0a1b2c3d4e5f\)/)
  assert.equal(r.notes[0].match(/Quiet Hours/g).length, 1, 'a track used twice is named once')
  assert.match(r.notes[1], /while the subscription is active/)
  assert.match(r.notes[1], /safelisted/)
  assert.deepEqual(r.problems, [])
  assert.deepEqual(musicNotes({ cut: musicCut([], '/x.wav'), entries: [ENTRY], today: '2026-11-13', until: null }), { notes: [], problems: [] })
  // music that is not from the library (no index entry) is not subscription music
  const own = musicCut([{ src: 'music-own', from: 1 }], '/x.wav')
  assert.deepEqual(musicNotes({ cut: own, entries: [ENTRY], today: '2026-11-13', until: null }), { notes: [], problems: [] })
})

test('musicNotes: a problem only when the subscription date is set and today is after it', () => {
  const cut = musicCut([{ src: 'music-quiet-hours', from: 1 }], `/lib/${ENTRY.ready}`)
  assert.deepEqual(musicNotes({ cut, entries: [ENTRY], today: '2026-11-13', until: '2026-11-13' }).problems, [])
  assert.deepEqual(musicNotes({ cut, entries: [ENTRY], today: '2026-11-13', until: '2026-12-01' }).problems, [])
  const late = musicNotes({ cut, entries: [ENTRY], today: '2026-11-13', until: '2026-11-12' })
  assert.equal(late.problems.length, 1)
  assert.match(late.problems[0], /2026-11-12/)
  assert.match(late.problems[0], /subscriptionUntil/)
  assert.deepEqual(musicNotes({ cut: musicCut([], '/x.wav'), entries: [ENTRY], today: '2026-11-13', until: '2026-11-12' }).problems, [])
})

test('musicChecks: the music line counts cues and cues under the voice; the licence line warns for subscription music', () => {
  const cut = musicCut([{ src: 'music-quiet-hours', from: 1, to: 2, underVoice: true }, { src: 'music-own', from: 3 }], `/lib/${ENTRY.ready}`)
  const checks = musicChecks({ cut, entries: [ENTRY], today: '2026-11-13', until: null })
  assert.deepEqual(checks.map((c) => [c.name, c.level]), [['music', 'ok'], ['licence', 'warn']])
  assert.match(checks[0].text, /2 cues, 1 under the voice/)
  assert.match(checks[0].text, /Quiet Hours \(epidemic id 6f1c0a52/)
  assert.ok(checks[1].text.includes(SUBSCRIPTION_WARNING))
  assert.deepEqual(musicChecks({ cut: musicCut([], '/x.wav'), entries: [ENTRY], today: '2026-11-13', until: null }), [])
  const late = musicChecks({ cut, entries: [ENTRY], today: '2026-11-13', until: '2026-11-01' })
  assert.equal(late.find((c) => c.name === 'licence').level, 'fail')
})

// where subscription music lives: the music library, and the sound library's Epidemic downloads
const ROOTS = ['/lib/music', '/lib/sfx/inbox/epidemic']

test('musicRoots: the music library and the sound library inbox/epidemic, both absolute', () => {
  assert.deepEqual(musicRoots({ audio: { music: { library: '/lib/music' }, sfx: { library: '/lib/sfx' } } }), ROOTS)
})

test('musicNotes: a cue file under the music library or the Epidemic inbox that the index does not name counts as subscription', () => {
  const stale = musicCut([{ src: 'music-quiet-hours', from: 1 }], '/lib/music/ready/old-take-0a1b2c3d.wav')
  const r = musicNotes({ cut: stale, entries: [ENTRY], today: '2026-11-13', until: null, roots: ROOTS })
  assert.equal(r.notes.length, 2)
  assert.match(r.notes[0], /old-take-0a1b2c3d\.wav/)
  assert.match(r.notes[0], /not in the music index/)
  assert.ok(r.notes[1].includes(SUBSCRIPTION_WARNING))
  assert.deepEqual(r.problems, [])
  assert.equal(musicNotes({ cut: stale, entries: [ENTRY], today: '2026-11-13', until: '2026-11-12', roots: ROOTS }).problems.length, 1)
  // an old epidemic-music file from the sound library, used as music
  const sfx = musicCut([{ src: 'music-quiet-hours', from: 1 }], '/lib/sfx/inbox/epidemic/ES_Night Drive.wav')
  assert.match(musicNotes({ cut: sfx, entries: [ENTRY], today: '2026-11-13', until: null, roots: ROOTS }).notes[0], /ES_Night Drive\.wav/)
  // a named track is named once, and the unnamed one is added
  const both = { ...stale, media: { ...stale.media, 'music-own': `/lib/music/${ENTRY.ready}` }, music: [...stale.music, { src: 'music-own', from: 3 }] }
  const n = musicNotes({ cut: both, entries: [ENTRY], today: '2026-11-13', until: null, roots: ROOTS }).notes
  assert.equal(n.length, 3)
  assert.match(n.join('\n'), /Quiet Hours/)
  // music from anywhere else, or from a folder that only starts with the same name, is not subscription music
  for (const file of ['/elsewhere/own-bed.wav', '/lib/music-other/x.wav', '/lib/sfx/inbox/freesound/x.wav']) {
    const cut = musicCut([{ src: 'music-quiet-hours', from: 1 }], file)
    assert.deepEqual(musicNotes({ cut, entries: [ENTRY], today: '2026-11-13', until: null, roots: ROOTS }), { notes: [], problems: [] }, file)
  }
})

test('musicChecks: an unnamed cue from the music library gets the licence warning and is named on the music line', () => {
  const cut = musicCut([{ src: 'music-quiet-hours', from: 1 }], '/lib/music/ready/old-take-0a1b2c3d.wav')
  const checks = musicChecks({ cut, entries: [ENTRY], today: '2026-11-13', until: null, roots: ROOTS })
  assert.deepEqual(checks.map((c) => [c.name, c.level]), [['music', 'ok'], ['licence', 'warn']])
  assert.match(checks[0].text, /not in the music index: old-take-0a1b2c3d\.wav/)
  assert.deepEqual(checks[0].unindexed, ['/lib/music/ready/old-take-0a1b2c3d.wav'])
})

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
  assert.deepEqual(j.checks.map((c) => c.name), ['integrated', 'truePeak', 'range', 'loudest3s', 'silence', 'dropouts', 'clipping'])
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
  // lenient, to read each problem back; a command refuses them (core/test/project.test.mjs)
  const own = (mixcheck) => {
    const dir = mkdtempSync(join(tmpdir(), 'yt-mixcfg-'))
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, audio: { mixcheck } }))
    return loadConfig(dir, { lenient: true })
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

test('in a video folder whose cut uses a subscription track, mixcheck prints the music line and the warning', { skip }, () => {
  const v = folder({ music: 'one' })
  const f = v.make('m.wav', sine(10), 'volume=2.4')
  const r = v.run(f)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^ok {4}music +1 cue, 1 under the voice; subscription: Quiet Hours \(epidemic id 6f1c0a52-1b2c-4d3e-8f90-0a1b2c3d4e5f\)/m)
  assert.match(r.stdout, /^warn {2}licence +uses Epidemic Sound subscription music; publish only while the subscription is active and the channel is safelisted/m)
  assert.match(r.stdout, /PASS with warnings/)
  const j = JSON.parse(v.run(f, '--json').stdout)
  assert.deepEqual(j.checks.slice(-2).map((c) => c.name), ['music', 'licence'])
})

test('a cue from the music library that the index does not name gets the licence warning', { skip }, () => {
  const v = folder({ music: 'stale' })
  const f = v.make('s.wav', sine(10), 'volume=2.4')
  const r = v.run(f)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^ok {4}music +1 cue, 1 under the voice; not in the music index: old-take-0a1b2c3d\.wav/m)
  assert.match(r.stdout, /^warn {2}licence +uses Epidemic Sound subscription music/m)
})

test('a cut with no music gets no music line and no warning', { skip }, () => {
  const v = folder({ music: 'none' })
  const f = v.make('n.wav', sine(10), 'volume=2.4')
  const r = v.run(f)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.doesNotMatch(r.stdout, /music|subscription|licence/)
})

test('with no music index, a cue from the music library gets a warning that subscription music was not checked', { skip }, () => {
  const v = folder({ music: 'no index' })
  const f = v.make('x.wav', sine(10), 'volume=2.4')
  const r = v.run(f)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^ok {4}music +1 cue, 1 under the voice$/m)
  assert.match(r.stdout, /^warn {2}licence +there is no music index, so subscription music could not be checked; run yt audio music index/m)
  assert.match(r.stdout, /PASS with warnings/)
})

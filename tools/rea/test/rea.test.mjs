import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { ROLES, roleShares, storyMd, validateBeats } from '../lib/beats.mjs'
import { findReaVideo, craftArgs } from '../lib/craft.mjs'
import { burstsFromSeries, holdHints, mergeHints, parseAstats, rollingMedian, silencesFromSeries } from '../lib/hints.mjs'
import { timelineMd, videoMd } from '../lib/package.mjs'
import { build, check, craft } from '../lib/rea.mjs'
import { pickSheetTimes, sheetCount, sheetPlan, tileExists, tileRef } from '../lib/sheets.mjs'
import { linesFromVtt, savedSubs, videoIdOf } from '../lib/transcript.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const has = (b) => spawnSync(b, ['-version']).status === 0
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-rea-')))

test('one sheet per 4 minutes, at least one', () => {
  assert.equal(sheetCount(30), 1)
  assert.equal(sheetCount(240), 1)
  assert.equal(sheetCount(241), 2)
  assert.equal(sheetCount(912), 4)
})

test('sheet times: half evenly spaced, half just after the cuts that open the longest shots, none too close', () => {
  const shots = [{ start: 0, len: 10 }, { start: 10, len: 2 }, { start: 12, len: 30 }, { start: 42, len: 1 }, { start: 43, len: 17 }]
  const t = pickSheetTimes(60, shots, { total: 6, changeShare: 0.5, minGap: 1.5, afterCut: 0.3 })
  assert.equal(t.length, 6)
  assert.deepEqual([...t].sort((a, b) => a - b), t)
  assert.ok(t.includes(12.3) && t.includes(43.3) && t.includes(10.3), String(t))
  // the even half: 3 tiles in the middle of three equal parts
  assert.ok(t.includes(10) || t.some((x) => Math.abs(x - 10) < 1.5))
  for (let i = 1; i < t.length; i++) assert.ok(t[i] - t[i - 1] >= 1.4, String(t))
  assert.ok(t.every((x) => x >= 0 && x < 60))
  assert.deepEqual(pickSheetTimes(60, [{ start: 0, len: 60 }], { total: 4 }), [7.5, 22.5, 37.5, 52.5])
  assert.deepEqual(pickSheetTimes(0, [], {}), [])
})

test('the sheet plan numbers tiles from 1 on each sheet, and refs find them', () => {
  const plan = sheetPlan([1, 2, 3, 4, 5], 2)
  assert.deepEqual(plan.map((s) => s.tiles.map((t) => t.n)), [[1, 2, 3], [1, 2]])
  assert.equal(plan[1].file, 'overview-02.jpg')
  assert.equal(tileRef(1, 7), 's:01-07')
  assert.ok(tileExists(plan, 's:02-02'))
  assert.ok(!tileExists(plan, 's:02-03'))
  assert.ok(!tileExists(plan, 's:03-01'))
  assert.ok(!tileExists(plan, 'x:01-01'))
})

test('astats text becomes a level series, -inf reads as -100', () => {
  const s = parseAstats('frame:0 pts:0 pts_time:0\nlavfi.astats.Overall.RMS_level=-21.5\nframe:1 pts:1600 pts_time:0.1\nlavfi.astats.Overall.RMS_level=-inf\n')
  assert.deepEqual(s, [{ t: 0, db: -21.5 }, { t: 0.1, db: -100 }])
})

test('rolling median, bursts against it, silences, holds', () => {
  assert.deepEqual(rollingMedian([1, 5, 2, 8, 3], 1), [3, 2, 5, 3, 5.5])
  const level = (t) => (t >= 5 && t < 6 ? -10 : t >= 8 && t < 11.5 ? -100 : -45)
  const series = Array.from({ length: 150 }, (_, i) => ({ t: Math.round(i) / 10, db: level(i / 10) }))
  const b = burstsFromSeries(series)
  assert.equal(b.length, 1)
  assert.equal(b[0].start, 5)
  assert.equal(b[0].end, 6)
  assert.equal(b[0].peakDb, -10)
  assert.ok(b[0].riseDb >= 9)
  // steady loud sound is not a burst
  assert.deepEqual(burstsFromSeries(series.map((p) => ({ ...p, db: -20 }))), [])
  // a blip shorter than burstMinSec is dropped
  assert.deepEqual(burstsFromSeries(series.map((p) => ({ ...p, db: p.t === 5 ? -10 : -45 }))), [])
  const s = silencesFromSeries(series)
  assert.deepEqual(s, [{ kind: 'silence', start: 8, end: 11.5 }])
  assert.deepEqual(silencesFromSeries(series.map((p) => ({ ...p, db: p.t >= 8 && p.t < 9 ? -100 : -45 }))), [])
  assert.deepEqual(holdHints([{ start: 0, len: 5 }, { start: 5, len: 25 }], { holdSec: 20 }), [{ kind: 'hold', start: 5, end: 30 }])
  const all = mergeHints(b, s, holdHints([{ start: 0, len: 21 }]))
  assert.deepEqual(all.map((h) => [h.id, h.kind]), [[1, 'hold'], [2, 'burst'], [3, 'silence']])
  assert.match(all[1].note, /loud burst/)
})

test('timed lines come from the whole video, rounded to 0.1 s', () => {
  const vtt = 'WEBVTT\n\n00:00:01.040 --> 00:00:03.000\nhello there\n\n00:02:30.500 --> 00:02:33.000\nfar in\n'
  assert.deepEqual(linesFromVtt(vtt, 300), [{ at: 1, text: 'hello there' }, { at: 150.5, text: 'far in' }])
  assert.deepEqual(linesFromVtt(vtt, 100), [{ at: 1, text: 'hello there' }])
})

test('timeline has one line per shot with its words and hints', () => {
  const md = timelineMd([{ start: 0, len: 4 }, { start: 4, len: 6 }], [{ at: 1, text: 'hi' }, { at: 5.5, text: 'there' }], [{ id: 1, kind: 'burst', start: 4.5, end: 5 }], { name: 'x' })
  const rows = md.split('\n').filter((l) => /^\d{3} /.test(l))
  assert.equal(rows.length, 2)
  assert.match(rows[0], /^001 0:00\.0 4 s  t:1 "hi"$/)
  assert.match(rows[1], /\[h:1 burst\].*t:5\.5 "there"/)
})

test('VIDEO.md has the card and the map', () => {
  const md = videoMd({ title: 'x', source: 'u', durationSec: 90, cuts: 3, medianShotSec: 2, hasTranscript: false, hasBeats: false, hasStory: false, hasCraft: false }, { sheets: 1, hints: 2 })
  assert.match(md, /^---\ntitle: "x"\n/)
  assert.match(md, /hasStory: false/)
  assert.match(md, /no transcript/)
  assert.match(md, /yt rea check/)
})

const pkg = { duration: 100, transcript: [{ at: 1.2 }, { at: 40 }], plan: sheetPlan([1, 2, 3], 1), hints: [{ id: 1 }] }
const good = () => [
  { start: 0, end: 20, role: 'hook', what: 'opens on a promise', evidence: ['t:1.2'] },
  { start: 20, end: 60, role: 'info', what: 'explains', evidence: ['s:01-02', 'h:1'] },
  { start: 60, end: 100, role: 'payoff', what: 'pays it off', evidence: ['t:40'] },
]
test('good beats pass', () => {
  const v = validateBeats(good(), pkg)
  assert.deepEqual(v, { errors: [], warnings: [] })
})

test('every rule of check has a failing case', () => {
  const bad = (edit, re) => {
    const b = good()
    edit(b)
    const { errors } = validateBeats(b, pkg)
    assert.ok(errors.some((e) => re.test(e)), `${re}: ${JSON.stringify(errors)}`)
  }
  assert.match(validateBeats({}, pkg).errors[0], /array/)
  assert.match(validateBeats([], pkg).errors[0], /no beats/)
  bad((b) => (b[1].role = 'climax'), /role "climax"/)
  bad((b) => (b[1].end = 10), /not before end|overlaps|order/)
  bad((b) => (b[2].end = 130), /outside the video/)
  bad((b) => (b[1].start = -5), /outside the video|overlap|order/)
  bad((b) => (b[2].start = 10), /order/)
  bad((b) => (b[1].start = 17), /overlaps the beat above it by 3/)
  bad((b) => ((b[0].start = 40), (b[0].end = 50), (b[1].start = 50)), /first beat starts at 40/)
  bad((b) => (b[1].evidence = []), /no evidence/)
  bad((b) => delete b[1].evidence, /no evidence/)
  bad((b) => (b[1].evidence = ['t:99']), /t:99 does not exist/)
  bad((b) => (b[1].evidence = ['s:01-09']), /s:01-09 does not exist/)
  bad((b) => (b[1].evidence = ['h:7']), /h:7 does not exist/)
  bad((b) => (b[1].evidence = ['frame 3']), /not t:<sec>/)
  bad((b) => (b[1].what = ' '), /"what" is empty/)
  bad((b) => (b[1].start = 'x'), /must be numbers/)
  // an overlap of exactly 1 s is allowed
  const b = good()
  b[1].start = 19
  assert.deepEqual(validateBeats(b, pkg).errors, [])
  // a missing hook and a short end are warnings, not errors
  const c = good()
  c[0].role = 'context'
  c[2].end = 50
  c.pop()
  const w = validateBeats(c, { ...pkg, duration: 100 })
  assert.deepEqual(w.errors, [])
  assert.equal(w.warnings.length, 2)
})

test('role shares and the story sheet', () => {
  const sh = roleShares(good(), 100)
  assert.deepEqual(sh.map((r) => [r.role, r.share]), [['info', 0.4], ['payoff', 0.4], ['hook', 0.2]])
  const md = storyMd(good(), { name: 'x', duration: 100 })
  assert.match(md, /3 beats over 1:40/)
  assert.match(md, /1\. 0:00 to 0:20 \(20 s\) hook: opens on a promise {2}\[t:1\.2\]/)
  assert.match(md, /- info: 40% \(40 s\)/)
  assert.match(md, /- payoff at 1:00 \(60% in\): pays it off/)
  assert.match(md, /Longest stretch with no turn or payoff: 0:00 to 1:00/)
  assert.ok(ROLES.includes('turn'))
})

test('rea-video is found through REA_VIDEO or PATH, never installed', () => {
  const d = tmp()
  const bin = path.join(d, 'rea-video')
  assert.equal(findReaVideo({ PATH: d }), null)
  fs.writeFileSync(bin, '#!/bin/sh\n', { mode: 0o755 })
  assert.equal(findReaVideo({ PATH: `/nonexistent:${d}` }), bin)
  assert.equal(findReaVideo({ REA_VIDEO: bin, PATH: '' }), bin)
  assert.equal(findReaVideo({ REA_VIDEO: path.join(d, 'nope'), PATH: d }), null)
  assert.deepEqual(craftArgs('/v/a.mp4', '/p'), ['decompose', '/v/a.mp4', '-o', '/p/craft'])
})

// a made-up video: five flat colours (four cuts, 8 s) with a quiet hiss, a loud tone from 3 to 4 s and silence from 4 to 7 s
let video
before(() => {
  if (!has('ffmpeg')) return
  video = path.join(tmp(), 'ref.mp4')
  const lens = [1, 1.5, 3, 0.5, 2]
  const cols = ['red', 'blue', 'lime', 'white', 'black']
  const inputs = lens.flatMap((d, i) => ['-f', 'lavfi', '-i', `color=c=${cols[i]}:s=320x180:r=15:d=${d}`])
  const audio = ['-f', 'lavfi', '-i', 'anoisesrc=a=0.005:r=16000:d=3', '-f', 'lavfi', '-i', 'sine=f=440:r=16000:d=1', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono:d=3', '-f', 'lavfi', '-i', 'anoisesrc=a=0.005:r=16000:d=1']
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...inputs, ...audio, '-filter_complex', `${lens.map((_, i) => `[${i}:v]`).join('')}concat=n=5:v=1:a=0[v];[5:a][6:a][7:a][8:a]concat=n=4:v=0:a=1[a]`, '-map', '[v]', '-map', '[a]', '-pix_fmt', 'yuv420p', '-ac', '1', video])
  assert.equal(r.status, 0, String(r.stderr))
})
const skip = !has('ffmpeg') && 'no ffmpeg'

const VTT = 'WEBVTT\n\n00:00:00.500 --> 00:00:02.000\nwatch this carefully\n\n00:00:03.100 --> 00:00:04.000\nthere it goes\n'

test('build, check and craft on a made-up video with a stand-in yt-dlp', { skip, timeout: 180000 }, () => {
  const base = tmp()
  const log = path.join(base, 'ytdlp.log')
  const was = ['YT_DLP', 'FAKE_VIDEO', 'FAKE_VTT', 'FAKE_YTDLP_LOG'].map((k) => [k, process.env[k]])
  Object.assign(process.env, { YT_DLP: path.join(here, 'fixtures', 'fake-yt-dlp.mjs'), FAKE_VIDEO: video, FAKE_VTT: VTT, FAKE_YTDLP_LOG: log })
  try {
    const r = build('https://www.youtube.com/watch?v=abc123', { base: path.join(base, 'work') })
    assert.equal(r.dir, path.join(base, 'work', 'abc123', 'rea'))
    for (const f of ['VIDEO.md', 'reader-brief.md', 'video/timeline.md', 'transcript.json', 'hints.json', 'sheets/sheets.json', 'sheets/overview-01.jpg', 'rea.json']) assert.ok(fs.statSync(path.join(r.dir, f)).size > 0, f)
    assert.equal(r.card.cuts, 4)
    assert.equal(r.sheets, 1)
    assert.equal(r.lines, 2)
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    assert.equal(calls.length, 2)
    assert.ok(calls[1].includes('--skip-download'))
    assert.deepEqual(calls[1].slice(-2), ['--', 'https://www.youtube.com/watch?v=abc123'])

    const { hints } = JSON.parse(fs.readFileSync(path.join(r.dir, 'hints.json'), 'utf8'))
    const burst = hints.find((h) => h.kind === 'burst')
    assert.ok(burst && burst.start >= 2.8 && burst.start <= 3.3, JSON.stringify(hints))
    const sil = hints.find((h) => h.kind === 'silence')
    assert.ok(sil && sil.start >= 3.9 && sil.end <= 7.1, JSON.stringify(hints))
    const sheets = JSON.parse(fs.readFileSync(path.join(r.dir, 'sheets', 'sheets.json'), 'utf8'))
    assert.ok(sheets.sheets[0].tiles.length >= 4)
    const timeline = fs.readFileSync(path.join(r.dir, 'video', 'timeline.md'), 'utf8')
    assert.match(timeline, /t:0\.5 "watch this carefully"/)
    assert.match(timeline, /h:\d+ burst/)
    assert.match(fs.readFileSync(path.join(r.dir, 'VIDEO.md'), 'utf8'), /hasStory: false/)

    assert.match(check(r.dir).errors[0], /no beats\.json/)
    fs.writeFileSync(path.join(r.dir, 'beats.json'), JSON.stringify([{ start: 0, end: 4, role: 'hook', what: 'x', evidence: ['t:77'] }]))
    assert.equal(check(r.dir).ok, false)
    assert.ok(!fs.existsSync(path.join(r.dir, 'video', 'story.md')))
    const beats = [
      { start: 0, end: 3, role: 'hook', what: 'the promise', evidence: ['t:0.5', 's:01-01'] },
      { start: 3, end: 4, role: 'turn', what: 'the bang', evidence: [`h:${burst.id}`] },
      { start: 4, end: 8, role: 'payoff', what: 'quiet after', evidence: [`h:${sil.id}`] },
    ]
    fs.writeFileSync(path.join(r.dir, 'beats.json'), JSON.stringify(beats))
    const ok = check(r.dir)
    assert.equal(ok.ok, true, JSON.stringify(ok))
    assert.match(fs.readFileSync(path.join(r.dir, 'video', 'story.md'), 'utf8'), /3 beats over 0:08/)
    assert.match(fs.readFileSync(path.join(r.dir, 'VIDEO.md'), 'utf8'), /hasStory: true/)

    assert.throws(() => craft(r.dir, { find: () => null }), /yt never installs it/)
    const fake = path.join(tmp(), 'rea-video')
    fs.writeFileSync(fake, '#!/bin/sh\nmkdir -p "$4"\necho "$@" > "$4/args.txt"\n', { mode: 0o755 })
    assert.throws(() => craft(r.dir, { find: () => fake, recording: () => true }), /OBS is recording/)
    craft(r.dir, { find: () => fake })
    assert.match(fs.readFileSync(path.join(r.dir, 'craft', 'args.txt'), 'utf8'), /^decompose .*video\.mp4 -o .*\/craft\n$/)
    assert.match(fs.readFileSync(path.join(r.dir, 'VIDEO.md'), 'utf8'), /hasCraft: true/)
  } finally {
    for (const [k, v] of was) v === undefined ? delete process.env[k] : (process.env[k] = v)
  }
})

test('build refuses while OBS records, and inside a git repo', { skip }, () => {
  const base = tmp()
  assert.throws(() => build(video, { base, recording: () => true }), /OBS is recording/)
  fs.mkdirSync(path.join(base, '.git'))
  assert.throws(() => build(video, { base }), /inside a git repo/)
})

test('the command: usage errors, check failing exits 1, craft without rea-video exits 1', { skip, timeout: 120000 }, () => {
  const out = tmp()
  const yt = path.join(here, '..', '..', 'yt', 'yt.mjs')
  const run = (...a) => spawnSync(process.execPath, [yt, 'rea', ...a], { encoding: 'utf8', cwd: tmp(), env: { ...process.env, REA_VIDEO: '' } })
  assert.equal(run().status, 1)
  const b = run(video, '--out', out, '--json')
  assert.equal(b.status, 0, b.stderr)
  const j = JSON.parse(b.stdout)
  assert.equal(j.cuts, 4)
  assert.ok(fs.existsSync(j.package))
  assert.equal(run('check', j.package).status, 1)
  const c = run('craft', j.package)
  assert.equal(c.status, 1)
  assert.match(c.stderr, /not installed/)
  const h = spawnSync(process.execPath, [yt, 'rea', '--help'], { encoding: 'utf8' })
  assert.match(h.stdout, /yt rea check <dir>/)
})

test('a saved outliers vtt stands in when yt-dlp finds no subtitles, and the log says so', { skip, timeout: 180000 }, () => {
  const base = tmp()
  const saved = path.join(base, 'hook', 'outliers', 'subs')
  fs.mkdirSync(saved, { recursive: true })
  fs.writeFileSync(path.join(saved, 'abc123.en.vtt'), VTT)
  const was = ['YT_DLP', 'FAKE_VIDEO', 'FAKE_VTT'].map((k) => [k, process.env[k]])
  Object.assign(process.env, { YT_DLP: path.join(here, 'fixtures', 'fake-yt-dlp.mjs'), FAKE_VIDEO: video })
  delete process.env.FAKE_VTT
  try {
    const none = build('https://www.youtube.com/watch?v=abc123', { base: path.join(base, 'w1') })
    assert.equal(none.lines, 0)
    const msgs = []
    const r = build('https://www.youtube.com/watch?v=abc123', { base: path.join(base, 'w2'), savedDirs: [path.join(base, 'nope'), saved], log: (m) => msgs.push(m) })
    assert.equal(r.lines, 2)
    assert.ok(msgs.some((m) => m.includes(path.join(saved, 'abc123.en.vtt'))), msgs.join('\n'))
  } finally {
    for (const [k, v] of was) v === undefined ? delete process.env[k] : (process.env[k] = v)
  }
})

test('video ids from links, and saved subs are found by id', () => {
  assert.equal(videoIdOf('https://www.youtube.com/watch?v=abc123XYZ_-&t=4'), 'abc123XYZ_-')
  assert.equal(videoIdOf('https://youtu.be/abc123XYZ_-'), 'abc123XYZ_-')
  assert.equal(videoIdOf('https://www.youtube.com/shorts/abc123XYZ_-'), 'abc123XYZ_-')
  assert.equal(videoIdOf('https://example.com/x'), null)
  const d = tmp()
  fs.writeFileSync(path.join(d, 'zzz999.en.vtt'), VTT)
  assert.equal(savedSubs('zzz999', ['/nope', d]).file, path.join(d, 'zzz999.en.vtt'))
  assert.equal(savedSubs('other', [d]), null)
})

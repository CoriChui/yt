import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { cutsFromLog, formatStudy, insideGit, shotStats, shotsFromCuts, study } from '../lib/study.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const has = b => spawnSync(b, ['-version']).status === 0
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-study-')))

test('shots from cut times: the first and last shot run to the video edges, a cut right after another is one change', () => {
  const shots = shotsFromCuts([1, 1.05, 2.5, 5.5, 6], 8)
  assert.deepEqual(shots.map(s => [s.start, +s.len.toFixed(2)]), [[0, 1], [1, 1.5], [2.5, 3], [5.5, 0.5], [6, 2]])
  assert.deepEqual(shotsFromCuts([], 5), [{ start: 0, len: 5 }])
  assert.deepEqual(shotsFromCuts([0, 5, 9], 5), [{ start: 0, len: 5 }])
})

test('stats: cuts, median, spread, share under 2 s, holds', () => {
  const shots = [0.5, 1, 1.5, 2, 3, 25].map((len, i) => ({ start: i * 10, len }))
  const st = shotStats(shots, 33, { underSec: 2, holdSec: 20 })
  assert.equal(st.cuts, 5)
  assert.equal(st.shots, 6)
  assert.equal(st.medianShotSec, 1.75)
  assert.equal(st.minShotSec, 0.5)
  assert.equal(st.maxShotSec, 25)
  assert.equal(st.p25ShotSec, 1.13)
  assert.equal(st.p75ShotSec, 2.75)
  assert.equal(st.underShare, 0.5)
  assert.deepEqual(st.holds, [{ start: 50, len: 25 }])
  assert.equal(shotStats([], 0).medianShotSec, 0)
})

test('the report names the numbers a cut story readout has', () => {
  const st = shotStats([{ start: 0, len: 1 }, { start: 1, len: 30 }], 31)
  const text = formatStudy('ref', st, { sheet: '/x/contact.jpg' })
  assert.match(text, /cuts 1  shots 2/)
  assert.match(text, /median shot 15\.5 s/)
  assert.match(text, /under 2 s: 50% of shots/)
  assert.match(text, /holds over 20 s: 1  \(0:01 for 30 s\)/)
  assert.match(text, /contact sheet: \/x\/contact\.jpg/)
})

test('cuts come from the showinfo lines only', () => {
  const log = '[Parsed_showinfo_2 @ 0x1] n:0 pts:12 pts_time:1.5 duration:1\nother pts_time:9\n[Parsed_showinfo_2 @ 0x1] n:1 pts_time:4'
  assert.deepEqual(cutsFromLog(log), [1.5, 4])
})

test('a folder inside a git repo is spotted', () => {
  const d = tmp()
  assert.equal(insideGit(d), false)
  fs.mkdirSync(path.join(d, '.git'))
  fs.mkdirSync(path.join(d, 'a', 'b'), { recursive: true })
  assert.equal(insideGit(path.join(d, 'a', 'b')), true)
})

// a made-up video: five flat colours, 1, 1.5, 3, 0.5 and 2 s long, so four hard cuts
let video
before(() => {
  if (!has('ffmpeg')) return
  video = path.join(tmp(), 'ref.mp4')
  const lens = [1, 1.5, 3, 0.5, 2]
  const cols = ['red', 'blue', 'lime', 'white', 'black']
  const inputs = lens.flatMap((d, i) => ['-f', 'lavfi', '-i', `color=c=${cols[i]}:s=320x180:r=15:d=${d}`])
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', `${lens.map((_, i) => `[${i}:v]`).join('')}concat=n=5:v=1:a=0[v]`, '-map', '[v]', '-pix_fmt', 'yuv420p', video])
  assert.equal(r.status, 0, String(r.stderr))
})
const skip = !has('ffmpeg') && 'no ffmpeg'

test('study of a local file finds the cuts and writes the sheet and study.json', { skip, timeout: 120000 }, () => {
  const base = tmp()
  const r = study(video, { base })
  assert.equal(r.stats.cuts, 4)
  assert.ok(Math.abs(r.stats.medianShotSec - 1.5) < 0.1, String(r.stats.medianShotSec))
  assert.equal(r.stats.underShare, 0.6)
  assert.ok(fs.statSync(path.join(r.dir, 'contact.jpg')).size > 500)
  const saved = JSON.parse(fs.readFileSync(path.join(r.dir, 'study.json'), 'utf8'))
  assert.equal(saved.stats.shots, 5)
  assert.ok(r.dir.startsWith(base))
})

test('study refuses while OBS records, and inside a git repo', { skip }, () => {
  const base = tmp()
  assert.throws(() => study(video, { base, recording: () => true }), /OBS is recording/)
  fs.mkdirSync(path.join(base, '.git'))
  assert.throws(() => study(video, { base }), /inside a git repo/)
})

test('study of a URL runs yt-dlp at 480p or less after --, and reads what it fetched', { skip, timeout: 120000 }, () => {
  const base = tmp()
  const log = path.join(base, 'ytdlp.log')
  const was = [process.env.YT_DLP, process.env.FAKE_VIDEO, process.env.FAKE_YTDLP_LOG]
  process.env.YT_DLP = path.join(here, 'fixtures', 'fake-yt-dlp.mjs')
  process.env.FAKE_VIDEO = video
  process.env.FAKE_YTDLP_LOG = log
  try {
    const r = study('https://www.youtube.com/watch?v=abc123', { base: path.join(base, 'work') })
    assert.equal(r.name, 'abc123')
    assert.equal(r.stats.cuts, 4)
    const args = JSON.parse(fs.readFileSync(log, 'utf8').trim())
    assert.match(args[args.indexOf('-f') + 1], /height<=480/)
    assert.deepEqual(args.slice(-2), ['--', 'https://www.youtube.com/watch?v=abc123'])
  } finally {
    ;[['YT_DLP', was[0]], ['FAKE_VIDEO', was[1]], ['FAKE_YTDLP_LOG', was[2]]].forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v)))
  }
})

test('the command prints the readout, and --json the numbers', { skip, timeout: 120000 }, () => {
  const out = tmp()
  const yt = path.join(here, '..', '..', 'yt', 'yt.mjs')
  const run = extra => spawnSync(process.execPath, [yt, 'study', video, '--out', out, ...extra], { encoding: 'utf8', cwd: tmp() })
  const a = run([])
  assert.equal(a.status, 0, a.stderr)
  assert.match(a.stdout, /cuts 4  shots 5/)
  const b = run(['--json'])
  assert.ok(Math.abs(JSON.parse(b.stdout).medianShotSec - 1.5) < 0.1)
  assert.equal(spawnSync(process.execPath, [yt, 'study'], { encoding: 'utf8' }).status, 1)
})

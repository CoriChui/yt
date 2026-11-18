// The storyboard strip and the phone look copy of a Short (yt cut strip, yt cut review --copy).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { reviewCopy, strip, stripArgs, stripText, stripTimes } from '../lib/short-strip.mjs'

const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0

const beats = (lens) => {
  let s = 0
  return lens.map((len, i) => {
    const b = { n: i + 1, start: s, end: s + len, line: `line ${i + 1}` }
    s += len
    return b
  })
}

test('a 20 s Short of 3 beats: 0, 0.5, 1, 2, 4 and 8 s plus the middle of each beat, sorted', () => {
  const t = stripTimes(beats([5, 7, 8]))
  assert.deepEqual(t.map((x) => x.t), [0, 0.5, 1, 2, 2.5, 4, 8, 8.5, 16])
  assert.deepEqual(t.map((x) => x.beat), [1, 1, 1, 1, 1, 1, 2, 2, 3])
  assert.equal(t[8].line, 'line 3')
})

test('a 6 s Short drops the 8 s still, and a beat middle within 0.1 s of a fixed time is one tile', () => {
  const t = stripTimes(beats([3.95, 2.05]))
  assert.deepEqual(t.map((x) => x.t), [0, 0.5, 1, 2, 4, 4.975])
  assert.ok(!t.some((x) => x.t === 1.975), 'beat 1 middle (1.975) is within 0.1 s of 2 s')
})

test('strip.txt names each tile, its timeline time, its beat and its line', () => {
  const txt = stripText(stripTimes(beats([5, 7, 8])))
  const rows = txt.trim().split('\n')
  assert.equal(rows.length, 9)
  assert.equal(rows[0], 'tile 1  0:00.0  beat 1  line 1')
  assert.equal(rows[8], 'tile 9  0:16.0  beat 3  line 3')
})

test('stripArgs seeks each still, tiles them in one image, and caps ffmpeg at 8 threads', () => {
  const a = stripArgs('/p/cut-focus.mp4', stripTimes(beats([5, 7, 8])), '/o/strip.png')
  assert.equal(a.filter((x) => x === '-i').length, 9)
  assert.equal(a[a.indexOf('-ss') + 1], '0.000')
  const g = a[a.indexOf('-filter_complex') + 1]
  assert.match(g, /concat=n=9:v=1:a=0,tile=5x2/)
  assert.ok(a.includes('-threads') && a[a.indexOf('-threads') + 1] === '8')
  assert.equal(a.at(-1), '/o/strip.png')
})

test('the strip and the review copy are for a Short only', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-strip-'))
  const ctx = { root, file: path.join(root, 'cut.json'), config: { paths: { output: path.join(root, 'out') } }, raw: { beats: [] } }
  assert.throws(() => strip(ctx), /^Error: yt cut strip is for a Short \(shorts\/<name>\/cut\.json\)$/)
  assert.throws(() => reviewCopy(ctx), /^Error: yt cut review --copy is for a Short \(shorts\/<name>\/cut\.json\)$/)
})

test('the strip of a real preview: one image with every tile, and strip.txt next to it', { skip: !ffmpegOk && 'no ffmpeg', timeout: 60000 }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-strip-'))
  const dir = path.join(root, 'shorts', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'cut.json')
  const raw = { fps: 30, width: 1080, height: 1920, media: { A: path.join(root, 'a.mp4') }, beats: [{ label: 'One', src: 'A', in: 0, dur: 3, voice: 'It boots.' }, { label: 'Two', src: 'A', in: 3, dur: 3 }] }
  fs.writeFileSync(file, JSON.stringify(raw))
  const out = path.join(root, 'out')
  const prev = path.join(out, 'preview')
  fs.mkdirSync(prev, { recursive: true })
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=108x192:r=30:d=6', '-pix_fmt', 'yuv420p', '-threads', '8', path.join(prev, 'cut-focus.mp4')])
  assert.equal(r.status, 0)
  const got = strip({ root, file, raw, config: { paths: { output: out }, timeline: { fps: 30 } } })
  assert.equal(got.png, path.join(out, 'strip.png'))
  assert.ok(fs.statSync(got.png).size > 0)
  assert.equal(got.tiles, 7)
  assert.match(fs.readFileSync(got.txt, 'utf8'), /^tile 1  0:00\.0  beat 1  It boots\.$/m)
})

test('the review copy reads the focus preview and writes review.mp4 in the Short output folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-strip-'))
  const dir = path.join(root, 'shorts', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  const out = path.join(root, 'out')
  fs.mkdirSync(path.join(out, 'preview'), { recursive: true })
  const ctx = { root, file: path.join(dir, 'cut.json'), config: { paths: { output: out } }, raw: { beats: [] } }
  assert.throws(() => reviewCopy(ctx, { encode: () => {} }), /no preview of this Short yet .*: run yt build first/)
  fs.writeFileSync(path.join(out, 'preview', 'cut.mp4'), '')
  fs.writeFileSync(path.join(out, 'preview', 'cut-focus.mp4'), '')
  const calls = []
  const r = reviewCopy(ctx, { encode: (src, dst) => calls.push([src, dst]) })
  assert.deepEqual(calls, [[path.join(out, 'preview', 'cut-focus.mp4'), path.join(out, 'review.mp4')]])
  assert.equal(r.out, path.join(out, 'review.mp4'))
})

const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
test('yt cut strip and yt cut review --copy on the long cut say they are for a Short; plain yt cut review is untouched', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-strip-cli-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: path.join(dir, 'out') } }))
  fs.writeFileSync(path.join(dir, 'cut.json'), JSON.stringify({ beats: [{ label: 'One', placeholder: true, dur: 2 }] }))
  const run = (...a) => spawnSync(process.execPath, [yt, 'cut', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  const s = run('strip')
  assert.equal(s.status, 1)
  assert.match(s.stderr, /yt cut strip is for a Short \(shorts\/<name>\/cut\.json\)/)
  const c = run('review', '--copy')
  assert.equal(c.status, 1)
  assert.match(c.stderr, /yt cut review --copy is for a Short \(shorts\/<name>\/cut\.json\)/)
  const n = run('review', '--notes')
  assert.equal(n.status, 0, n.stderr)
  assert.match(n.stdout, /no notes saved yet/)
})

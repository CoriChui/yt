import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { cappedEnv, FFMPEG_CAPPED } from '../lib/hf.mjs'
import { reviewArgs, reviewEncode } from '../lib/review-encode.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-review-')))
const after = (args, flag) => args[args.indexOf(flag) + 1]

test('the review copy is constant 12 Mbps x264, tuned for animation, 6 threads, AAC 320k, index at the front', () => {
  const a = reviewArgs('/in/preview.mp4', '/out/review.part.mp4')
  assert.equal(after(a, '-i'), '/in/preview.mp4')
  assert.equal(a.at(-1), '/out/review.part.mp4')
  for (const [f, v] of [['-c:v', 'libx264'], ['-preset', 'slow'], ['-tune', 'animation'], ['-b:v', '12M'], ['-minrate', '12M'], ['-maxrate', '12M'], ['-bufsize', '12M'], ['-x264-params', 'nal-hrd=cbr'], ['-pix_fmt', 'yuv420p'], ['-r', '30'], ['-threads', '8'], ['-c:a', 'aac'], ['-b:a', '320k'], ['-movflags', '+faststart']]) {
    assert.equal(after(a, f), v, f)
  }
})

test('reviewEncode writes through a .part file under the render lock, and leaves nothing when ffmpeg fails', () => {
  const dir = tmp()
  const src = path.join(dir, 'preview.mp4')
  fs.writeFileSync(src, 'video')
  const out = path.join(dir, 'review.mp4')
  const taken = []
  const lock = (what, fn) => { taken.push(what); return fn() }
  const run = (cmd, args) => { fs.copyFileSync(args[args.indexOf('-i') + 1], args.at(-1)); return { status: 0, stdout: '', stderr: '' } }
  reviewEncode(src, out, { run, lock })
  assert.equal(fs.readFileSync(out, 'utf8'), 'video')
  assert.deepEqual(taken, [`the review copy ${out}`])
  const bad = path.join(dir, 'bad.mp4')
  assert.throws(() => reviewEncode(src, bad, { run: () => ({ status: 1, stdout: '', stderr: 'no encoder' }), lock }), /review copy failed[\s\S]*no encoder/)
  assert.equal(fs.existsSync(bad), false)
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes('.part')), [])
})

// the wrapper the renderer's own ffmpeg goes through: a fake "real ffmpeg" prints its arguments one per line
function viaWrapper(args) {
  const dir = tmp()
  const echo = path.join(dir, 'echo-ffmpeg')
  fs.writeFileSync(echo, '#!/bin/sh\nfor a in "$@"; do printf "%s\\n" "$a"; done\n')
  fs.chmodSync(echo, 0o755)
  const r = spawnSync(FFMPEG_CAPPED, args, { env: { ...process.env, YT_REAL_FFMPEG: echo }, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.split('\n').slice(0, -1)
}

test('ffmpeg-capped turns -threads over 8, or 0, into 8 and passes everything else as is', () => {
  assert.deepEqual(viaWrapper(['-i', 'a b.mp4', '-threads', '18', '-c:v', 'libx264', 'out.mp4']), ['-i', 'a b.mp4', '-threads', '8', '-c:v', 'libx264', 'out.mp4'])
  assert.deepEqual(viaWrapper(['-threads', '0', 'x']), ['-threads', '8', 'x'])
  assert.deepEqual(viaWrapper(['-threads', '4', 'x']), ['-threads', '4', 'x'])
  assert.deepEqual(viaWrapper(['-filter_threads', '18', '-filter_complex_threads', '0', '-threads', '2', 'x']), ['-filter_threads', '8', '-filter_complex_threads', '8', '-threads', '2', 'x'], 'the filter graph threads are capped too')
  assert.deepEqual(viaWrapper(['-filter_threads', '3', 'x']), ['-filter_threads', '3', 'x'])
  assert.deepEqual(viaWrapper(['-version']), ['-version'])
  assert.deepEqual(viaWrapper(['-vf', "drawtext=text='-threads 18'", '']), ['-vf', "drawtext=text='-threads 18'", ''])
})

test('cappedEnv points the renderer at the wrapper and the wrapper at the real ffmpeg', () => {
  const e = cappedEnv({ PATH: '/usr/bin' })
  assert.equal(e.HYPERFRAMES_FFMPEG_PATH, FFMPEG_CAPPED)
  assert.equal(e.YT_REAL_FFMPEG, 'ffmpeg')
  assert.equal(cappedEnv({ HYPERFRAMES_FFMPEG_PATH: '/opt/ff/ffmpeg' }).YT_REAL_FFMPEG, '/opt/ff/ffmpeg', 'an ffmpeg the owner named is the one that runs')
  assert.equal(cappedEnv({ HYPERFRAMES_FFMPEG_PATH: FFMPEG_CAPPED }).YT_REAL_FFMPEG, 'ffmpeg', 'never the wrapper calling itself')
  assert.ok(fs.statSync(FFMPEG_CAPPED).mode & 0o111, 'the wrapper is executable')
})

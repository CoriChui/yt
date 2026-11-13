import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { PREVIEW_CLOCK, writeStamp, cutStampOf } from '../../roughcut/lib/stamp.mjs'
import { builtPlan, builtPreview, builtTiles, chunk, sheetNames } from '../lib/built.mjs'
import { captionLines } from '../lib/sheet.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skip = !hasFfmpeg && 'no ffmpeg'

const raw = (n) => ({
  name: 'Try', fps: 30, width: 320, height: 180, media: { A: '/m/a.mp4' },
  beats: Array.from({ length: n }, (_, i) => ({ scene: `S${i + 1}`, label: `Beat ${i + 1}`, src: 'A', in: i * 2, dur: 2 + (i % 2), ...(i === 1 ? { speed: 2 } : {}) })),
})
const config = { timeline: { fps: 30, width: 320, height: 180 }, paths: { output: '/o' } }

test('one frame per beat, taken at the middle of the beat on the preview, labelled with the timeline start', () => {
  const plan = builtPlan(raw(3), { config, previewFile: '/o/preview/cut.mp4' })
  assert.equal(plan.length, 3)
  assert.deepEqual(plan.map((p) => p.beat), [1, 2, 3])
  // beat 1: 2 s; beat 2: 3 s at speed 2 = 1.5 s on the preview; beat 3: 2 s
  assert.deepEqual(plan.map((p) => p.t), [1, 2 + 0.75, 3.5 + 1])
  assert.deepEqual(plan.map((p) => p.time), ['0:00.0', '0:02.0', '0:03.5'], 'the timeline start of each beat')
  assert.ok(plan.every((p) => p.source === '/o/preview/cut.mp4'))
})

test('chunks of 12 beats: 30 beats make three images', () => {
  const parts = chunk(Array.from({ length: 30 }, (_, i) => i), 12)
  assert.deepEqual(parts.map((p) => p.length), [12, 12, 6])
  assert.deepEqual(sheetNames('/o/sb', 'cut', 3), ['/o/sb/cut-built-1.png', '/o/sb/cut-built-2.png', '/o/sb/cut-built-3.png'])
  assert.deepEqual(sheetNames('/o/sb', 'cut', 1), ['/o/sb/cut-built.png'])
})

test('the tile caption is just the beat number, the timeline time and the label', () => {
  const [t] = builtTiles([{ beat: 4, time: '0:12.5', image: '/x.jpg', label: 'Run' }])
  assert.equal(t.voice, '')
  assert.deepEqual(captionLines({ ...t, compact: true }, 60), ['0:12.5  beat 4  Run'])
})

test('the preview is the focus preview when there is one, else the plain one; a stale or missing one is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-built-'))
  const out = join(dir, 'out')
  mkdirSync(join(out, 'preview'), { recursive: true })
  const cfg = { paths: { output: out } }
  const cutFile = join(dir, 'cut.json')
  const r = raw(2)
  assert.match(builtPreview({ config: cfg, file: cutFile, raw: r, root: dir }).problem, /no preview/)
  const plain = join(out, 'preview', 'cut.mp4')
  writeFileSync(plain, 'x')
  assert.match(builtPreview({ config: cfg, file: cutFile, raw: r, root: dir }).problem, /no cut stamp/)
  writeStamp(plain, cutStampOf({ raw: r, file: cutFile, root: dir }), { cut: cutFile, clock: PREVIEW_CLOCK })
  assert.equal(builtPreview({ config: cfg, file: cutFile, raw: r, root: dir }).file, plain)
  const focus = join(out, 'preview', 'cut-focus.mp4')
  writeFileSync(focus, 'x')
  writeStamp(focus, 'deadbeef00000000', { cut: cutFile })
  assert.match(builtPreview({ config: cfg, file: cutFile, raw: r, root: dir }).problem, /different cut list/)
})

// the CLI on a made-up built video: 13 beats make two images
test('yt storyboard --built writes one image per 12 beats and never the approval record', { skip, timeout: 180000 }, () => {
  const root = mkdtempSync(join(tmpdir(), 'yt-built-'))
  const base = join(root, 'out')
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'built', title: 'Built try', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: base }, timeline: { fps: 10, width: 160, height: 90 } }))
  const clip = join(root, 'clip.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=10,trim=duration=30', '-pix_fmt', 'yuv420p', clip]).status, 0)
  const r = { name: 'Built try', fps: 10, width: 160, height: 90, media: { A: clip }, beats: Array.from({ length: 13 }, (_, i) => ({ scene: `S${i + 1}`, label: `Beat ${i + 1}`, src: 'A', in: i, dur: 2 })) }
  const file = join(root, 'cut.json')
  writeFileSync(file, JSON.stringify(r))
  const prev = join(base, 'built', 'preview')
  mkdirSync(prev, { recursive: true })
  const pv = join(prev, 'cut.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=10,trim=duration=26', '-pix_fmt', 'yuv420p', pv]).status, 0)
  writeStamp(pv, cutStampOf({ raw: r, file, root }), { cut: file, clock: PREVIEW_CLOCK })
  const run = spawnSync(process.execPath, [yt, 'storyboard', '--built'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  const dir = join(base, 'built', 'storyboard')
  assert.ok(existsSync(join(dir, 'cut-built-1.png')))
  assert.ok(existsSync(join(dir, 'cut-built-2.png')))
  assert.ok(!existsSync(join(dir, 'cut-built-3.png')))
  assert.match(run.stdout, /13 beats in 2 images/)
  assert.ok(!existsSync(join(root, 'paper-edit.md')), 'no paper edit from the built sheet')
  assert.ok(!readFileSync(join(root, 'video.json'), 'utf8').includes('approval'))
})

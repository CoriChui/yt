import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../lib/cut.mjs'
import { fitRect } from '../lib/focus.mjs'
import { timelineStarts } from '../lib/timeline.mjs'
import { previewLabel } from '../preview.mjs'
import { atempo } from '../lib/retime.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const roughcut = join(here, '..')
const yt = join(roughcut, '..', 'yt', 'yt.mjs')
const fake = join(here, 'fixtures', 'fake-ocr.mjs')
const { config } = loadConfig(null)
const has = bin => spawnSync(bin, ['-version']).status === 0
const files = dir => readdirSync(dir).flatMap(f => (statSync(join(dir, f)).isDirectory() ? (f === 'node_modules' ? [] : files(join(dir, f))) : [join(dir, f)]))

test('no blur word from config is written in any roughcut or motion source file', () => {
  for (const f of [...files(roughcut), ...files(join(roughcut, '..', 'motion'))].filter(f => /\.(mjs|tsx?|swift|lua)$/.test(f))) {
    const src = readFileSync(f, 'utf8')
    for (const w of config.privacy.blurWords) assert.ok(!src.includes(w), `${f} names "${w}"`)
  }
})

test('the preview label carries the timeline time', () => {
  const cut = readCut({ media: { A: '/m/a.mp4' }, beats: [{ scene: 'S01', label: 'Hook', placeholder: 3 }, { scene: 'S02', label: 'The timer', src: 'A', in: 0, dur: 2 }] })
  assert.equal(previewLabel(cut, 1, timelineStarts(cut)), 'beat 2 at 0:03.0  S02 The timer')
})

test('atempo chains filters outside 0.5..2, in one place', () => {
  assert.equal(atempo(4), 'atempo=2,atempo=2.0000')
  assert.equal(atempo(0.25), 'atempo=0.5,atempo=0.5000')
})

test('yt cut focus --plan fits the clip to the cut list frame, names the video, and places beats on the timeline', { skip: !has('ffmpeg') && 'no ffmpeg' }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'yt-focus-')))
  const clip = join(dir, 'clip.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=4', '-pix_fmt', 'yuv420p', clip]).status, 0)
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'f', title: 'F', pitch: { id: 'p' }, paths: { outputBase: join(dir, 'Movies') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ fps: 30, width: 1920, height: 1080, media: { A: clip }, beats: [
    { scene: 'S01', label: 'Hook', placeholder: 2 },
    { scene: 'S02', label: 'Timer', src: 'A', in: 0, dur: 2, fx: { zoom: true, isolate: 'match', target: 'TIMER' } },
  ] }))
  const r = spawnSync(process.execPath, [yt, 'cut', 'focus', '--plan'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_OCR_BIN: fake } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /beat 2 "Timer" at 0:02\.0 \(source A 0:00\)/)
  const list = JSON.parse(readFileSync(join(dir, 'Movies', 'f', 'focus', 'shots.json'), 'utf8'))
  assert.equal(list.video, dir)
  assert.equal(list.cut, join(dir, 'cut.json'))
  assert.deepEqual(list.shots[0].props.fit, fitRect(640, 360, 1920, 1080))
  assert.ok(!('chips' in list.shots[0].props))
})

test('yt cut focus --plan on a screen source crops the clip to the picture, puts it on the backdrop and keeps its pixels sharp', { skip: !has('ffmpeg') && 'no ffmpeg' }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'yt-screen-')))
  const clip = join(dir, 'clip.mp4')
  // a 640x360 recording whose picture is the 320x240 block at 100,40
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=4', '-pix_fmt', 'yuv420p', clip]).status, 0)
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 's', title: 'S', pitch: { id: 'p' }, paths: { outputBase: join(dir, 'Movies') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ fps: 30, width: 1920, height: 1080, media: { A: clip }, screens: { A: { crop: [100, 40, 320, 240], sharp: true } }, beats: [
    { scene: 'S02', label: 'Screen', src: 'A', in: 0, dur: 2 },
  ] }))
  const r = spawnSync(process.execPath, [yt, 'cut', 'focus', '--plan'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_OCR_BIN: fake } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const list = JSON.parse(readFileSync(join(dir, 'Movies', 's', 'focus', 'shots.json'), 'utf8'))
  const p = list.shots[0].props
  assert.equal(p.sharp, true)
  assert.equal(p.stage, true)
  // the cropped picture is 4:3 and fills the shot height (92 percent), centred
  assert.ok(Math.abs(p.fit.w / p.fit.h - 4 / 3) < 0.02, `${p.fit.w}x${p.fit.h}`)
  assert.ok(Math.abs(p.fit.h / 1080 - 0.92) < 0.02)
})

test('yt cut preview uses the slates the timeline made, so a cut with placeholders still previews', { skip: !has('ffmpeg') && 'no ffmpeg' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-preview-'))
  const clip = join(dir, 'clip.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=4', '-f', 'lavfi', '-i', 'sine=d=4', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]).status, 0)
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'p', title: 'P', pitch: { id: 'p' }, paths: { outputBase: join(dir, 'Movies') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ fps: 30, width: 320, height: 180, media: { A: clip }, beats: [{ label: 'Hook', placeholder: 1 }, { label: 'Clip', src: 'A', in: 0, dur: 2 }] }))
  const cut = (...a) => spawnSync(process.execPath, [yt, 'cut', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  const before = cut('preview')
  assert.equal(before.status, 1)
  assert.match(before.stderr, /yt cut timeline/)
  if (cut('timeline').status !== 0) return // no DTD on this machine: the timeline step has its own tests
  const r = cut('preview')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.ok(existsSync(join(dir, 'Movies', 'p', 'preview', 'cut.mp4')))
  assert.match(r.stdout, /0:03\.0/)
})

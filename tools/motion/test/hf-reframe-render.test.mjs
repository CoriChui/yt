// A real render of a portrait reframe through yt motion render: the Focus shot with the props reframePlan gives for a fixed
// 1216x2160 window of a 4K clip, at 1080x1920, is as sharp as ffmpeg cutting the same window and scaling it down. Ruling 1
// of the Shorts plan rests on this: the browser draws the recording at its final size, never a small picture blown up.
// Skipped when ffmpeg or the HyperFrames engine is missing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { reframePlan } from '../../roughcut/focus.mjs'
import { readFx } from '../../roughcut/lib/focus.mjs'
import { ssim } from '../../roughcut/lib/qa-pixels.mjs'
import { checkEngine } from '../lib/hf.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const RENDER = path.join(here, '..', 'render.mjs')
const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const engine = haveFfmpeg ? checkEngine() : { ok: false, problems: ['ffmpeg is not installed'] }
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
const ff = args => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-threads', '6', ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr) }
const frameAt = (file, t, out) => { ff(['-ss', String(t), '-i', file, '-frames:v', '1', out]); return out }
const probeSize = file => {
  const j = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', file], { encoding: 'utf8' }).stdout)
  return { width: j.streams[0].width, height: j.streams[0].height }
}

test('a reframe is as sharp as an ffmpeg crop of the same window', { skip, timeout: 600000 }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-reframe-')))
  made.push(dir)
  const clip = path.join(dir, 'clip.mp4')
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=3840x2160:r=30:d=2', '-vf', 'drawgrid=w=40:h=40:t=2:c=white@0.8,format=yuv420p', '-c:v', 'libx264', '-crf', '12', '-preset', 'veryfast', clip])
  const { config } = loadConfig(null)
  const crop = [1300, 56, 1152, 2048] // exactly 9:16, so ffmpeg's scale is as uniform as the reframe's
  const r = reframePlan({ fx: readFx({}), samples: [{ t: 0, lines: [] }], src: { w: 3840, h: 2160 }, frame: { width: 1080, height: 1920 }, beatFrame: { mode: 'crop', crop }, shorts: config.shorts })
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') }, timeline: { fps: 30, width: 1080, height: 1920 } }))
  const list = path.join(dir, 'motion.json')
  const props = { seconds: 2, video: `file:${clip}`, fit: r.fit, samples: r.samples, reframe: r.reframe, mute: true }
  fs.writeFileSync(list, JSON.stringify({ out: path.join(dir, 'out'), shots: [{ name: 'win', composition: 'Focus', engine: 'hyperframes', props }] }))
  const res = spawnSync(process.execPath, [RENDER, list, '--final'], { encoding: 'utf8' })
  assert.equal(res.status, 0, res.stderr || res.stdout)
  const out = path.join(dir, 'out', 'win.mp4')
  assert.deepEqual(probeSize(out), { width: 1080, height: 1920 })
  const ref = path.join(dir, 'ref.mp4')
  ff(['-i', clip, '-vf', `crop=${crop[2]}:${crop[3]}:${crop[0]}:${crop[1]},scale=1080:1920:flags=lanczos`, '-c:v', 'libx264', '-crf', '12', '-preset', 'veryfast', ref])
  const a = frameAt(out, 1, path.join(dir, 'a.png'))
  const b = frameAt(ref, 1, path.join(dir, 'b.png'))
  const s = ssim(a, b, { w: 540, h: 960 })
  fs.copyFileSync(a, path.join(os.tmpdir(), 'yt-reframe-render.png'))
  fs.copyFileSync(b, path.join(os.tmpdir(), 'yt-reframe-ffmpeg.png'))
  assert.ok(s >= 0.9, `the reframe is as sharp as an ffmpeg crop of the same window (ssim ${s})`)
})

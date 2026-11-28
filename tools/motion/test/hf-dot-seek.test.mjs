// Dot rig, Task 1: how a 2D page redraws on every seek. HyperFrames seeks the page's timeline with
// totalTime(t, true) (hyperframe.runtime.iife.js). The page under test draws from `t`, stepped to 12 fps, and a frame
// rendered alone (a still) must show the same step as that frame in an in-order video.
// Finding (2026-11-25, hyperframes 0.9.40, gsap 3.13.0): with no hook a lone still stays at step 0. Both a tween's
// onUpdate (the runtime fires it on a seek) and a tween on a proxy whose `t` is a setter pass. The Dot scene uses the
// setter (HOOK below): GSAP writes a tweened property on every render whether events are suppressed or not, so it does
// not lean on the runtime re-firing callbacks.
// Skipped when ffmpeg or the HyperFrames engine is missing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { page, vendor } from '../hf/_shared/stage.mjs'
import { checkEngine, renderProject, writeProject } from '../lib/hf.mjs'

const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const engine = haveFfmpeg ? checkEngine() : { ok: false, problems: ['ffmpeg is not installed'] }
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

const W = 1280, H = 720, FPS = 30, SECONDS = 1, STEP = 12, UNIT = 40

// a GSAP tween on a proxy whose `t` is a setter: GSAP writes the property on every render, events suppressed or not
export const HOOK = `const clock = {}; let now = 0;
Object.defineProperty(clock, 't', { get: () => now, set: v => { now = v; draw(v) } });
tl.to(clock, { t: ${SECONDS}, duration: ${SECONDS}, ease: 'none' }, 0);`

const script = `const bar = document.getElementById('bar');
function draw(t) { const s = Math.floor(t * ${STEP} + 1e-6); bar.style.width = (s * ${UNIT}) + 'px'; }
draw(0);
${HOOK}`

const css = '#bar{position:absolute;left:0;top:300px;height:120px;width:0;background:var(--ink)}#root{--ink:black}'

/** The bar's width in px at row 360 of a picture, or of video frame number `frame`. */
function barWidth(file, frame = null) {
  const pick = frame === null ? '' : `select=eq(n\\,${frame}),`
  const args = ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `${pick}scale=${W}:${H},crop=${W}:1:0:360`, '-pix_fmt', 'gray', '-f', 'rawvideo', '-']
  const r = spawnSync('ffmpeg', args, { maxBuffer: W + 64 })
  assert.equal(r.stdout.length, W, String(r.stderr))
  let n = 0
  while (n < W && r.stdout[n] < 128) n++
  return n
}

test('a 2D page draws the same step from a lone seek as in an in-order render', { skip, timeout: 300000 }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-dot-seek-')))
  made.push(dir)
  const ctx = { width: W, height: H, fps: FPS, seconds: SECONDS, look: { backdrop: { centre: 'white', edge: 'white' } } }
  writeProject(path.join(dir, 'p'), { 'index.html': page(ctx, { css, body: '<div id="bar"></div>', script }), ...vendor() })
  const video = path.join(dir, 'all.mp4')
  renderProject({ dir: path.join(dir, 'p'), out: video, width: W, height: H, fps: FPS, seconds: SECONDS, quality: 'draft' })
  // frames 27 and 3 alone, latest first
  for (const frame of [27, 3]) {
    const t = frame / FPS
    const want = Math.floor(t * STEP + 1e-6) * UNIT
    const still = path.join(dir, `f${frame}.png`)
    renderProject({ dir: path.join(dir, 'p'), out: still, width: W, height: H, fps: FPS, seconds: SECONDS, still: t })
    assert.ok(Math.abs(barWidth(still) - want) <= 2, `still at frame ${frame}: bar ${barWidth(still)} px, want ${want}`)
    assert.ok(Math.abs(barWidth(video, frame) - want) <= 2, `video frame ${frame}: bar ${barWidth(video, frame)} px, want ${want}`)
  }
})

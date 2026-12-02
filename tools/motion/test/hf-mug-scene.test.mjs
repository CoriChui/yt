// Mug rig, Task 5: the Mug's pose as a pure function of the shot's actions and the seek time, stepped to `step` fps,
// drawn into the parts on every seek (the setter hook Dot proved, hf-dot-seek.test.mjs). Engine tests skip without
// ffmpeg or the engine.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadChannelConfig } from '../../core/lib/project.mjs'
import { page, vendor } from '../hf/_shared/stage.mjs'
import { MOUTHS, mugMarkup } from '../hf/Mug/parts.mjs'
import { poseAt } from '../hf/Mug/pose.js'
import { build, mugPropProblems } from '../hf/Mug/scene.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { checkEngine, renderProject, writeProject } from '../lib/hf.mjs'
import { lookFor } from '../lib/shots.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const engine = haveFfmpeg ? checkEngine() : { ok: false, problems: ['ffmpeg is not installed'] }
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`
const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

const look = () => lookFor({ engine: 'hyperframes' }, 'Mug', loadChannelConfig('ai-stories').config.look.motion)
const ctxOf = (o = {}) => ({ width: 1920, height: 1080, fps: 30, seconds: 2, look: look(), media: {}, ...o })
const oneMug = (o = {}) => ({ id: 'mug', x: 960, y: 1000, size: 860, actions: [], ...o })
const opts = { step: 12, boilRate: 8 }

test('a Mug with no actions builds a page holding its parts', async () => {
  const { files } = await build({ mugs: [oneMug()] }, ctxOf())
  assert.ok(files['index.html'].includes(mugMarkup('mug')))
  assert.ok(files['vendor/mug.js'])
})

test('the pose holds still inside one step', () => {
  const m = oneMug()
  assert.deepEqual(poseAt(m, 1.03, opts), poseAt(m, 1.0, opts))
})

test('the boil is the same for the same step in two runs and changes between boil steps', () => {
  const m = oneMug()
  assert.equal(poseAt(m, 0.5, opts).boil, poseAt(m, 0.5, opts).boil)
  assert.notEqual(poseAt(m, 0.5, opts).boil, poseAt(m, 0.5 + 1 / 8, opts).boil)
})

test('with the mug up there is no mouth; lowered, the expression\'s mouth shows', () => {
  const up = poseAt(oneMug(), 0, opts)
  assert.equal(up.mouth, null)
  assert.equal(up.mugState, 'up')
  const low = poseAt(oneMug({ mug: 'lowered' }), 0, opts)
  assert.equal(low.mugState, 'lowered')
  assert.equal(low.mouth, 'deadpan')
  assert.ok(MOUTHS[low.mouth])
})

test('with no actions the Mug stands where the shot puts it', () => {
  const p = poseAt(oneMug({ x: 700, y: 1010, size: 500 }), 0, opts)
  assert.deepEqual([p.x, p.y, p.size, p.expression, p.legs], [700, 1010, 500, 'deadpan', null])
})

test('the props check refuses what the scene cannot draw, with a sentence', () => {
  assert.deepEqual(mugPropProblems({ mugs: [] }), ['needs at least one Mug (mugs: [{ id, x, y, size, actions }])'])
  const one = (o, seconds) => mugPropProblems({ mugs: [oneMug(o)] }, seconds)
  assert.match(one({ actions: [{ at: 0, do: 'jump' }] }).join(), /mugs\[0\]\.actions\[0\]: unknown move "jump"/)
  assert.match(one({ actions: [{ at: -1, do: 'jump' }] }).join(), /mugs\[0\]\.actions\[0\]: starts at -1 s, before the shot/)
  assert.match(mugPropProblems({ mugs: [oneMug(), oneMug()] }).join(), /mugs\[1\]: id "mug" is used twice/)
  assert.match(one({ x: undefined }).join(), /mugs\[0\]: needs x, y and size/)
  assert.match(one({ line: 4 }).join(), /mugs\[0\]: line must be a number from 0.2 to 3/)
  assert.match(one({ expression: 'angry' }).join(), /mugs\[0\]: unknown expression "angry"/)
  assert.match(one({ mug: 'side' }).join(), /mugs\[0\]: mug is "up" or "lowered"/)
  assert.match(mugPropProblems({ mugs: [oneMug()], backdrop: 'moon' }).join(), /unknown backdrop "moon"/)
})

test('a Mug id that would clash with another Mug\'s parts or with the page is refused', () => {
  assert.match(mugPropProblems({ mugs: [oneMug({ id: 'a' }), oneMug({ id: 'a-mug' })] }).join(), /mugs\[1\]: id "a-mug" starts with "a-", the id of another Mug/)
  for (const id of ['stage', 'grain', 'backdrop']) assert.match(mugPropProblems({ mugs: [oneMug({ id })] }).join(), new RegExp(`mugs\\[0\\]: id "${id}" is the page's own`))
})

test('the motion props check runs the Mug rules', () => {
  assert.match(sceneProblems('Mug', { mugs: [] }).join('\n'), /^Mug: needs at least one Mug/)
})

/** Raw grey pixels of a picture (or of video frame `frame`), scaled to w x h. */
function grey(file, w, h, frame = null) {
  const pick = frame === null ? '' : `select=eq(n\\,${frame}),`
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `${pick}scale=${w}:${h}`, '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { maxBuffer: w * h + 64 })
  assert.equal(r.stdout.length, w * h, String(r.stderr))
  return r.stdout
}
const meanDiff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length }

test('a frame rendered alone matches the same frame of an in-order render', { skip, timeout: 300000 }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-mug-scene-')))
  made.push(dir)
  const ctx = ctxOf({ width: 1280, height: 720 })
  writeProject(path.join(dir, 'p'), (await build({ mugs: [oneMug()] }, ctx)).files)
  const video = path.join(dir, 'all.mp4')
  renderProject({ dir: path.join(dir, 'p'), out: video, width: 1280, height: 720, fps: 30, seconds: 2, quality: 'draft' })
  const still = path.join(dir, 'f20.png')
  renderProject({ dir: path.join(dir, 'p'), out: still, width: 1280, height: 720, fps: 30, seconds: 2, still: 20 / 30 })
  const d = meanDiff(grey(still, 320, 180), grey(video, 320, 180, 20))
  assert.ok(d < 2.5, `mean grey difference ${d.toFixed(2)}`)
})

// Tolerance: the mean grey difference at 480x270 stays under 1.5 (out of 255) with the boil and grain off on both
// sides. A Mug drawn wrong (a moved eye, a missing hand) moves it well over 2.
test('the neutral pose matches the canonical drawing', { skip, timeout: 300000 }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-mug-canon-')))
  made.push(dir)
  const ctx = ctxOf({ seconds: 1 })
  writeProject(path.join(dir, 'scene'), (await build({ mugs: [oneMug()], boil: false, grain: 0 }, ctx)).files)
  const sceneStill = path.join(dir, 'scene.png')
  renderProject({ dir: path.join(dir, 'scene'), out: sceneStill, width: 1920, height: 1080, fps: 30, seconds: 1, still: 0.5 })
  const svg = fs.readFileSync(path.join(here, '../../../channels/ai-stories/mug/mug-canonical.svg'), 'utf8')
  const inner = svg.slice(svg.indexOf('<g filter'), svg.lastIndexOf('</svg>')).replace(/ filter="url\(#mug-rough\)"/, '')
  const s = 860 / 867, x = 960 - 227 * s, y = 1000 - 975 * s
  const body = `<svg width="1920" height="1080" viewBox="0 0 1920 1080" style="position:absolute;left:0;top:0"><g transform="translate(${x} ${y}) scale(${s})">${inner}</g></svg>`
  writeProject(path.join(dir, 'canon'), { 'index.html': page(ctx, { body }), ...vendor() })
  const canonStill = path.join(dir, 'canon.png')
  renderProject({ dir: path.join(dir, 'canon'), out: canonStill, width: 1920, height: 1080, fps: 30, seconds: 1, still: 0.5 })
  const d = meanDiff(grey(sceneStill, 480, 270), grey(canonStill, 480, 270))
  assert.ok(d < 1.5, `mean grey difference ${d.toFixed(2)}`)
})

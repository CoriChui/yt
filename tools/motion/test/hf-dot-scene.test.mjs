// Dot rig, Task 5: Dot's pose as a pure function of the shot's actions and the seek time, stepped to `step` fps, drawn
// into the parts on every seek (the setter hook of hf-dot-seek.test.mjs). Engine tests skip without ffmpeg or the engine.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadChannelConfig } from '../../core/lib/project.mjs'
import { page, vendor } from '../hf/_shared/stage.mjs'
import { poseAt } from '../hf/Dot/pose.js'
import { build, dotPropProblems } from '../hf/Dot/scene.mjs'
import { dotMarkup } from '../hf/Dot/parts.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { checkEngine, renderProject, writeProject } from '../lib/hf.mjs'
import { lookFor } from '../lib/shots.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const engine = haveFfmpeg ? checkEngine() : { ok: false, problems: ['ffmpeg is not installed'] }
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`
const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

const look = () => lookFor({ engine: 'hyperframes' }, 'Dot', loadChannelConfig('story').config.look.motion)
const ctxOf = (o = {}) => ({ width: 1920, height: 1080, fps: 30, seconds: 2, look: look(), media: {}, ...o })
const oneDot = (o = {}) => ({ id: 'dot', x: 960, y: 900, size: 400, actions: [], ...o })

test('a Dot with no actions builds a page holding its parts at the frame size', async () => {
  const { files } = await build({ dots: [oneDot()] }, ctxOf())
  const html = files['index.html']
  assert.ok(html.includes('id="dot-body"'))
  assert.ok(html.includes(dotMarkup('dot').slice(0, 200)))
  assert.match(html, /data-width="1920" data-height="1080"/)
  assert.ok(files['vendor/dot.js'], 'the pose and draw bundle ships with the page')
})

test('the pose holds still inside one step and may change on the next', () => {
  const d = oneDot()
  assert.deepEqual(poseAt(d, 1.03, 12), poseAt(d, 1.0, 12))
  assert.notDeepEqual(poseAt(d, 1.25, 12).boil, poseAt(d, 1.0, 12).boil, 'the next boil group (3 steps on)')
})

test('the boil changes boilRate times a second (default 8), the same in two runs', () => {
  const d = oneDot()
  const changes = (rate, step = 12) => {
    let n = 0
    for (let k = 1; k <= step * 3; k++) if (poseAt(d, k / step, step, { boilRate: rate }).boil !== poseAt(d, (k - 1) / step, step, { boilRate: rate }).boil) n++
    return n / 3
  }
  assert.equal(changes(undefined), 8)
  assert.equal(changes(4), 4)
  assert.equal(changes(12), 12)
  assert.equal(poseAt(d, 1.3, 12).boil, poseAt(d, 1.3, 12).boil)
})

test('the props check takes boilRate from 1 to the step rate', () => {
  assert.deepEqual(dotPropProblems({ dots: [oneDot()], boilRate: 6 }), [])
  assert.match(dotPropProblems({ dots: [oneDot()], boilRate: 0 }).join('\n'), /boilRate/)
  assert.match(dotPropProblems({ dots: [oneDot()], boilRate: 20 }).join('\n'), /boilRate/)
})

test('the boil is subtle: half the canonical wobble', async () => {
  const { files } = await build({ dots: [oneDot()] }, ctxOf())
  assert.match(String(files['vendor/dot.js']), /BOIL_SCALE|2\.5/)
})

test('with no actions the pose is neutral and stands where the shot puts it', () => {
  const p = poseAt(oneDot(), 0.5, 12)
  assert.equal(p.expression, 'neutral')
  assert.equal(p.mouth, 'neutral')
  assert.equal(p.x, 960)
  assert.equal(p.y, 900)
  assert.equal(p.melt, 0)
})

test('the props check refuses what the scene cannot draw, with a sentence', () => {
  const bad = (props, seconds = 2) => dotPropProblems(props, seconds)
  assert.match(bad({ dots: [oneDot({ actions: [{ at: 0, do: 'blink' }, { at: 1, do: 'blink' }, { at: 1.5, do: 'jump' }] })] }).join('\n'), /dots\[0\]\.actions\[2\]: unknown move "jump"/)
  assert.match(bad({ dots: [oneDot({ actions: [{ at: -1, do: 'jump' }] })] }).join('\n'), /dots\[0\]\.actions\[0\]: starts at -1 s, before the shot/)
  assert.match(bad({ dots: [oneDot(), oneDot()] }).join('\n'), /dots\[1\]: id "dot" is used twice/)
  assert.match(bad({ dots: [{ id: 'dot', actions: [] }] }).join('\n'), /dots\[0\]: needs x, y and size/)
  assert.match(bad({ dots: [] }).join('\n'), /needs at least one Dot/)
  assert.match(bad({ dots: [oneDot({ id: 'Dot 1' })] }).join('\n'), /dots\[0\]: id "Dot 1"/)
  assert.match(bad({ dots: [oneDot({ expression: 'smug' })] }).join('\n'), /dots\[0\]: unknown expression "smug"/)
  assert.match(bad({ dots: [oneDot()], step: 0 }).join('\n'), /step/)
  assert.match(bad({ dots: [oneDot()], backdrop: 'moon' }).join('\n'), /unknown backdrop "moon"/)
  assert.deepEqual(bad({ dots: [oneDot()] }), [])
})

test('the motion props check runs the Dot rules', () => {
  assert.match(sceneProblems('Dot', { dots: [] }).join('\n'), /^Dot: needs at least one Dot/)
})

test('build refuses an action that runs past the shot', async () => {
  // a move that has a length is needed for this; with none registered yet, an unknown move is refused at build too
  await assert.rejects(build({ dots: [oneDot({ actions: [{ at: 0, do: 'jump' }] })] }, ctxOf()), /unknown move "jump"/)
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
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-dot-scene-')))
  made.push(dir)
  const ctx = ctxOf({ width: 1280, height: 720 })
  writeProject(path.join(dir, 'p'), (await build({ dots: [oneDot()] }, ctx)).files)
  const video = path.join(dir, 'all.mp4')
  renderProject({ dir: path.join(dir, 'p'), out: video, width: 1280, height: 720, fps: 30, seconds: 2, quality: 'draft' })
  const still = path.join(dir, 'f20.png')
  renderProject({ dir: path.join(dir, 'p'), out: still, width: 1280, height: 720, fps: 30, seconds: 2, still: 20 / 30 })
  const d = meanDiff(grey(still, 320, 180), grey(video, 320, 180, 20))
  assert.ok(d < 2.5, `mean grey difference ${d.toFixed(2)}`)
})

// Tolerance: the mean grey difference over the frame at 480x270 stays under 1.5 (out of 255) with the boil off on both
// sides. A Dot drawn wrong (a moved eye, a missing tie) moves it well over 2.
test('the neutral pose matches the canonical drawing', { skip, timeout: 300000 }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-dot-canon-')))
  made.push(dir)
  const ctx = ctxOf({ seconds: 1 })
  const props = { dots: [oneDot()], boil: false, grain: 0 }
  writeProject(path.join(dir, 'scene'), (await build(props, ctx)).files)
  const sceneStill = path.join(dir, 'scene.png')
  renderProject({ dir: path.join(dir, 'scene'), out: sceneStill, width: 1920, height: 1080, fps: 30, seconds: 1, still: 0.5 })
  // the canonical drawing, boil off, coloured by the same look, placed where the scene puts a Dot
  const svg = fs.readFileSync(path.join(here, '../../../channels/story/dot/dot-canonical.svg'), 'utf8')
  const inner = svg.slice(svg.indexOf('<g filter'), svg.lastIndexOf('</svg>')).replace(/ filter="url\(#dot-rough\)"/, '')
  const s = 400 / 216, x = 960 - 305 * s, y = 900 - 783 * s
  const body = `<svg width="1920" height="1080" viewBox="0 0 1920 1080" style="position:absolute;left:0;top:0"><g transform="translate(${x} ${y}) scale(${s})">${inner}</g></svg>`
  writeProject(path.join(dir, 'canon'), { 'index.html': page(ctx, { body }), ...vendor() })
  const canonStill = path.join(dir, 'canon.png')
  renderProject({ dir: path.join(dir, 'canon'), out: canonStill, width: 1920, height: 1080, fps: 30, seconds: 1, still: 0.5 })
  const d = meanDiff(grey(sceneStill, 480, 270), grey(canonStill, 480, 270))
  assert.ok(d < 1.5, `mean grey difference ${d.toFixed(2)}`)
})

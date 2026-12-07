import { test } from 'node:test'
import assert from 'node:assert/strict'

import { loadConfig } from '../../core/lib/project.mjs'
import { anchorOf, bandBox, cropProblems, fitProblems, fillFit, followPath, panCams, placeWindow, toClip, upscaleOf, viewBoxes, windowSize } from '../lib/reframe.mjs'

const look = loadConfig(null).config.shorts
const F = { width: 1080, height: 1920 }
const SRC = { w: 3840, h: 2160 }

test('a 4K recording fills the frame from a 1215x2160 window, shown at 0.89x', () => {
  const s = windowSize(SRC, { w: 1080, h: 1920 }, { minTextPx: 36, upscaleWarn: 1.25 })
  assert.equal(Math.round(s.w), 1215)
  assert.equal(s.h, 2160)
  assert.equal(+upscaleOf({ w: s.w }, { w: 1080 }).toFixed(3), 0.889)
})

test('a 1080p recording needs 1.78x to fill the frame', () => {
  const s = windowSize({ w: 1920, h: 1080 }, { w: 1080, h: 1920 }, { minTextPx: 36, upscaleWarn: 1.25 })
  assert.equal(+(1080 / s.w).toFixed(2), 1.78)
})

test('small text narrows the window until it reaches 36 px, never past 1.25x', () => {
  assert.equal(+windowSize(SRC, { w: 1080, h: 1920 }, { textPx: 30, minTextPx: 36, upscaleWarn: 1.25 }).k.toFixed(2), 1.2)
  assert.equal(windowSize(SRC, { w: 1080, h: 1920 }, { textPx: 10, minTextPx: 36, upscaleWarn: 1.25 }).k, 1.25)
  assert.equal(+windowSize(SRC, { w: 1080, h: 1920 }, { zoom: 1.5, minTextPx: 36, upscaleWarn: 1.25 }).k.toFixed(3), 1.333)
  // big text keeps the largest window
  assert.equal(+windowSize(SRC, { w: 1080, h: 1920 }, { textPx: 60, minTextPx: 36, upscaleWarn: 1.25 }).k.toFixed(3), 0.889)
})

test('the full frame anchors on the safe box centre, a panel on its middle', () => {
  const a = anchorOf('full', { w: 1080, h: 1920 }, look.safeBox)
  assert.equal(+a.ax.toFixed(3), 0.441)
  assert.equal(+a.ay.toFixed(3), 0.401)
  assert.deepEqual(anchorOf('top', { w: 1080, h: 958 }, look.safeBox), { ax: 0.5, ay: 0.5 })
})

test('placeWindow puts the centre at the anchor and clamps inside the recording', () => {
  const w = placeWindow({ w: 1215, h: 2160 }, { x: 1860, y: 1015 }, { ax: 0.5, ay: 0.5 }, SRC)
  assert.deepEqual([Math.round(w.x), w.y, Math.round(w.w), w.h], [1253, 0, 1215, 2160])
  assert.equal(placeWindow({ w: 1215, h: 2160 }, { x: 10, y: 0 }, { ax: 0.5, ay: 0.5 }, SRC).x, 0)
})

const t = (x) => ({ x, y: 1000, w: 120, h: 30 })
const size = { w: 1215, h: 2160 }
const opts = { anchor: { ax: 0.441, ay: 0.401 }, deadZone: look.reframe.deadZone }

test('follow holds inside the dead zone and moves once when the target leaves it', () => {
  const p = followPath([{ t: 0, target: t(1800) }, { t: 0.5, target: t(1830) }, { t: 1, target: t(2600) }], SRC, size, opts)
  assert.deepEqual(p.map(x => x.move), [false, false, true])
  assert.equal(p[0].win.x, p[1].win.x)
  assert.ok(p.every(x => x.found))
})

test('a sample with no target keeps the window; one before the first find takes the first window', () => {
  const p = followPath([{ t: 0, target: null }, { t: 0.5, target: t(1800) }, { t: 1, target: null }], SRC, size, opts)
  assert.deepEqual(p.map(x => [x.win.x, x.move, x.found]), [[p[1].win.x, false, false], [p[1].win.x, false, true], [p[1].win.x, false, false]])
})

test('a target never found holds a centred window and says so; one at the edge clamps', () => {
  const none = followPath([{ t: 0, target: null }, { t: 1, target: null }], SRC, size, opts)
  assert.ok(none.every(x => x.found === false && x.move === false))
  assert.equal(none[0].win.x, (3840 - 1215) / 2)
  const edge = followPath([{ t: 0, target: { x: 3800, y: 1000, w: 40, h: 30 } }], SRC, size, opts)
  assert.equal(edge[0].win.x, 3840 - 1215)
})

test('fillFit and panCams lay the recording so the window fills the box and only pan', () => {
  const win = { x: 1300, y: 0, w: 1215, h: 2160 }
  const fit = fillFit(SRC, win, { x: 0, y: 0, w: 1080, h: 1920 })
  assert.equal(Math.round(fit.x), -1156)
  assert.equal(Math.round(fit.w), 3413)
  const cams = panCams([{ win }, { win: { ...win, x: 1400 } }], 1080 / 1215)
  assert.deepEqual(cams.map(c => c.s), [1, 1])
  assert.equal(Math.round(cams[1].tx), -89)
  assert.equal(cams[0].tx, 0)
})

test('stack boxes split the frame at the config split with the rule between', () => {
  const v = viewBoxes(F, 'stack', look.look)
  assert.deepEqual([v.top.h, v.rule.y, v.rule.h, v.bottom.y, v.bottom.h], [958, 958, 4, 962, 958])
  assert.deepEqual(viewBoxes(F, 'follow', look.look), { full: { x: 0, y: 0, w: 1080, h: 1920 } })
})

test('crop problems: aspect and bounds', () => {
  const box = { w: 1080, h: 1920 }
  assert.match(cropProblems([0, 0, 1000, 1000], SRC, box).join('\n'), /crop 1000x1000 is 1:1, the view is 0\.5625:1 \(1080x1920\); fix the rect/)
  assert.match(cropProblems([3000, 0, 1216, 2160], SRC, box).join('\n'), /crop \[3000, 0, 1216, 2160\] runs outside the recording \(3840x2160\)/)
  assert.deepEqual(cropProblems([1300, 0, 1216, 2160], SRC, box), [])
  assert.deepEqual(cropProblems([3000, 0, 1216, 2160], null, box), [])
})

test('recording pixels become clip pixels under a screens crop', () => {
  assert.deepEqual(toClip({ x: 500, y: 300, w: 10, h: 10 }, [400, 200, 800, 600]), { x: 100, y: 100, w: 10, h: 10 })
  assert.deepEqual(toClip({ x: 5, y: 3, w: 10, h: 10 }, null), { x: 5, y: 3, w: 10, h: 10 })
})

test('a window a hair off the view aspect covers the box, centred, with no sliver of backdrop', () => {
  const box = { x: 0, y: 0, w: 1080, h: 1920 }
  const win = { x: 1300, y: 0, w: 1216, h: 2160 }
  const fit = fillFit(SRC, win, box)
  const k = fit.w / SRC.w
  assert.ok(fit.y + win.y * k <= 0 && fit.y + (win.y + win.h) * k >= 1920)
  assert.ok(fit.x + win.x * k <= 0 && fit.x + (win.x + win.w) * k >= 1080)
  assert.equal(+upscaleOf(win, box).toFixed(4), 0.8889)
})

test('a fit window is a band: full width, centred, even height', () => {
  assert.deepEqual(bandBox([0, 0, 3840, 2160], F), { x: 0, y: 656, w: 1080, h: 608 })
  assert.deepEqual(bandBox([0, 0, 2160, 2160], F), { x: 0, y: 420, w: 1080, h: 1080 })
  const b = bandBox([100, 0, 3240, 2160], F)
  assert.equal(b.h, 720)
  assert.equal(b.y + b.h / 2, 960)
})

test('a fit window must be wider than the frame, even-sized and inside the recording', () => {
  assert.deepEqual(fitProblems([0, 0, 3840, 2160], SRC, F), [])
  assert.match(fitProblems([0, 0, 1216, 2160], SRC, F).join(), /not clearly wider.*use mode crop/)
  assert.match(fitProblems([0, 0, 3841, 2160], null, F).join(), /must be even/)
  assert.match(fitProblems([100, 0, 3840, 2160], SRC, F).join(), /runs outside the recording/)
  assert.deepEqual(fitProblems([100, 0, 3840, 2160], null, F), [])
})

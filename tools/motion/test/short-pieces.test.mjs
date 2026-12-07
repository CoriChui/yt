import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { coverRect, heroBox, heroFilter, pixelScale } from '../lib/short-hero.mjs'
import { frameOf, steps } from '../lib/short-time.mjs'
import { counterHtml } from '../hf/_shorts/counter.mjs'
import { depthAttrs } from '../hf/_shorts/depth.mjs'
import { styleProblems } from '../lib/short-style.mjs'
import { heroHtml } from '../hf/_shorts/hero.mjs'
import { spineHtml } from '../hf/_shorts/spine.mjs'
import { standInHtml } from '../hf/_shorts/standin.mjs'
import { framed, frameLists, stateAt } from './helpers/frames.mjs'
import { plainStyle, steppedStyle } from './helpers/styles.mjs'

const defaults = JSON.parse(fs.readFileSync(new URL('../../../config/defaults.json', import.meta.url), 'utf8'))
const kit = defaults.shorts.kit
const safe = defaults.shorts.safeBox
const ctxOf = (style, more = {}) => ({ style, kit, safe, fps: 30, seed: 1, ...more })
const noLiterals = (html) => assert.doesNotMatch(html, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/)

test('coverRect fills the box from inside the picture, keeping the box aspect, centred on the focus', () => {
  const r = coverRect({ w: 3840, h: 2160 }, { w: 818, h: 700 })
  assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 3840 && r.y + r.h <= 2160)
  assert.ok(Math.abs(r.w / r.h - 818 / 700) / (818 / 700) < 0.01)
  assert.equal(r.h, 2160)
  assert.ok(Math.abs(r.x + r.w / 2 - 1920) <= 1)
  const edge = coverRect({ w: 3840, h: 2160 }, { w: 818, h: 700 }, { x: 3800, y: 100 })
  assert.equal(edge.x + edge.w, 3840, 'a focus near the edge stops at the edge')
})

test('pixelScale is the biggest whole number that fits, and a scale that is not whole is refused', () => {
  assert.equal(pixelScale({ w: 256, h: 240 }, { w: 818, h: 700 }), 2)
  assert.throws(() => pixelScale({ w: 256, h: 240 }, { w: 818, h: 700 }, 1.5), /pixel picture scales by whole numbers; 1\.5 is not one/)
  assert.throws(() => pixelScale({ w: 256, h: 240 }, { w: 200, h: 200 }), /256x240 does not fit 200x200 at 1x/)
})

test('heroFilter crops then scales (lanczos, or neighbour for pixels), and dims or inverts a bright page', () => {
  const src = { w: 3840, h: 2160 }
  const box = { w: 818, h: 700 }
  assert.match(heroFilter({}, src, box), /^crop=\d+:2160:\d+:0,scale=818:700:flags=lanczos$/)
  assert.match(heroFilter({ page: 'invert' }, src, box), /,negate,hue=h=180$/)
  assert.match(heroFilter({ page: 'dim' }, src, box), /,eq=brightness=-0\.\d+$/)
  assert.equal(heroFilter({ sharp: true }, { w: 256, h: 240 }, box), 'crop=256:240:0:0,scale=512:480:flags=neighbor')
})

test('heroBox: a full hero fills the frame; an under hero is the column from the panel top to the safe box bottom', () => {
  assert.deepEqual(heroBox('full', kit, safe), { x: 0, y: 0, w: 1080, h: 1920 })
  assert.deepEqual(heroBox('under', kit, safe), { x: 68, y: 470, w: 818, h: 780 })
})

test('heroHtml is a canvas clip of the prepared frames, shown from at to until', () => {
  const html = heroHtml({ id: 'b3', box: { x: 68, y: 470, w: 818, h: 780 }, at: 2, until: 5 }, ctxOf(plainStyle(), { heroes: { b3: { count: 90, sharp: true } } }))
  assert.match(html, /<canvas data-clip data-dir="\.\/_assets\/heroes\/b3" data-fps="30" data-count="90" data-start="2" width="818" height="780"/)
  assert.match(html, /image-rendering:pixelated/)
  const [vis] = frameLists(html)
  assert.equal(stateAt(vis, 59).display, 'none')
  assert.equal(stateAt(vis, 60).display, 'block')
  assert.equal(stateAt(vis, 150).display, 'none')
  assert.throws(() => heroHtml({ id: 'nope', box: { x: 0, y: 0, w: 10, h: 10 }, at: 0, until: 1 }, ctxOf(plainStyle(), { heroes: {} })), /hero "nope" has no prepared frames/)
})

test('counterHtml: 0 at its start frame, 42 at its end frame, the trace growing on the same frames, then the punch', () => {
  const st = steppedStyle()
  const data = [0, 3, 9, 20, 31, 42]
  const html = counterHtml({ to: 42, at: 1, sec: 2, fill: 'trace', data, until: 5 }, ctxOf(st))
  noLiterals(html)
  const els = framed(html)
  const values = els.filter((e) => /^\d+$/.test(e.text))
  const shown = (k) => values.filter((e) => stateAt(e.frames, k).display === 'block').map((e) => e.text)
  assert.deepEqual(shown(frameOf(1)), ['0'])
  assert.deepEqual(shown(frameOf(3)), ['42'])
  assert.deepEqual(shown(frameOf(4.9)), ['42'])
  const trace = els.find((e) => e.frames.some(([, p]) => 'width' in p))
  const changes = values.map((e) => e.frames.find(([, p]) => p.display === 'block')[0]).sort((a, b) => a - b)
  const grows = trace.frames.filter(([, p]) => 'width' in p).map(([f]) => f).filter((f) => f > 0)
  assert.deepEqual(grows, changes.filter((f) => f > frameOf(1)))
  assert.equal(stateAt(trace.frames, frameOf(3)).width, 818)
  const punch = frameLists(html).find((l) => l.some(([, p]) => 'scale' in p))
  const p = steps(3, st.motion.punch.length, { clockFps: st.motion.clockFps })
  assert.deepEqual(punch.slice(1), st.motion.punch.map((s, i) => [p[i] + 1, { scale: s }]))
  assert.throws(() => counterHtml({ to: 42, at: 1, sec: 2, fill: 'trace', data: [0, 41], until: 5 }, ctxOf(st)), /the counter's data ends at 41, not 42/)
  assert.throws(() => counterHtml({ to: 42, at: 1, fill: 'pie', until: 5 }, ctxOf(st)), /fill "pie" is not one of trace, bar, grid, checks/)
})

test('counterHtml runs over the style counterSec when no length is given; a bar fills on the same clock', () => {
  const pl = plainStyle()
  const html = counterHtml({ to: 7, at: 0, fill: 'bar', until: 4 }, ctxOf(pl))
  const values = framed(html).filter((e) => /^\d+$/.test(e.text))
  const seven = values.find((e) => e.text === '7')
  assert.equal(seven.frames.find(([, p]) => p.display === 'block')[0], frameOf(pl.motion.counterSec))
})

test('spineHtml draws one cell a step; a cell fills when its step ends and stays filled', () => {
  const st = steppedStyle()
  const html = spineHtml({ steps: [2, 4, 6], current: 0, at: 0 }, ctxOf(st))
  noLiterals(html)
  const fills = framed(html).filter((e) => e.frames.some(([, p]) => 'width' in p))
  assert.equal(fills.length, 3)
  assert.equal(stateAt(fills[0].frames, frameOf(2) - 1).width, '0%')
  assert.equal(stateAt(fills[0].frames, frameOf(3)).width, '100%')
  assert.equal(stateAt(fills[0].frames, frameOf(5)).width, '100%', 'step 1 stays filled after step 2 starts')
  assert.equal(stateAt(fills[1].frames, frameOf(3)).width, '0%')
  assert.ok(html.includes(`top:${kit.spine.y}px`))
  const later = spineHtml({ steps: [2, 4, 6], current: 1, at: 3 }, ctxOf(st))
  const f2 = framed(later).filter((e) => e.frames.some(([, p]) => 'width' in p))
  assert.equal(stateAt(f2[0].frames, 0).width, '100%', 'a step done before the Short began starts filled')
})

test('depthAttrs moves the old picture out from the cause point and the new one in, over depthSec; no cause, no move', () => {
  const pl = plainStyle()
  const d = depthAttrs({ from: 'b2', to: 'b3', cause: { x: 420, y: 600 }, at: 1 }, ctxOf(pl))
  assert.match(d.out, /transform-origin:420px 600px/)
  const outF = frameLists(d.out)[0]
  const inF = frameLists(d.in)[0]
  const end = frameOf(1 + pl.motion.depthSec)
  assert.equal(outF.at(-1)[0], end)
  assert.equal(outF.at(-1)[1].opacity, 0)
  assert.deepEqual(inF.at(-1), [end, { scale: 1, opacity: 1 }])
  assert.throws(() => depthAttrs({ from: 'b2', to: 'b3', at: 1 }, ctxOf(pl)), /a depth move needs a cause/)
})

test('standInHtml holds a heading that says illustration, and at most standInMaxSec', () => {
  const pl = plainStyle()
  const html = standInHtml({ heading: 'Illustration: the save file', at: 1, until: 4 }, ctxOf(pl))
  noLiterals(html)
  assert.match(html, /Illustration: the save file/)
  assert.throws(() => standInHtml({ heading: 'the save file', at: 1, until: 3 }, ctxOf(pl)), /a stand-in's heading says "illustration"/)
  assert.throws(() => standInHtml({ heading: 'illustration', at: 1, until: 6 }, ctxOf(pl)), /a stand-in holds at most 4 s; this one holds 5 s/)
})

test('counterHtml: a typePlate makes each shown value its own plate with tabular digits; none without it', () => {
  const st = { ...plainStyle(), typePlate: { opacity: 0.85, padX: 24, padY: 8, radius: 8 } }
  const off = counterHtml({ to: 42, at: 1, sec: 2, until: 5 }, ctxOf(plainStyle()))
  const on = counterHtml({ to: 42, at: 1, sec: 2, until: 5 }, ctxOf(st))
  assert.ok(!off.includes('border-radius'))
  const tail = /;width:max-content;padding:8px 24px;margin:-8px -24px;background:rgba\(16, 20, 24, 0\.85\);border-radius:8px;font-variant-numeric:tabular-nums/g
  assert.ok(on.match(tail).length > 10)
  assert.equal(on.replace(tail, ''), off)
})

test('shorts.style.grade filters the hero canvas only; no grade means no filter; out-of-range is refused', () => {
  const box = { x: 68, y: 470, w: 818, h: 780 }
  const heroes = { b3: { count: 90 } }
  const plain = heroHtml({ id: 'b3', box, at: 0, until: 1 }, ctxOf(plainStyle(), { heroes }))
  assert.doesNotMatch(plain, /filter/)
  const graded = heroHtml({ id: 'b3', box, at: 0, until: 1 }, ctxOf({ ...plainStyle(), grade: { contrast: 1.1, saturation: 1.18 } }, { heroes }))
  assert.match(graded, /<canvas [^>]*style="[^"]*;filter:contrast\(1\.1\) saturate\(1\.18\)"><\/canvas>/)
  assert.equal(graded.match(/filter/g).length, 1, 'only the canvas carries the filter')
  assert.doesNotMatch(heroHtml({ id: 'b3', box, at: 0, until: 1 }, ctxOf({ ...plainStyle(), grade: {} }, { heroes })), /filter/)
  assert.deepEqual(styleProblems({ ...plainStyle(), grade: { contrast: 1.1 } }), [])
  assert.ok(styleProblems({ ...plainStyle(), grade: { contrast: 1.5 } }).length > 0)
  assert.ok(styleProblems({ ...plainStyle(), grade: { saturation: 0.5 } }).length > 0)
  assert.ok(styleProblems({ ...plainStyle(), grade: { hue: 1 } }).length > 0)
})

test('coverRect cuts a centred band out of a full vertical render', () => {
  assert.deepEqual(coverRect({ w: 1080, h: 1920 }, { x: 0, y: 656, w: 1080, h: 608 }), { x: 0, y: 656, w: 1080, h: 608 })
  assert.deepEqual(coverRect({ w: 540, h: 960 }, { x: 0, y: 656, w: 1080, h: 608 }), { x: 0, y: 328, w: 540, h: 304 })
})

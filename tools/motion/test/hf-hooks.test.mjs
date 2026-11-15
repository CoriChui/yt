// The generic hooks stage 3 adds to the shared stage: data-tween, data-frames, the clip canvas, frame-pixel layers,
// picture loading, paper colours and the flat surface with children.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { schedule } from '../hf/_shared/kit-browser.mjs'
import { pictureInfo } from '../hf/_shared/clip.mjs'
import { kitPage, surfaceHtml } from '../hf/_shared/kit.mjs'
import { cssVars, lookOf, lookProblems } from '../hf/_shared/look.mjs'
import { EASE, cubicBezier } from '../lib/kit/ease.mjs'
import { TOKENS } from '../lib/kit/tokens.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { fakeRoot, hfFrames, parseDom } from './helpers/hf-frames.mjs'
import { enterAttrs } from '../hf/_shared/kit.mjs'
import { sceneProps } from './helpers/reveal-parity.mjs'

const { config } = loadConfig(null)
const hfLook = { ...config.look.motion, ...config.look.motion.hf }
const ctx = (o = {}) => ({ width: 1920, height: 1080, fps: 30, seconds: 3, look: sceneProps({}, { seconds: 3 }).theme, ...o })
const tag = (attr, text = 'x') => `<div ${attr}>${text}</div>`
const j = v => JSON.stringify(v).replace(/"/g, '&quot;')

function fakeTl() {
  const calls = []
  return { calls, fromTo(t, f, to, at) { calls.push({ m: 'fromTo', t, f, to, at }) }, set(t, to, at) { calls.push({ m: 'set', t, to, at }) } }
}
const plan = html => {
  const els = parseDom(html)
  const tl = fakeTl()
  schedule(tl, fakeRoot(els), TOKENS, { fps: 30, seconds: 3 })
  return tl.calls
}

test('data-tween schedules each tween and set with its ease and time', () => {
  const spec = [{ at: 1, dur: 0.5, ease: 'out', from: { scale: 1 }, to: { scale: 2 } }, { at: 2, set: { opacity: 1 } }, { at: 0, dur: 1, ease: 'reveal', from: { strokeDashoffset: 9 }, to: { strokeDashoffset: 0 } }]
  const calls = plan(tag(`data-tween="${j(spec)}"`))
  const byAt = Object.fromEntries(calls.map(c => [c.at, c]))
  assert.equal(calls.length, 3)
  assert.deepEqual([byAt[1].m, byAt[1].f, byAt[1].to.scale, byAt[1].to.duration, byAt[1].to.ease], ['fromTo', { scale: 1 }, 2, 0.5, EASE.out])
  assert.deepEqual([byAt[2].m, byAt[2].to], ['set', { opacity: 1 }])
  const r = byAt[0].to.ease
  const want = cubicBezier(0.16, 1, 0.3, 1)
  for (const x of [0, 0.1, 0.5, 0.9, 1]) assert.ok(Math.abs(r(x) - want(x)) < 1e-9)
})

test('data-tween stops with a sentence on bad JSON, an unknown ease or a tween with no duration', () => {
  assert.throws(() => plan(tag('data-tween="nope"')), /data-tween: not a JSON list/)
  assert.throws(() => plan(tag(`data-tween="${j([{ at: 0, dur: 1, ease: 'bounce', from: {}, to: {} }])}"`)), /data-tween ease "bounce": one of/)
  assert.throws(() => plan(tag(`data-tween="${j([{ at: 0, from: { x: 0 }, to: { x: 1 } }])}"`)), /data-tween needs at and dur/)
})

test('data-frames sets the changed props half a frame before each frame', () => {
  const calls = plan(tag(`data-frames="${j([[0, { x: 0, y: 5 }], [3, { x: 10 }]])}"`))
  assert.deepEqual(calls.map(c => [c.m, c.to, c.at]), [['set', { x: 0, y: 5, immediateRender: true }, 0], ['set', { x: 10 }, 2.5 / 30]])
})

test('with real GSAP, frames and tweens read back per frame, whatever the seek', async () => {
  const html = tag(`data-frames="${j([[0, { x: 1 }], [3, { x: 10 }], [6, { x: 20 }]])}" data-tween="${j([{ at: 0.1, dur: 0.2, ease: 'linear', from: { scaleX: 0 }, to: { scaleX: 1 } }])}"`)
  const rows = await hfFrames(html, { tokens: TOKENS, fps: 30, seconds: 0.4 }, els => [els[0].x, els[0].scaleX])
  assert.deepEqual(rows.map(r => r[0]), [1, 1, 1, 10, 10, 10, 20, 20, 20, 20, 20, 20].slice(0, 12))
  assert.ok(Math.abs(rows[9][1] - 1) < 1e-9, 'done at 0.3 s')
  assert.ok(rows[4][1] > rows[3][1])
})

test('kitPage puts layers under the design box, in frame pixels, and waits for every picture', () => {
  const html = kitPage(ctx(), { layers: '<img id="pic" src="./_assets/a.png">', body: '<p>x</p>' })
  assert.ok(html.indexOf('id="pic"') < html.indexOf('<div id="design"'))
  assert.match(html, /document\.images/)
  assert.match(html, /did not load/)
  assert.match(html, /YtKit\.clips/)
})

test('the look writes the paper colours and names a bad one', () => {
  const look = lookOf({ ...hfLook, paper: { sheet: '#f4f0e6', ink: '#1d1c1a', graphite: '#8a857a', rule: '#ddd6c6' } })
  const css = cssVars(look)
  for (const [k, v] of [['sheet', '#f4f0e6'], ['ink', '#1d1c1a'], ['graphite', '#8a857a'], ['rule', '#ddd6c6']]) assert.ok(css.includes(`--paper-${k}:${v}`), k)
  assert.ok(lookProblems({ ...hfLook, paper: { sheet: 'cream', ink: '#1d1c1a', graphite: '#8a857a', rule: '#ddd6c6' } }).some(p => /look\.motion\.paper\.sheet "cream"/.test(p)))
  assert.ok(!cssVars(lookOf(hfLook)).includes('--paper-') || hfLook.paper)
})

test('a flat surface keeps its box with children, attributes, an overflow and a dashed accent edge', () => {
  const flat = { ...hfLook, light: null, glow: null, shadow: null }
  const html = surfaceHtml({ x: 10, y: 20, w: 300, h: 200 }, { look: flat, radius: 24, inner: '<b>hi</b>', attrs: 'data-frames="x"', overflow: 'hidden', dashed: true, extraStyle: ['rotate:2deg'] })
  const [s] = parseDom(html)
  for (const frag of ['left:10px', 'top:20px', 'width:300px', 'height:200px', 'overflow:hidden', 'rotate:2deg', 'border:2.5px dashed var(--c-accent)', 'rgb(from var(--c-accent) r g b / 0.1)']) assert.ok(html.includes(frag), frag)
  assert.ok(html.includes('<b>hi</b></div>'))
  assert.equal(s.dataset.frames, 'x')
})

test('pictureInfo reads a picture size and names a file that is not one', () => {
  assert.throws(() => pictureInfo('/nonexistent/none.png'), /none\.png is not a picture ffprobe can read/)
})

test('with real GSAP, a start before 0 means already under way at frame 0, and nothing else moves', async () => {
  const el = (cls, attr, text = 'x') => `<div class="${cls}" ${attr}>${text}</div>`
  const html = [
    el('a', enterAttrs({ at: -0.5, dy: 30 })),
    el('b', enterAttrs({ at: -0.1, dy: 30 })),
    el('c', enterAttrs({ at: 1, dy: 30 })),
    '<span class="w" data-at="-0.15">x</span>',
    '<span data-show-at="-2">y</span>',
    '<span data-lit-at="-1" data-lit="--h-quote">z</span>',
    '<span data-fade-at="-0.1">f</span>',
    `<div data-tween="${j([{ at: -0.5, dur: 1, ease: 'linear', from: { x: 0 }, to: { x: 100 } }, { at: -3, dur: 1, ease: 'linear', from: { y: 0 }, to: { y: 7 } }])}"></div>`,
  ].join('')
  const rows = await hfFrames(html, { tokens: TOKENS, fps: 30, seconds: 3 }, els => els.map(e => ({ o: e.opacity, y: e.y, x: e.x, color: e.color })))
  const [a, b, c, w, show, lit, fade, tw] = rows[0].map((_, i) => i)
  const at = f => rows[f]
  assert.equal(at(0)[a].o, 1, 'an entrance that began 0.5 s ago is in')
  assert.ok(Math.abs(at(0)[a].y - 30 * (1 - EASE.inOut(0.5 / TOKENS.dur.card))) < 1e-4, 'its move is where the curve has it at 0.5 s')
  assert.ok(at(0)[b].o > 0 && at(0)[b].o < 1 && at(0)[b].y > 0, 'one that began 0.1 s ago is under way')
  assert.ok(Math.abs(at(0)[w].o - 0.15 / TOKENS.text.opacitySec) < 1e-3, 'a word that began 0.15 s ago')
  assert.equal(at(0)[show].o, 1)
  assert.equal(at(0)[lit].color, 'var(--h-quote)')
  assert.ok(Math.abs(at(0)[fade].o - 0.1 / TOKENS.text.opacitySec) < 1e-3)
  assert.ok(Math.abs(at(0)[tw].x - 50) < 1e-6, 'half way through a linear tween that began 0.5 s ago')
  assert.equal(at(0)[tw].y, 7, 'a tween that ended before 0 is at its end')
  // the same frames as with every start moved to 0: nothing is delayed
  assert.equal(Number(at(29)[c].o), 0, 'an entrance at 1 s has not started at 0.97 s')
  assert.ok(at(31)[c].o > 0, 'and has started by 1.03 s')
  assert.equal(at(29)[a].o, 1)
})

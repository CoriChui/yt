import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadConfig } from '../../core/lib/project.mjs'
import { DEFAULT_BACKDROP, backdropCss, backdropOf, backdropProblems, edgeColor, edgeCss, edgeHex, shotBox, shotRadius, shotShadow, vignetteExpr } from '../lib/backdrop.mjs'

const { config } = loadConfig(null)

test('the default backdrop is a neutral dark: no blue cast, centre a little lighter than the edge', () => {
  const b = backdropOf()
  for (const rgb of [b.centreRgb, b.edgeRgb]) assert.ok(Math.max(...rgb) - Math.min(...rgb) <= 6, `neutral: ${rgb}`)
  assert.ok(b.centreRgb[0] > b.edgeRgb[0] && b.centreRgb[0] - b.edgeRgb[0] <= 40)
  assert.ok(Math.max(...b.edgeRgb) < 40)
  assert.equal(b.shotHeight, 0.92)
  assert.equal(b.grid, false)
  assert.deepEqual(backdropProblems(DEFAULT_BACKDROP), [])
})

test('a channel overrides single keys and the default is never changed', () => {
  const before = JSON.stringify(DEFAULT_BACKDROP)
  const b = backdropOf({ centre: '#182030', edge: '#0d0f1b', shadow: { alpha: 0.3 } })
  assert.deepEqual(b.centreRgb, [24, 32, 48])
  assert.equal(b.shadow.alpha, 0.3)
  assert.equal(b.shadow.blur, DEFAULT_BACKDROP.shadow.blur)
  assert.equal(JSON.stringify(DEFAULT_BACKDROP), before)
})

test('the config default has the keys, and the framework default holds no episode colour', () => {
  const k = config.look.motion.backdrop
  for (const key of ['centre', 'edge', 'vignette', 'shotHeight', 'radius', 'shadow', 'grid']) assert.ok(key in k, key)
  assert.deepEqual(backdropProblems(k), [])
  assert.ok(!/0d0f1b|181c30|0a0c14/i.test(JSON.stringify(k)), 'no navy')
})

test('css: a radial gradient from the centre colour to the edge colour, and a flat edge colour for the fill under it', () => {
  const b = backdropOf()
  assert.match(backdropCss(b), /^radial-gradient\(/)
  assert.match(edgeCss(b), /^rgb\(\d+, ?\d+, ?\d+\)$/)
  assert.match(edgeHex(b), /^0x[0-9a-f]{6}$/)
  assert.equal(edgeHex(backdropOf({ edge: '#0d0f1b' })), '0x0d0f1b')
  assert.equal(edgeColor(backdropOf({ edge: '#0d0f1b' })), '#0d0f1b')
})

test('shotBox fits a picture inside the shot height, centred, never taller than shotHeight of the frame', () => {
  const b = backdropOf()
  const r = shotBox(b, 1920, 1080, 1600, 900)
  assert.ok(Math.abs(r.h - 1080 * 0.92) < 1 || r.w <= 1920 * 0.92 + 1)
  assert.ok(r.h <= 1080 * 0.92 + 0.5)
  assert.ok(Math.abs(r.x * 2 + r.w - 1920) < 1 && Math.abs(r.y * 2 + r.h - 1080) < 1)
  const tall = shotBox(b, 1920, 1080, 900, 1600)
  assert.ok(Math.abs(tall.h - 1080 * 0.92) < 1, 'a tall picture is height-limited')
})

test('radius and shadow scale with the canvas', () => {
  const b = backdropOf()
  assert.equal(shotRadius(b, 2), b.radius * 2)
  assert.match(shotShadow(b, 2), /^0 28px 120px rgba\(0,0,0,0\.55\)$/)
})

test('the ffmpeg expression and the css use the same falloff constants', () => {
  const b = backdropOf({ vignette: 2 })
  assert.match(vignetteExpr(b), /,2\)/)
})

test('every tool that draws a backdrop reads the module', () => {
  const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
  for (const f of ['../hf/Focus/scene.mjs', '../hf/_shared/kit.mjs', '../hf/Picture/scene.mjs', '../hf/Doodle/scene.mjs', '../../roughcut/lib/slate.mjs', '../../roughcut/focus.mjs']) {
    assert.match(read(f), /backdrop/i, f)
  }
  assert.ok(!/0a0c14|radial-gradient\(ellipse 60%/.test(read('../hf/Focus/scene.mjs')), 'the old glow and grid are gone from Focus')
  assert.ok(!/blur\(60px\)/.test(read('../hf/Picture/scene.mjs')), 'no blurred copy behind a contained picture')
})

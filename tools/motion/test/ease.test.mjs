import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Easing, interpolate } from 'remotion'
import { EASE, lerp, cubicBezier } from '../lib/kit/ease.mjs'

// the comparison imports remotion from tools/motion/node_modules; it goes away with Remotion in stage 7
const POLY = { inOut: Easing.inOut(Easing.cubic), out: Easing.out(Easing.cubic), wipe: Easing.in(Easing.poly(2.2)) }
const BEZ = {
  slide: [0.15, 0, 0.25, 1],
  draw: [0.3, 0.3, 0.2, 1],
  fan: [0.35, 0.5, 0.55, 1],
  dolly: [0.25, 0.5, 0.35, 1],
}

test('every EASE curve matches the Remotion curve it replaces at 1001 points', () => {
  for (let i = 0; i <= 1000; i++) {
    const x = i / 1000
    for (const k of Object.keys(POLY)) assert.ok(Math.abs(EASE[k](x) - POLY[k](x)) < 1e-12, `${k} at ${x}`)
    for (const k of Object.keys(BEZ)) assert.ok(Math.abs(EASE[k](x) - Easing.bezier(...BEZ[k])(x)) < 1e-10, `${k} at ${x}`)
    assert.equal(EASE.linear(x), x)
  }
})

test('cubicBezier hits its ends and stays inside 0..1 for these curves', () => {
  for (const args of Object.values(BEZ)) {
    const f = cubicBezier(...args)
    assert.equal(f(0), 0)
    assert.equal(f(1), 1)
    for (let i = 0; i <= 1000; i++) {
      const y = f(i / 1000)
      assert.ok(y >= 0 && y <= 1, `${args} at ${i / 1000} gives ${y}`)
    }
  }
})

test('EASE and cubicBezier give 0 before the move and 1 after it', () => {
  const curves = { ...EASE, custom: cubicBezier(0.4, -0.2, 0.6, 1.2) }
  for (const [k, f] of Object.entries(curves)) {
    for (const x of [-1, -0.25, -1e-9]) assert.equal(f(x), 0, `${k} at ${x}`)
    for (const x of [1 + 1e-9, 1.25, 2]) assert.equal(f(x), 1, `${k} at ${x}`)
  }
})

test('lerp gives from at a and to at b exactly', () => {
  assert.equal(lerp(2, 2, 5, 10, 40), 10)
  assert.equal(lerp(5, 2, 5, 10, 40), 40)
  assert.equal(lerp(0.1, 0.1, 0.3, -7.25, 3.5), -7.25)
  assert.equal(lerp(0.3, 0.1, 0.3, -7.25, 3.5), 3.5)
})

test('lerp matches interpolate with both sides clamped', () => {
  let s = 12345
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296)
  for (let i = 0; i < 200; i++) {
    const a = rnd() * 10
    const b = a + 0.1 + rnd() * 10
    const t = a - 2 + rnd() * (b - a + 4)
    const from = rnd() * 100 - 50
    const to = rnd() * 100 - 50
    const want = interpolate(t, [a, b], [from, to], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
    assert.ok(Math.abs(lerp(t, a, b, from, to) - want) < 1e-12)
  }
})

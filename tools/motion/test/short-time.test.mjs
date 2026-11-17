import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { EASES, anim, ease, frameOf, rng, steps } from '../lib/short-time.mjs'

const schema = JSON.parse(fs.readFileSync(new URL('../../../schema/video.schema.json', import.meta.url), 'utf8'))

test('the easings are exactly the ones a style may name', () => {
  assert.deepEqual(Object.keys(EASES).sort(), [...schema.definitions.shortStyle.properties.motion.properties.easeIn.enum].sort())
  assert.deepEqual(schema.definitions.shortStyle.properties.motion.properties.easeOut.enum, schema.definitions.shortStyle.properties.motion.properties.easeIn.enum)
  for (const [name, fn] of Object.entries(EASES)) {
    assert.equal(fn(0), 0, name)
    assert.ok(Math.abs(fn(1) - 1) < 1e-9, name)
    assert.ok(fn(0.5) > 0 && fn(0.5) < 1, name)
    assert.equal(fn(-1), 0, `${name} clamps below 0`)
    assert.ok(Math.abs(fn(2) - 1) < 1e-9, `${name} clamps above 1`)
  }
  assert.ok(EASES.cubicOut(0.3) > 0.3 && EASES.cubicIn(0.3) < 0.3)
  assert.equal(ease('expoOut'), EASES.expoOut)
  assert.throws(() => ease('bounce'), /ease "bounce" is not one of linear, cubicIn/)
})

test('frames are rounded at the shot rate; the stepped clock lands on whole shot frames', () => {
  assert.equal(frameOf(1.7), 51)
  assert.equal(frameOf(0.5, 60), 30)
  assert.deepEqual(steps(1, 4, { clockFps: 12 }), [30, 33, 35, 38])
  assert.deepEqual(steps(0, 3, { clockFps: 30 }), [0, 1, 2])
  assert.deepEqual(steps(0, 2, { fps: 60, clockFps: 12 }), [0, 5])
})

test('anim gives one entry a frame from t0 to t1, eased, ending on u = 1', () => {
  const a = anim(1, 1.1, (u) => ({ y: u }), EASES.linear)
  assert.deepEqual(a.map((e) => e[0]), [30, 31, 32, 33])
  assert.deepEqual(a.at(-1)[1], { y: 1 })
  assert.deepEqual(a[0][1], { y: 0 })
})

test('rng is seeded: the same seed gives the same numbers, another seed others', () => {
  const take = (s) => { const r = rng(s); return [r(), r(), r()] }
  assert.deepEqual(take(7), take(7))
  assert.notDeepEqual(take(7), take(8))
  assert.ok(take(3).every((v) => v >= 0 && v < 1))
})

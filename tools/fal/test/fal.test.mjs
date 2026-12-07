import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MODELS, buildPayload, estimate, parseArgs } from '../fal.mjs'

test('parseArgs reads the flags and turns --set values into JSON where it can', () => {
  const o = parseArgs(['wan3', '--prompt', 'a walk', '--image', 'a.png', '--seed', '3', '--set', 'duration=4', '--set', 'resolution=720p', '--dry'])
  assert.deepEqual(o.pos, ['wan3'])
  assert.equal(o.seed, 3)
  assert.deepEqual(o.set, { duration: 4, resolution: '720p' })
  assert.ok(o.flags.has('dry'))
})

test('parseArgs refuses an unknown flag and a flag with no value', () => {
  assert.throws(() => parseArgs(['--nope']), /unknown flag/)
  assert.throws(() => parseArgs(['--prompt']), /needs a value/)
  assert.throws(() => parseArgs(['--set', 'x']), /key=value/)
})

test('buildPayload puts defaults first, then --set, then the seed', () => {
  const p = buildPayload('wan3', { prompt: 'x', seed: 7, set: { resolution: '720p' } })
  assert.equal(p.resolution, '720p')
  assert.equal(p.audio, false)
  assert.equal(p.seed, 7)
})

test('estimate: per second, per video, per image, and none for token billing', () => {
  assert.equal(estimate('wan3', { duration: 5 }, 0.05), 0.25)
  assert.equal(estimate('wan22', {}, 0.1), 0.1)
  assert.equal(estimate('image', {}, 0.0675), 0.0675)
  assert.equal(estimate('seedance-flash', { duration: '5' }, 0.014), null)
  assert.equal(estimate('wan3', { duration: 5 }, undefined), null)
})

test('every model names an endpoint and every video model names its image field', () => {
  for (const [name, m] of Object.entries(MODELS)) {
    assert.match(m.endpoint, /^[\w-]+\/[\w./-]+$/, name)
    if (m.kind === 'video') assert.ok(m.image, `${name} needs an image field`)
  }
})

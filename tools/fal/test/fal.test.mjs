import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { MAX_EDIT_IMAGES, MODELS, buildPayload, estimate, parseArgs } from '../fal.mjs'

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

test('buildPayload for the edit model: defaults, --set, no seed field filled by the caller', () => {
  const p = buildPayload('edit', { prompt: 'make the tank red', set: { num_images: 2 } })
  assert.equal(p.prompt, 'make the tank red')
  assert.equal(p.image_size, 'landscape_16_9')
  assert.equal(p.output_format, 'png')
  assert.equal(p.enhance_prompt_mode, 'standard')
  assert.equal(p.num_images, 2)
  assert.equal(MODELS.edit.images, 'image_urls')
  assert.equal(MODELS.edit.kind, 'edit')
})

test('estimate for the edit model: price per output image plus 0.0045 per extra input image', () => {
  assert.ok(Math.abs(estimate('edit', {}, 0.0675, 3) - (0.0675 + 0.009)) < 1e-9)
  assert.ok(Math.abs(estimate('edit', { num_images: 2 }, 0.0675, 1) - 0.135) < 1e-9)
  assert.equal(estimate('edit', {}, undefined, 3), null)
})

test('parseArgs collects a repeated --image in order and keeps the first for single-image models', () => {
  const o = parseArgs(['edit', '--image', 'a.png', '--image', 'b.png', '--image', 'c.png', '--prompt', 'x'])
  assert.deepEqual(o.images, ['a.png', 'b.png', 'c.png'])
  assert.equal(o.image, 'a.png')
})

// the guards live in run(), which exits the process, so run the CLI itself in --dry mode (no key, no network needed for the guards)
const runCli = (args) => spawnSync(process.execPath, [fileURLToPath(new URL('../fal.mjs', import.meta.url)), 'run', ...args], { encoding: 'utf8' })

test('guards: edit needs an image, at most 10, and takes no --end-image; other models take one image', () => {
  const none = runCli(['edit', '--prompt', 'x'])
  assert.equal(none.status, 2)
  assert.match(none.stderr, /pass --image/)
  const many = runCli(['edit', '--prompt', 'x', ...Array.from({ length: MAX_EDIT_IMAGES + 1 }, () => ['--image', 'a.png']).flat()])
  assert.equal(many.status, 2)
  assert.match(many.stderr, /at most 10/)
  const end = runCli(['edit', '--prompt', 'x', '--image', 'a.png', '--end-image', 'b.png'])
  assert.equal(end.status, 2)
  assert.match(end.stderr, /no --end-image/)
  const two = runCli(['wan3', '--prompt', 'x', '--image', 'a.png', '--image', 'b.png'])
  assert.equal(two.status, 2)
  assert.match(two.stderr, /one --image/)
})

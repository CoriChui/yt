import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { FOUNDATION_ROOT } from '../lib/foundation.mjs'
import { PACE_LEVELS, resolvePace } from '../lib/pace.mjs'
import { validate } from '../lib/validate.mjs'

const defaults = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8'))
const cfg = (extra = {}) => ({ story: defaults.story, ...extra })

test('each pace maps to shot-length numbers, and slower paces allow longer shots and fewer short ones', () => {
  const t = Object.fromEntries(PACE_LEVELS.map((l) => [l, resolvePace(cfg({ pace: l })).thresholds]))
  assert.deepEqual(t.fast, { shotMedianMaxSec: 3, shortShotMinPct: 30 })
  assert.deepEqual(t.medium, { shotMedianMaxSec: 5, shortShotMinPct: 15 })
  assert.deepEqual(t.slow, { shotMedianMaxSec: 8, shortShotMinPct: 0 })
  assert.ok(t.fast.shotMedianMaxSec < t.medium.shotMedianMaxSec && t.medium.shotMedianMaxSec < t.slow.shotMedianMaxSec)
  assert.ok(t.fast.shortShotMinPct > t.medium.shortShotMinPct && t.medium.shortShotMinPct >= t.slow.shortShotMinPct)
  for (const l of PACE_LEVELS) assert.equal(resolvePace(cfg({ pace: l })).set, true)
})

test('no pace set falls back to medium and says it is not set', () => {
  const p = resolvePace(cfg())
  assert.equal(p.set, false)
  assert.equal(p.level, 'medium')
  assert.deepEqual(p.thresholds, defaults.story.paces.levels.medium.thresholds)
  assert.equal(resolvePace(cfg({ pace: 'warp' })).set, false)
})

test('the schema takes fast, medium and slow, and nothing else', () => {
  const base = { slug: 'v', title: 'V', pitch: { id: 'abcdef12' } }
  assert.deepEqual(validate('video', base), [])
  assert.deepEqual(validate('video', { ...base, pace: 'slow', paceWhy: 'owner, 2026-12-12: "x"' }), [])
  assert.ok(validate('video', { ...base, pace: 'warp' }).length > 0)
})

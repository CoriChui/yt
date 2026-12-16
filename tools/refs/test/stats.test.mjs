import { test } from 'node:test'
import assert from 'node:assert/strict'

import { clusterBootstrap, cohenKappa, consensus, quantile, shares, summary } from '../lib/stats.mjs'

test('quantile: linear type 7, null on empty', () => {
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5)
  assert.equal(quantile([4, 1, 3, 2], 0.25), 1.75)
  assert.equal(quantile([5], 0.9), 5)
  assert.equal(quantile([], 0.5), null)
})

test('summary', () => {
  assert.deepEqual(summary([1, 2, 3, 4]), { n: 4, median: 2.5, p25: 1.75, p75: 3.25 })
  assert.deepEqual(summary([]), { n: 0, median: null, p25: null, p75: null })
})

test('clusterBootstrap: repeatable, null under 3 clusters, interval brackets data', () => {
  const rows = []
  for (let c = 0; c < 6; c++) for (let i = 0; i < 4; i++) rows.push({ value: 10 * (c + 1) + i, cluster: 'c' + c })
  const a = clusterBootstrap(rows, { draws: 500, seed: 7 })
  const b = clusterBootstrap(rows, { draws: 500, seed: 7 })
  assert.deepEqual(a, b)
  assert.ok(a.lo <= a.hi && a.lo >= 10 && a.hi <= 64)
  const l = clusterBootstrap(rows, { draws: 200, seed: 7, log: true })
  assert.ok(l.lo > 0 && l.lo <= l.hi)
  assert.equal(clusterBootstrap(rows.filter((r) => r.cluster < 'c2'), { draws: 50, seed: 1 }), null)
})

test('shares and consensus', () => {
  assert.deepEqual(shares(['a', 'a', 'b']), { a: { n: 2, share: 2 / 3 }, b: { n: 1, share: 1 / 3 } })
  assert.deepEqual(consensus(['a', 'a', 'b', 'c', 'a'], 0.6), { option: 'a', share: 0.6 })
  assert.equal(consensus(['a', 'b', 'a', 'b', 'c'], 0.6), null)
  assert.equal(consensus([], 0.6), null)
})

test('cohenKappa', () => {
  assert.equal(cohenKappa(['x', 'x', 'y', 'y'], ['x', 'x', 'y', 'y']).kappa, 1)
  const k = cohenKappa(['x', 'y', 'x', 'y'], ['x', 'x', 'y', 'y'])
  assert.equal(k.kappa, 0)
  assert.equal(k.agreement, 0.5)
  assert.equal(k.n, 4)
  assert.equal(cohenKappa(['x', 'x'], ['x', 'x']).kappa, 1)
})

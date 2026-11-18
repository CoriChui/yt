// The packaging ledger: one row per published video joining what we shipped (title angle, thumbnail words, hook family)
// to how it did. Pure: the CLI reads the files.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mergePackagingRow, packagingRow } from '../lib/ledger.mjs'

const R48 = { videoId: 'abcdefghijk', title: 'I gave an agent one page and walked away', durationSec: 512, views: 300, live: { views: 300 }, impressions: { value: 4000, ctr: 0.05 }, averageViewPercentage: 41.2 }
const R7 = { ...R48, views: 1200, live: { views: 1200 }, impressions: { value: 15000, ctr: 0.061 }, averageViewPercentage: 38.5 }
const CANDIDATES = {
  titles: [{ text: R48.title, angle: 'result', facts: [] }, { text: 'Another one', angle: 'stake', facts: [] }],
  thumbnails: [{ idea: 'a timer at zero', moment: 'planned:the ring', words: 'IT RANG' }],
  pick: { title: 1, thumbnail: 1, words: 'IT RANG', date: '2026-11-16' },
}

test('packagingRow joins the pick, the hook family and the readings', () => {
  const row = packagingRow({ candidates: CANDIDATES, hookPick: { family: 'mystery' }, readings: { '48h': R48, '7d': R7 } }, { folder: 'video' })
  assert.deepEqual(row, { videoId: 'abcdefghijk', folder: 'video', channel: 'agent-devlog', title: R48.title, titleAngle: 'result', thumbnailWords: 'IT RANG', hookFamily: 'mystery', lengthSec: 512, impressions: 15000, ctr: 0.061, averageViewPercentage: 38.5, views48h: 300, views7d: 1200, missing: [] })
})

test('only the 48 h reading and no hook pick: nulls and a missing list', () => {
  const row = packagingRow({ candidates: CANDIDATES, hookPick: null, readings: { '48h': R48, '7d': null } }, { folder: 'video' })
  assert.deepEqual([row.views7d, row.hookFamily, row.impressions], [null, null, 4000])
  assert.deepEqual(row.missing, ['hook/pick.json', 'measure/7d.json'])
})

test('no candidates file, or a title that is not on the list: the angle and words are null', () => {
  const none = packagingRow({ candidates: null, hookPick: null, readings: { '48h': null, '7d': R7 } }, { folder: 'video' })
  assert.deepEqual([none.titleAngle, none.thumbnailWords, none.views48h], [null, null, null])
  assert.deepEqual(none.missing, ['packaging/candidates.json', 'hook/pick.json', 'measure/48h.json'])
  const off = packagingRow({ candidates: { ...CANDIDATES, pick: null }, hookPick: null, readings: { '48h': { ...R48, title: 'Not on the list' }, '7d': null } }, { folder: 'video' })
  assert.deepEqual([off.titleAngle, off.thumbnailWords], [null, null])
})

test('mergePackagingRow keeps one line per video', () => {
  const once = mergePackagingRow('', { videoId: 'a', views7d: 1 })
  assert.equal(mergePackagingRow(once, { videoId: 'a', views7d: 2 }).trim().split('\n').length, 1)
  assert.equal(JSON.parse(mergePackagingRow(once, { videoId: 'a', views7d: 2 }).trim()).views7d, 2)
  assert.equal(mergePackagingRow(once, { videoId: 'b', views7d: 2 }).trim().split('\n').length, 2)
  assert.throws(() => mergePackagingRow('{nope\n', { videoId: 'a' }), /line 1/)
})

test('a partial impressions reading is null, not a number', () => {
  const partial = { ...R48, impressions: { value: 0, ctr: 0, partial: true } }
  const row = packagingRow({ candidates: CANDIDATES, hookPick: null, readings: { '48h': partial, '7d': null } }, { folder: 'video' })
  assert.deepEqual([row.impressions, row.ctr], [null, null])
})

test('a title that was edited falls back to the picked candidate angle; with no pick it is listed missing', () => {
  const edited = { ...R7, title: 'I gave an agent one page (edited)' }
  const row = packagingRow({ candidates: CANDIDATES, hookPick: null, readings: { '48h': null, '7d': edited } }, { folder: 'video' })
  assert.equal(row.titleAngle, 'result')
  const none = packagingRow({ candidates: { ...CANDIDATES, pick: null }, hookPick: null, readings: { '48h': null, '7d': edited } }, { folder: 'video' })
  assert.equal(none.titleAngle, null)
  assert.ok(none.missing.includes('title angle'))
})

test('packagingRow tags the channel, agent-devlog by default', () => {
  const args = { candidates: CANDIDATES, hookPick: null, readings: { '48h': R48, '7d': R7 } }
  assert.equal(packagingRow(args, { folder: 'v' }).channel, 'agent-devlog')
  assert.equal(packagingRow(args, { folder: 'v', channel: 'story' }).channel, 'story')
})

test('views48h and views7d use the live count; a reading with only analytics views leaves them null and says so', () => {
  const live = packagingRow({ candidates: null, hookPick: null, readings: { '48h': { ...R48, views: 308, analytics: { views: 41 }, live: { views: 308 } }, '7d': null } }, { folder: 'v' })
  assert.equal(live.views48h, 308)
  const { live: _drop, ...old } = R48
  const row = packagingRow({ candidates: null, hookPick: null, readings: { '48h': { ...old, views: 41 }, '7d': null } }, { folder: 'v' })
  assert.equal(row.views48h, null)
  assert.ok(row.missing.some((m) => /measure\/48h\.json \(no live view count/.test(m)))
})

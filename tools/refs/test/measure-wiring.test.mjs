import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { makeMeasure } from '../refs.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-')))
const snap = { title: 'T', duration: 60, view_count: 100, like_count: 1, comment_count: 1, followers: 1, published_at: '2026-01-01T00:00:00Z', chapters: [], heatmap: null, heatmap_reason: 'x', language: 'en' }
const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'measures.json'))).fields

test('makeMeasure: multiple comes from the set row, the transcript from transcript.json, refetched recomputes', async () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'transcript.json'), JSON.stringify({ source: 'parakeet', words: 120, segments: [{ start: 0, end: 5, text: 'hello there' }] }))
  const set = { proven: [{ id: 'a', multiple: 7.26 }], trending: [{ id: 'b', ratio: 3.1 }], controls: [{ id: 'c' }] }
  const measure = makeMeasure(set, { config: {} })
  await measure('a', dir, snap)
  assert.equal(read(dir).multiple.value, 7.3)
  assert.equal(read(dir).pace_wpm.value, 120)
  const d2 = tmp()
  await measure('b', d2, snap)
  assert.equal(read(d2).multiple.value, 3.1)
  const d3 = tmp()
  await measure('c', d3, snap)
  assert.deepEqual(read(d3).multiple, { value: null, v: 1, why: 'no multiple given' })
  assert.equal(read(d3).pace_wpm.why, 'transcript source none')
  await measure('a', dir, { ...snap, view_count: 999 })
  assert.equal(read(dir).views.value, 100)
  await measure('a', dir, { ...snap, view_count: 999 }, { refetched: true })
  assert.equal(read(dir).views.value, 999)
})

// The Data API quota ledger: one folder per Google Cloud project, one file per Pacific day, one line per call.
// Every program that spends the project's units (the yt youtube tools, the scout) writes the same lines.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { addUnits, ledgerDir, projectId, quotaDay, quotaWarning, readUsed, DAILY } from '../lib/quota.mjs'

const tmpDir = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ytq-')), 'sub', 'proj')

test('the quota day is the Pacific date the platform resets on', () => {
  // 07:59 UTC on Nov 16 is still Nov 15 in Los Angeles (UTC-8)
  assert.equal(quotaDay(new Date('2026-11-16T07:59:00Z')), '2026-11-15')
  assert.equal(quotaDay(new Date('2026-11-16T08:01:00Z')), '2026-11-16')
})

test('a project is named by its API key item, so two channels with the same key are one project', () => {
  assert.equal(projectId({ service: 'youtube-api-key', account: 'agentdevlog' }), 'youtube-api-key.agentdevlog')
  assert.equal(projectId({ service: 'youtube-api-key', account: 'story' }), 'youtube-api-key.story')
  assert.equal(projectId({ service: 'a/b c', account: '../x' }), 'a_b_c..._x')
})

test('the ledger folder sits in the cache, per project', () => {
  assert.equal(ledgerDir('p1', '/h'), path.join('/h', 'Library', 'Caches', 'yt', 'youtube', 'quota', 'p1'))
})

test('addUnits appends one line per call, the total is the sum for the day, and a new day starts at zero', () => {
  const d = tmpDir()
  const day1 = new Date('2026-11-16T12:00:00Z')
  assert.equal(addUnits(d, 'videos.list', 1, day1), 1)
  assert.equal(addUnits(d, 'videos.update', 50, day1), 51)
  const lines = fs.readFileSync(path.join(d, '2026-11-16.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(lines.map((l) => [l.method, l.units]), [['videos.list', 1], ['videos.update', 50]])
  assert.equal(readUsed(d, day1), 51)
  const day2 = new Date('2026-11-17T12:00:00Z')
  assert.equal(readUsed(d, day2), 0)
  assert.equal(addUnits(d, 'videos.list', 1, day2), 1)
})

test('a broken line is skipped instead of failing the call', () => {
  const d = tmpDir()
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, '2026-11-16.jsonl'), 'not json\n{"method":"x","units":5}\n')
  assert.equal(addUnits(d, 'videos.list', 1, new Date('2026-11-16T12:00:00Z')), 6)
})

test('two writers on one folder add up to one total', () => {
  const d = tmpDir()
  const now = new Date('2026-11-16T12:00:00Z')
  addUnits(d, 'search.list', 100, now)
  addUnits(d, 'videos.list', 1, now)
  assert.equal(readUsed(d, now), 101)
})

test('the warning comes above 80% of the limit and names the units left', () => {
  assert.equal(DAILY, 10000)
  assert.equal(quotaWarning(8000), null)
  assert.match(quotaWarning(8001), /8001 of 10000 .*1999 left/)
  assert.equal(quotaWarning(4000, 5000), null)
  assert.match(quotaWarning(4001, 5000), /4001 of 5000 .*999 left/)
})

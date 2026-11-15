// The Data API quota ledger: units per Pacific day, a warning above 80% of the 10,000 a day.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { addUnits, quotaDay, quotaWarning, readUsed, DAILY } from '../lib/quota.mjs'

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ytq-')), 'sub', 'quota.json')

test('the quota day is the Pacific date the platform resets on', () => {
  // 07:59 UTC on Nov 16 is still Nov 15 in Los Angeles (UTC-8)
  assert.equal(quotaDay(new Date('2026-11-16T07:59:00Z')), '2026-11-15')
  assert.equal(quotaDay(new Date('2026-11-16T08:01:00Z')), '2026-11-16')
})

test('addUnits adds per call, keeps a count per method and starts again on a new day', () => {
  const f = tmpFile()
  const day1 = new Date('2026-11-16T12:00:00Z')
  assert.equal(addUnits(f, 'videos.list', 1, day1), 1)
  assert.equal(addUnits(f, 'videos.update', 50, day1), 51)
  const saved = JSON.parse(fs.readFileSync(f, 'utf8'))
  assert.deepEqual(saved, { day: '2026-11-16', used: 51, calls: { 'videos.list': 1, 'videos.update': 1 } })
  assert.equal(readUsed(f, day1), 51)
  const day2 = new Date('2026-11-17T12:00:00Z')
  assert.equal(readUsed(f, day2), 0)
  assert.equal(addUnits(f, 'videos.list', 1, day2), 1)
})

test('a broken ledger starts again instead of failing the call', () => {
  const f = tmpFile()
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, 'not json')
  assert.equal(addUnits(f, 'videos.list', 1, new Date('2026-11-16T12:00:00Z')), 1)
})

test('the warning comes above 80% and names the units left', () => {
  assert.equal(DAILY, 10000)
  assert.equal(quotaWarning(8000), null)
  assert.match(quotaWarning(8001), /8001 of 10000 .*1999 left/)
})

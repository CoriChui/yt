import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ideaReportFor } from '../lib/idea.mjs'

test('the newest scored report for the pitch, read from the forecast ledger', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-idea-'))
  const file = join(dir, 'forecasts.jsonl')
  writeFileSync(file, [
    { type: 'score', at: '2026-11-01T00:00:00Z', pitchId: 'abc-1', report: '/old/report.html' },
    '{broken',
    { type: 'pick', at: '2026-11-03T00:00:00Z', pitchId: 'abc-1' },
    { type: 'score', at: '2026-11-02T00:00:00Z', pitchId: 'abc-1', report: '/new/report.html' },
    { type: 'score', at: '2026-11-05T00:00:00Z', pitchId: 'other', report: '/other/report.html' },
  ].map(r => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n')
  assert.equal(ideaReportFor('abc-1', file), '/new/report.html')
  assert.equal(ideaReportFor('none', file), null)
  assert.equal(ideaReportFor('abc-1', join(dir, 'missing.jsonl')), null)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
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

test('a recorded report under the old ideas folder resolves to the new folder once migrate moved it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-idea-'))
  const base = join(dir, 'Movies', 'yt')
  const config = { channel: { id: 'agent-devlog' }, paths: { outputBase: base } }
  const oldReport = join(base, 'ideas', '2026-11-01-a', 'report.html')
  const newReport = join(base, 'channels', 'agent-devlog', 'ideas', '2026-11-01-a', 'report.html')
  const file = join(dir, 'forecasts.jsonl')
  writeFileSync(file, JSON.stringify({ type: 'score', at: '2026-11-01T00:00:00Z', pitchId: 'abc-1', report: oldReport }) + '\n')
  // the file is only under the new folder
  mkdirSync(join(newReport, '..'), { recursive: true })
  writeFileSync(newReport, 'x')
  assert.equal(ideaReportFor('abc-1', file, config, { foundationRoot: dir }), newReport)
  // a path that exists stays as it is
  mkdirSync(join(oldReport, '..'), { recursive: true })
  writeFileSync(oldReport, 'x')
  assert.equal(ideaReportFor('abc-1', file, config, { foundationRoot: dir }), oldReport)
  // missing and no new copy: still the recorded path, so it reads as missing
  const gone = join(base, 'ideas', '2026-11-09-z', 'report.html')
  writeFileSync(file, JSON.stringify({ type: 'score', at: '2026-11-01T00:00:00Z', pitchId: 'q', report: gone }) + '\n')
  assert.equal(ideaReportFor('q', file, config, { foundationRoot: dir }), gone)
  // another channel never maps
  const story = { channel: { id: 'story' }, paths: { outputBase: base } }
  writeFileSync(file, JSON.stringify({ type: 'score', at: '2026-11-01T00:00:00Z', pitchId: 'abc-1', report: join(base, 'ideas', '2026-11-01-b', 'report.html') }) + '\n')
  mkdirSync(join(base, 'channels', 'story', 'ideas', '2026-11-01-b'), { recursive: true })
  writeFileSync(join(base, 'channels', 'story', 'ideas', '2026-11-01-b', 'report.html'), 'x')
  assert.equal(ideaReportFor('abc-1', file, story, { foundationRoot: dir }), join(base, 'ideas', '2026-11-01-b', 'report.html'))
})

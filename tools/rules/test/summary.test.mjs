// The fail summary: two groups, YouTuber rules first, waived ones listed apart, unknown ids as YouTuber rules.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { failGroups, failSummary } from '../lib/summary.mjs'

const p = (id, extra = {}) => ({ id, short: `Short ${id}.`, status: 'active', ...extra })
const bank = {
  principles: new Map([p('AA1'), p('AA2'), p('AA3', { origin: 'study' }), p('AA4', { origin: 'study' })].map((x) => [x.id, x])),
  aliases: {},
}

test('failGroups splits by origin and counts every entry', () => {
  const g = failGroups(bank, [
    { id: 'AA1', verdict: 'fail', why: 'no hero', at: '0:42' },
    { id: 'AA2', verdict: 'waived', why: 'owner: "keep it"' },
    { id: 'AA3', verdict: 'fail', why: 'no number' },
    { id: 'AA4', verdict: 'pass', why: 'ok' },
    { id: 'GONE1', verdict: 'fail', why: 'x' },
  ])
  assert.deepEqual(g.creator.failed.map((i) => i.id), ['AA1', 'GONE1'])
  assert.deepEqual(g.creator.waived.map((i) => i.id), ['AA2'])
  assert.equal(g.creator.total, 3)
  assert.deepEqual(g.study.failed.map((i) => i.id), ['AA3'])
  assert.equal(g.study.total, 2)
})

test('failSummary prints both groups with what failed', () => {
  const text = failSummary(bank, 'packaging', [
    { id: 'AA1', verdict: 'fail', why: 'no hero', at: '0:42' },
    { id: 'AA2', verdict: 'pass', why: 'ok' },
    { id: 'AA3', verdict: 'pass', why: 'ok' },
  ])
  assert.equal(text, [
    'packaging rules: YouTuber rules 1 failed of 2; Our data 0 failed of 1',
    'YouTuber rules failed (strict: fix a fail, or the owner waives it):',
    '- AA1 at 0:42: no hero (rule: Short AA1)',
    'Our data failed (hints from our view studies: a fail is a note):',
    '- none',
  ].join('\n'))
})

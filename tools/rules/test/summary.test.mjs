// The fail summary: three groups, YouTuber rules first, waived ones listed apart, unknown ids as YouTuber rules.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { failGroups, failSummary } from '../lib/summary.mjs'

const p = (id, extra = {}) => ({ id, short: `Short ${id}.`, status: 'active', evidence: 'B', ...extra })
const bank = {
  principles: new Map([p('AA1'), p('AA2'), p('AA3', { origin: 'study' }), p('AA4', { origin: 'study' }), p('AA5', { evidence: 'C' })].map((x) => [x.id, x])),
  sources: { speakers: {} },
  aliases: {},
}

test('failGroups splits by origin and counts every entry', () => {
  const g = failGroups(bank, [
    { id: 'AA1', verdict: 'fail', why: 'no hero', at: '0:42' },
    { id: 'AA2', verdict: 'waived', why: 'owner: "keep it"' },
    { id: 'AA3', verdict: 'fail', why: 'no number' },
    { id: 'AA4', verdict: 'pass', why: 'ok' },
    { id: 'GONE1', verdict: 'fail', why: 'x' },
    { id: 'AA5', verdict: 'fail', why: 'busy background' },
  ])
  assert.deepEqual(g.creator.failed.map((i) => i.id), ['AA1', 'GONE1'])
  assert.deepEqual(g.creator.waived.map((i) => i.id), ['AA2'])
  assert.equal(g.creator.total, 3)
  assert.deepEqual(g.study.failed.map((i) => i.id), ['AA3'])
  assert.equal(g.study.total, 2)
  assert.deepEqual(g.notes.failed.map((i) => i.id), ['AA5'], 'a weak YouTuber rule is a note, never strict')
  assert.equal(g.notes.total, 1)
})

test('failSummary prints the groups with what failed, notes only when there are any', () => {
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
  const withNotes = failSummary(bank, 'packaging', [
    { id: 'AA1', verdict: 'pass', why: 'ok' },
    { id: 'AA5', verdict: 'fail', why: 'busy background' },
    { id: 'AA3', verdict: 'pass', why: 'ok' },
  ])
  assert.equal(withNotes, [
    'packaging rules: YouTuber rules 0 failed of 1; YouTuber notes 1 failed of 1; Our data 0 failed of 1',
    'YouTuber rules failed (strict: fix a fail, or the owner waives it):',
    '- none',
    'YouTuber notes failed (weaker tier or grade: judged, a fail is a note):',
    '- AA5: busy background (rule: Short AA5)',
    'Our data failed (hints from our view studies: a fail is a note):',
    '- none',
  ].join('\n'))
})

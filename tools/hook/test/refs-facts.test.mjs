// The refs: fact kind: a hook or title fact can cite the reference report (refs/report.json).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { readRefsReport } from '../lib/refs.mjs'
import { FAMILIES, factProblems, localAngleStats, scoreCandidates } from '../lib/score.mjs'

const { config: defaults } = loadConfig(null)
const table = defaults.hook
const REPORT = {
  schema_version: 1, made_at: '2026-12-17T00:00:00Z', rubric_version: 1, format: 'long',
  n: { proven: 2, trending: 0, controls: 0, channels: 2 },
  lines: [{ ref: 'refs:title_time_frame', field: 'title_time_frame', lane: 'proven', n: 20, value: '14 of 20' }],
  videos: ['ZKU21Kr6-yI'], multiples: { 'ZKU21Kr6-yI': 5, abcdefghijk: 8 },
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'refs-facts-'))
const withReport = (report = REPORT) => {
  const root = tmp()
  fs.mkdirSync(path.join(root, 'refs'))
  if (report) fs.writeFileSync(path.join(root, 'refs', 'report.json'), JSON.stringify(report))
  return root
}
const base = { evidenceRefs: new Set(), outlierIds: new Set(), momentIds: null, mode: 'score' }
const check = (ref, refs) => factProblems({ id: 'c1', facts: [{ text: 'the refs do X', ref }] }, { ...base, ...refs })

test('a refs:<field> fact passes with a report line and fails without one', () => {
  const refs = readRefsReport(withReport())
  assert.deepEqual(check('refs:title_time_frame', refs), [])
  const none = readRefsReport(withReport(null))
  assert.equal(none.refsLines.size, 0)
  assert.match(check('refs:title_time_frame', none)[0], /is not in refs\/report\.json \(run yt refs report\)/)
  assert.equal(check('refs:other_field', refs).length, 1)
})

test('a refs:<id>#<field> fact needs the id in the report and a rubric field', () => {
  const refs = readRefsReport(withReport())
  assert.deepEqual(check('refs:ZKU21Kr6-yI#format', refs), [])
  assert.equal(check('refs:ZKU21Kr6-yI#no_such_field', refs).length, 1)
  assert.equal(check('refs:zzzzzzzzzzz#format', refs).length, 1)
})

test('the unknown-kind message lists refs:', () => {
  assert.match(check('guess:1', {})[0], /use evidence:, o:, planned:, moment: or refs:/)
})

test('a missing report reads as empty sets; the set proven rows stand in for multiples', () => {
  const root = withReport(null)
  assert.deepEqual(readRefsReport(root).setRows, [])
  fs.writeFileSync(path.join(root, 'refs', 'set.json'), JSON.stringify({ proven: [{ id: 'p1', multiple: 4 }] }))
  assert.deepEqual(readRefsReport(root).setRows, [{ id: 'p1', score: 4 }])
})

test('set rows join the family stats only when the id is not already in the outliers; they are not o: ids', () => {
  const cand = (id, family, ref) => ({ id, family, sentence: `Why did the ${family} timer ring twice?`, facts: [{ text: 't', ref }], titles: ['A Title That Works', 'Another Title Here'], first20: 'The timer rings.' })
  const doc = { candidates: FAMILIES.map((f, i) => cand(`c${i + 1}`, f, 'planned:the timer rings')) }
  const tags = [{ id: 'a', family: 'mystery' }, { id: 'p1', family: 'mystery' }]
  const refs = { refsLines: new Set(), refsVideos: new Set(), setRows: [{ id: 'a', score: 100 }, { id: 'p1', score: 6 }] }
  const { rows } = scoreCandidates(doc, { table, outliers: [{ id: 'a', score: 2 }], tags, refs })
  assert.deepEqual(rows.find(r => r.family === 'mystery').local, { n: 2, median: 4 })
  doc.candidates[0].facts[0].ref = 'o:p1'
  assert.equal(scoreCandidates(doc, { table, outliers: [], tags, refs }).problems.length, 1)
  assert.deepEqual(localAngleStats([{ id: 'a', score: 2 }], tags), { mystery: { n: 1, median: 2 } })
})

test('the candidates schema takes refs: refs', () => {
  const doc = { candidates: [{ id: 'c1', sentence: 's', facts: [{ text: 't', ref: 'refs:x' }], titles: ['a b', 'c d'], first20: 'f' }] }
  assert.deepEqual(validate('hook-candidates', doc), [])
  doc.candidates[0].facts[0].ref = 'nope:x'
  assert.notDeepEqual(validate('hook-candidates', doc), [])
})

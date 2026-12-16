import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { buildReport, renderReport, reportRun, fieldValue } from '../lib/report.mjs'
import { loadRubric } from '../lib/records.mjs'
import { refsConfig } from '../lib/paths.mjs'

const rubric = loadRubric()
const cfg = refsConfig(null)
const NOW = Date.parse('2026-12-17T00:00:00Z')
const idOf = (p, i) => `${p}${String(i).padStart(10, '0')}`
const DESC = 'This secret description sentence must never be copied.'
const QUOTE = 'a spoken quote from the transcript'

// 10 proven on 10 channels, 2 trending, 6 controls (for proven 0..2).
function fixture({ formats = ['race', 'race', 'race', 'race', 'race', 'race', 'race', 'race', 'build', 'build'], trendTitle = 5 } = {}) {
  const proven = Array.from({ length: 10 }, (_, i) => ({ id: idOf('p', i), channel_id: `UC${i}`, multiple: 5 + i, age_days: 100, concept: 3 }))
  const trending = [0, 1].map((i) => ({ id: idOf('t', i), channel_id: `UCT${i}`, velocity: 100, ratio: 4, age_hours: 30 }))
  const controls = Array.from({ length: 6 }, (_, i) => ({ id: idOf('c', i), channel_id: `UC${i % 3}`, of: idOf('p', i % 3) }))
  const rec = (id, m, c = {}, extra = {}) => ({
    snapshot: { id, title: `Title ${id}`, fetched_at: '2026-12-10T00:00:00Z', description: DESC, view_count: 1000 },
    transcript: { source: 'parakeet', text: QUOTE },
    measures: { fields: Object.fromEntries(Object.entries(m).map(([k, value]) => [k, { value, v: 1 }])) },
    coded: { fields: Object.fromEntries(Object.entries(c).map(([k, value]) => [k, { value, evidence: [], v: 1, coder: 'x' }])) },
    ...extra,
  })
  const records = {}
  proven.forEach((p, i) => { records[p.id] = rec(p.id, { views: 1000 * (i + 1), multiple: p.multiple, title_chars: 50 + i, title_number: i < 4 }, { format: formats[i], hook_family: i < 5 ? 'a' : 'b', peak_kinds: ['reveal', 'fail'] }) })
  trending.forEach((t) => { records[t.id] = rec(t.id, { views: 777777, title_chars: trendTitle, thumb_words: 3 }, { format: 'race' }) })
  controls.forEach((c) => { records[c.id] = rec(c.id, { title_chars: 40, title_number: false }) })
  return { set: { proven, trending, controls, short: false }, records }
}
const build = (f, over = {}) => buildReport({ set: f.set, records: f.records, rubric, calibration: null, cfg, now: NOW, ...over })
const line = (r, field, lane = 'proven') => r.lines.find((l) => l.field === field && l.lane === lane)

test('every proven line has n, lane proven and a refs: ref', () => {
  const r = build(fixture())
  const proven = r.lines.filter((l) => l.lane === 'proven')
  assert.ok(proven.length > 3)
  for (const l of proven) { assert.equal(typeof l.n, 'number'); assert.equal(l.ref, `refs:${l.field}`) }
  assert.deepEqual(r.videos.length, 10)
  assert.equal(r.multiples[idOf('p', 0)], 5)
  const v = line(r, 'views').value
  assert.ok(v.median && v.p25 && v.p75 && v.ci.lo < v.ci.hi)
  assert.deepEqual(line(r, 'title_number').value, { share: 0.4, of: 10 })
})

test('5 of 10 is no consensus, 6 of 10 names the option', () => {
  const five = build(fixture({ formats: ['race', 'race', 'race', 'race', 'race', 'build', 'build', 'build', 'tutorial', 'tutorial'] }))
  assert.equal(line(five, 'format').value.consensus, 'no consensus')
  const six = build(fixture({ formats: ['race', 'race', 'race', 'race', 'race', 'race', 'build', 'build', 'tutorial', 'tutorial'] }))
  assert.equal(line(six, 'format').value.consensus, 'race')
  assert.match(renderReport(five), /format: no consensus/)
  assert.match(renderReport(six), /format: race \(consensus\)/)
})

test('trending never reaches proven lines, groups or pairs', () => {
  const a = build(fixture({ trendTitle: 5 }))
  const b = build(fixture({ trendTitle: 500 }))
  const provenOf = (r) => JSON.stringify([r.lines.filter((l) => l.lane === 'proven'), r.groups, r.pairs, r.videos, r.multiples])
  assert.equal(provenOf(a), provenOf(b))
  assert.notEqual(line(a, 'title_chars', 'trending').value.median, line(b, 'title_chars', 'trending').value.median)
  assert.ok(!a.lines.some((l) => l.lane === 'trending' && l.field.startsWith('thumb_')))
  assert.ok(a.lines.filter((l) => l.lane === 'trending').every((l) => l.ref.startsWith('refs:trending:')))
  assert.equal(a.trending.length, 2)
})

test('groups need 8 videos; smaller ones are notes', () => {
  const r = build(fixture())
  assert.deepEqual(r.groups.map((g) => [g.format, g.n]), [['race', 8]])
  assert.deepEqual(r.group_notes.map((g) => [g.format, g.n]), [['build', 2]])
})

test('pairs count outlier against own controls', () => {
  const r = build(fixture())
  const p = r.pairs.find((x) => x.field === 'title_chars')
  assert.deepEqual([p.n, p.outlier_higher], [3, 3])
  assert.equal(r.pairs.find((x) => x.field === 'title_number').outlier_higher, 3)
})

test('caveats: survivorship, snapshot dates, sources, n under 20, uncalibrated', () => {
  const r = build(fixture())
  const text = r.caveats.join('\n')
  assert.ok(r.caveats.includes('Winners only: shows what winners share, not what makes a win.'))
  assert.match(text, /Private metrics are missing/)
  assert.match(text, /oldest 2026-12-10, newest 2026-12-10/)
  assert.match(text, /n under 20/)
  assert.match(text, /parakeet 12/)
  assert.match(text, /not yet calibrated/)
})

test('a weak field from calibration is marked, with a caveat', () => {
  const r = build(fixture(), { calibration: { fields: { format: { kappa: 0.4, agreement: 0.6, n: 40, weak: true }, hook_family: { kappa: 0.9, weak: false } } } })
  assert.equal(line(r, 'format').weak, true)
  assert.equal(line(r, 'hook_family').weak, undefined)
  assert.match(r.caveats.join('\n'), /Weak coded fields.*format/)
  assert.ok(!r.caveats.join('\n').includes('not yet calibrated'))
})

test('deep fields are ranges with n, never a median at 3 to 5; under 3 is left out', () => {
  const f = fixture()
  const shot = (ids) => ids.forEach((id, i) => { f.records[id].deep = { fields: { shot_median_sec: { value: 2 + i, v: 1 } } } })
  shot(f.set.proven.slice(0, 4).map((p) => p.id))
  const r = build(f)
  assert.deepEqual(line(r, 'shot_median_sec').value, { min: 2, max: 5, n: 4 })
  const g = fixture()
  g.records[idOf('p', 0)].deep = { fields: { shot_median_sec: { value: 2, v: 1 } } }
  assert.equal(line(build(g), 'shot_median_sec'), undefined)
})

test('an older rubric value is left out and said', () => {
  const f = fixture()
  f.records[idOf('p', 0)].coded.fields.format.v = 0
  const r = build(f)
  assert.equal(line(r, 'format').n, 9)
  assert.match(r.caveats.join('\n'), /format: 1 values are from an older rubric/)
})

test('report files hold no description or transcript text and no em-dash', () => {
  const f = fixture()
  f.records[idOf('t', 0)].snapshot.title = 'Odd — title'
  const r = build(f)
  const md = renderReport(r)
  for (const text of [JSON.stringify(r), md]) { assert.ok(!text.includes(DESC)); assert.ok(!text.includes(QUOTE)) }
  assert.ok(!md.includes('—'))
  assert.ok(md.split('\n').every((l) => l.length < 200))
})

test('reportRun reads the library and writes both files to --out', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-report-'))
  const config = { paths: { outputBase: path.join(base, 'out') } }
  const f = fixture()
  for (const [id, rec] of Object.entries(f.records)) {
    const d = path.join(base, 'out', '_study', id, 'refs')
    fs.mkdirSync(d, { recursive: true })
    for (const [k, v] of Object.entries(rec)) if (v) fs.writeFileSync(path.join(d, `${k}.json`), JSON.stringify({ schema_version: 1, ...v }))
  }
  const study = path.join(base, 'study')
  fs.mkdirSync(study)
  fs.writeFileSync(path.join(study, 'set.json'), JSON.stringify({ schema_version: 1, format: 'long', ...f.set }))
  const { json } = reportRun({ out: study, config, now: NOW })
  assert.equal(json.n.proven, 10)
  assert.equal(JSON.parse(fs.readFileSync(path.join(study, 'report.json'), 'utf8')).schema_version, 1)
  assert.match(fs.readFileSync(path.join(study, 'report.md'), 'utf8'), /^# Reference study/)
  assert.equal(fieldValue(null, rubric.fields[0]), undefined)
})

test('format comes from set.format, not from the short text of a long set', () => {
  const f = fixture()
  f.set.short = '12 kept of 20; the rest too weak'
  assert.equal(build(f).format, 'long')
  f.set.format = 'shorts'
  assert.equal(build(f).format, 'shorts')
})

test('multiples and the multiple line come from set.json, not from a library value of another study', () => {
  const f = fixture()
  f.records[idOf('p', 0)].measures.fields.multiple = { value: 999, v: 1 }
  const r = build(f)
  assert.equal(r.multiples[idOf('p', 0)], 5)
  const m = line(r, 'multiple').value
  assert.ok(m.p75 < 100, `p75 ${m.p75} came from the library value`)
  assert.equal(f.records[idOf('p', 0)].measures.fields.multiple.value, 999)
})

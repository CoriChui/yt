// The report of one study: bars, ranges, groups, within-channel pairs, trending, heatmap, caveats.
// Writes refs/report.json (steps cite its lines as refs:<field>) and refs/report.md (for the owner).
// Only ids, titles, numbers and field values go in either file: never a description, transcript or quote.
import fs from 'node:fs'
import path from 'node:path'

import { consensus, clusterBootstrap, shares, summary } from './stats.mjs'
import { libraryDir, refsConfig, sharedDir, studyDir } from './paths.mjs'
import { loadRubric, readRecord, writeRecord } from './records.mjs'

const LOG_FIELDS = new Set(['multiple', 'views', 'followers'])
const NO_VALUE = new Set(['unclear', 'cannot-tell'])
const PAIR_FIELDS = (rubric) => rubric.fields.filter((f) => f.source === 'tool' && /^(title|thumb)_/.test(f.id))
const ZONES = [['first 10%', 0, 0.1], ['10 to 50%', 0.1, 0.5], ['50 to 90%', 0.5, 0.9], ['last 10%', 0.9, 1.0001]]
const SURVIVORSHIP = 'Winners only: shows what winners share, not what makes a win.'
const sig = (x) => (Number.isFinite(x) ? (Math.abs(x) >= 1000 ? Math.round(x) : Number(x.toPrecision(4))) : x)
const day = (iso) => String(iso ?? '').slice(0, 10)

const stale = (rec, f) => rec && rec.v !== undefined && rec.v < (f.v ?? 1)

/** The value of one rubric field in one video's records, or undefined. Old-rubric values count as missing. */
export function fieldValue(rec, f) {
  const book = f.source === 'tool' ? rec?.measures : f.source === 'model' ? rec?.coded : rec?.deep
  const e = book?.fields?.[f.id]
  // deep.json holds plain values (yt refs deep --collect); the other books hold {value, v}
  if (f.source === 'deep' && e !== null && e !== undefined && !(typeof e === 'object' && !Array.isArray(e) && 'value' in e)) return e
  if (!e || e.value === null || e.value === undefined || stale(e, f)) return undefined
  return e.value
}

// A line for one field over some videos: {field, lane, n, value}, or null when nothing was measured.
function lineFor(f, ids, records, set, cfg, lane) {
  const chan = new Map([...(set.proven ?? []), ...(set.trending ?? [])].map((r) => [r.id, r.channel_id ?? r.id]))
  const rows = ids.map((id) => ({ id, v: fieldValue(records[id], f) })).filter((r) => r.v !== undefined)
  if (f.type === 'number') {
    const num = rows.filter((r) => typeof r.v === 'number' && Number.isFinite(r.v))
    if (!num.length) return null
    const s = summary(num.map((r) => r.v))
    const value = { median: sig(s.median), p25: sig(s.p25), p75: sig(s.p75) }
    const usable = num.filter((r) => !LOG_FIELDS.has(f.id) || r.v > 0)
    const ci = clusterBootstrap(usable.map((r) => ({ value: r.v, cluster: chan.get(r.id) ?? r.id })), { draws: cfg.report.bootstrapDraws, seed: cfg.report.seed, log: LOG_FIELDS.has(f.id) })
    if (ci) value.ci = { lo: sig(ci.lo), hi: sig(ci.hi) }
    return { field: f.id, lane, n: num.length, value }
  }
  if (f.type === 'bool') {
    const b = rows.filter((r) => typeof r.v === 'boolean')
    if (!b.length) return null
    return { field: f.id, lane, n: b.length, value: { share: sig(b.filter((r) => r.v).length / b.length), of: b.length } }
  }
  if (f.type === 'oneof' || f.type === 'list') {
    const all = f.type === 'list' ? rows.flatMap((r) => (Array.isArray(r.v) ? r.v : [])) : rows.map((r) => r.v)
    const vals = all.filter((v) => typeof v === 'string' && !NO_VALUE.has(v))
    if (!vals.length) return null
    const sh = Object.fromEntries(Object.entries(shares(vals)).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => [k, { share: sig(v.share), count: v.n }]))
    const c = consensus(vals, cfg.report.consensus)
    return { field: f.id, lane, n: vals.length, value: { consensus: c ? c.option : 'no consensus', shares: sh, unclear_left_out: all.length - vals.length } }
  }
  return null
}

// Deep fields: a range with n, never a median under 6 videos (3 to 5 is a sketch, not a distribution).
function deepLine(f, ids, records, cfg) {
  const vals = ids.map((id) => fieldValue(records[id], f)).filter((v) => typeof v === 'number' && Number.isFinite(v))
  if (vals.length < cfg.deep.min) return null
  const value = { min: sig(Math.min(...vals)), max: sig(Math.max(...vals)), n: vals.length }
  if (vals.length > 5) value.median = sig(summary(vals).median)
  return { field: f.id, lane: 'proven', n: vals.length, value }
}

const lineFields = (rubric) => rubric.fields.filter((f) => f.source !== 'deep' && ['number', 'bool', 'oneof', 'list'].includes(f.type) && f.id !== 'heatmap_peaks')
const trendingFields = (rubric) => lineFields(rubric).filter((f) => ['reach', 'hook', 'story'].includes(f.group) || /^title_/.test(f.id)).filter((f) => f.id !== 'multiple' && f.id !== 'age_days')

function pairs(set, records, rubric) {
  const byProven = new Map()
  for (const c of set.controls ?? []) (byProven.get(c.of) ?? byProven.set(c.of, []).get(c.of)).push(c.id)
  const num = (v) => (typeof v === 'boolean' ? Number(v) : v)
  const out = []
  for (const f of PAIR_FIELDS(rubric)) {
    let n = 0, higher = 0, lower = 0
    for (const p of set.proven ?? []) {
      const own = num(fieldValue(records[p.id], f))
      const ctl = (byProven.get(p.id) ?? []).map((id) => num(fieldValue(records[id], f))).filter((v) => Number.isFinite(v))
      if (!Number.isFinite(own) || !ctl.length) continue
      const m = summary(ctl).median
      n++
      if (own > m) higher++
      else if (own < m) lower++
    }
    if (n) out.push({ field: f.id, n, outlier_higher: higher, control_higher: lower, equal: n - higher - lower })
  }
  return out
}

function heatmap(ids, records, rubric) {
  const peaksF = rubric.fields.find((f) => f.id === 'heatmap_peaks')
  const kindsF = rubric.fields.find((f) => f.id === 'peak_kinds')
  const openF = rubric.fields.find((f) => f.id === 'heatmap_open_max')
  const zone = (at) => ZONES.find(([, lo, hi]) => at >= lo && at < hi)?.[0]
  const counts = Object.fromEntries(ZONES.map(([z]) => [z, 0]))
  const kinds = {}
  let videos = 0, open = 0, of = 0
  for (const id of ids) {
    const peaks = fieldValue(records[id], peaksF)
    const o = fieldValue(records[id], openF)
    if (typeof o === 'boolean') { of++; if (o) open++ }
    if (!Array.isArray(peaks) || !peaks.length) continue
    videos++
    const k = fieldValue(records[id], kindsF)
    peaks.forEach((at, i) => {
      const z = zone(at)
      if (!z) return
      counts[z]++
      // Kinds are coded in peak order; pair them only when both lists line up.
      if (Array.isArray(k) && k.length === peaks.length && !NO_VALUE.has(k[i])) ((kinds[z] ??= {})[k[i]] = (kinds[z][k[i]] ?? 0) + 1)
    })
  }
  return { n_videos: videos, peaks: ZONES.map(([z]) => ({ zone: z, n: counts[z] })), kinds, open_max: { yes: open, of } }
}

// The multiple belongs to the study (this set's rows), not to the shared library, whose value may come from another study.
function withStudyMultiples(records, set, rubric) {
  const f = rubric.fields.find((x) => x.id === 'multiple')
  const own = new Map([...(set.proven ?? []), ...(set.trending ?? [])].map((r) => [r.id, r.multiple ?? r.ratio]))
  const out = {}
  for (const [id, rec] of Object.entries(records ?? {})) {
    const m = rec?.measures
    if (!m?.fields || !('multiple' in m.fields)) { out[id] = rec; continue }
    const { multiple: _drop, ...rest } = m.fields
    const v = own.get(id)
    out[id] = { ...rec, measures: { ...m, fields: Number.isFinite(v) ? { ...rest, multiple: { value: v, v: f?.v ?? 1 } } : rest } }
  }
  return out
}

/** Builds the report. records: {id: {snapshot, transcript, measures, coded, deep}}; calibration may be null. */
export function buildReport({ set, records: stored, rubric = loadRubric(), calibration = null, cfg, now = Date.now() }) {
  const records = withStudyMultiples(stored, set, rubric)
  const proven = (set.proven ?? []).map((p) => p.id)
  const trendingIds = (set.trending ?? []).map((p) => p.id)
  const weak = new Set(Object.entries(calibration?.fields ?? {}).filter(([, v]) => v?.weak).map(([k]) => k))
  const mark = (l) => (l && weak.has(l.field) ? { ...l, weak: true } : l)
  const fields = lineFields(rubric)

  const lines = []
  for (const f of fields) {
    const l = mark(lineFor(f, proven, records, set, cfg, 'proven'))
    if (l) lines.push({ ref: `refs:${f.id}`, ...l })
  }
  for (const f of rubric.fields.filter((x) => x.source === 'deep')) {
    const l = deepLine(f, proven, records, cfg)
    if (l) lines.push({ ref: `refs:${f.id}`, ...l })
  }
  // Trending is its own lane: a different ref so a fact citing refs:<field> never lands on a trending number.
  for (const f of trendingFields(rubric)) {
    const l = mark(lineFor(f, trendingIds, records, set, cfg, 'trending'))
    if (l) lines.push({ ref: `refs:trending:${f.id}`, ...l })
  }

  const formatF = rubric.fields.find((f) => f.id === 'format')
  const byFormat = new Map()
  for (const id of proven) {
    const v = fieldValue(records[id], formatF)
    if (typeof v === 'string' && !NO_VALUE.has(v)) (byFormat.get(v) ?? byFormat.set(v, []).get(v)).push(id)
  }
  const groups = []
  const group_notes = []
  for (const [format, ids] of [...byFormat].sort((a, b) => b[1].length - a[1].length)) {
    if (ids.length < cfg.report.minGroup) { group_notes.push({ format, n: ids.length, ids }); continue }
    groups.push({ format, n: ids.length, lines: fields.filter((f) => f.id !== 'format').map((f) => mark(lineFor(f, ids, records, set, cfg, 'proven'))).filter(Boolean) })
  }

  const snaps = [...proven, ...trendingIds].map((id) => records[id]?.snapshot).filter(Boolean)
  const dates = snaps.map((s) => day(s.fetched_at)).filter(Boolean).sort()
  const sources = {}
  for (const id of [...proven, ...trendingIds]) { const s = records[id]?.transcript?.source; if (s) sources[s] = (sources[s] ?? 0) + 1 }
  const channels = new Set((set.proven ?? []).map((r) => r.channel_id)).size
  const ctlWith = new Set((set.controls ?? []).filter((c) => records[c.id]?.measures).map((c) => c.id)).size
  const staleCount = new Map()
  for (const id of [...proven, ...trendingIds]) for (const f of rubric.fields) {
    const book = f.source === 'tool' ? records[id]?.measures : f.source === 'model' ? records[id]?.coded : null
    if (stale(book?.fields?.[f.id], f)) staleCount.set(f.id, (staleCount.get(f.id) ?? 0) + 1)
  }

  const caveats = ['Private metrics are missing: click rate, retention, traffic sources.']
  if (dates.length) caveats.push(`Snapshot dates: oldest ${dates[0]}, newest ${dates.at(-1)}. Views keep moving.`)
  if (proven.length < 20) caveats.push(`n under 20: ${proven.length} proven videos. Everything is descriptive.`)
  else caveats.push(`n is ${proven.length} proven videos from ${new Set((set.proven ?? []).map((p) => p.channel_id)).size} channels. Everything is descriptive.`)
  if (group_notes.length) caveats.push(`Groups under ${cfg.report.minGroup} videos are notes only: ${group_notes.map((g) => `${g.format} ${g.n}`).join(', ')}.`)
  if (weak.size) caveats.push(`Weak coded fields (coders disagree, marked weak): ${[...weak].join(', ')}.`)
  if (!calibration?.fields) caveats.push('Coded fields are not yet calibrated: no coder agreement is known.')
  if (Object.keys(sources).length) caveats.push(`Transcripts: ${Object.entries(sources).map(([k, n]) => `${k} ${n}`).join(', ')}.`)
  if ((set.controls ?? []).length && ctlWith < (set.controls ?? []).length) caveats.push(`Control pairs use ${ctlWith} of ${(set.controls ?? []).length} controls; the rest are not fetched.`)
  for (const [id, n] of staleCount) caveats.push(`${id}: ${n} values are from an older rubric and are left out. Code them again.`)
  caveats.push(SURVIVORSHIP)

  const multiples = Object.fromEntries((set.proven ?? []).filter((p) => Number.isFinite(p.multiple)).map((p) => [p.id, p.multiple]))
  const trending = (set.trending ?? []).map((t) => ({
    id: t.id, title: records[t.id]?.snapshot?.title ?? null, age_hours: t.age_hours, views: records[t.id]?.snapshot?.view_count ?? null,
    ratio: t.ratio, velocity: t.velocity,
    format: fieldValue(records[t.id], formatF) ?? null, hook_family: fieldValue(records[t.id], rubric.fields.find((f) => f.id === 'hook_family')) ?? null,
  }))

  return {
    schema_version: 1,
    made_at: new Date(now).toISOString(),
    rubric_version: rubric.version,
    format: set.format ?? 'long',
    n: { proven: proven.length, trending: trendingIds.length, controls: (set.controls ?? []).length, channels },
    lines,
    videos: proven,
    multiples,
    groups,
    group_notes,
    pairs: pairs(set, records, rubric),
    heatmap: heatmap(proven, records, rubric),
    trending,
    caveats,
    cite: Object.fromEntries(lines.map((l) => [l.ref, { lane: l.lane, n: l.n, value: l.value }])),
  }
}

// ---- markdown ----
const fmt = (x) => (typeof x === 'number' ? (Math.abs(x) >= 1000 ? Math.round(x).toLocaleString('en-US') : String(x)) : String(x))
const pct = (x) => `${Math.round(x * 100)}%`
const clean = (s) => String(s).replace(/[—–]/g, '-')

function lineText(l) {
  const v = l.value
  const w = l.weak ? ' (weak)' : ''
  if (v.min !== undefined) return `${l.field}: range ${fmt(v.min)} to ${fmt(v.max)}, n=${v.n}${v.median !== undefined ? `, median ${fmt(v.median)}` : ''}${w}`
  if (v.median !== undefined) return `${l.field}: ${fmt(v.median)} (${fmt(v.p25)} to ${fmt(v.p75)})${v.ci ? `, ci ${fmt(v.ci.lo)} to ${fmt(v.ci.hi)}` : ''}, n=${l.n}${w}`
  if (v.share !== undefined) return `${l.field}: ${pct(v.share)} yes, n=${l.n}${w}`
  const top = Object.entries(v.shares).map(([k, s]) => `${k} ${pct(s.share)}`).join(', ')
  return `${l.field}: ${v.consensus === 'no consensus' ? 'no consensus' : `${v.consensus} (consensus)`}; ${top}; n=${l.n}${w}`
}

/** report.md from a ReportJson. Ids, titles, numbers and values only. */
export function renderReport(r) {
  const out = [`# Reference study`, `Made ${day(r.made_at)}. ${r.format === 'shorts' ? 'Shorts' : 'Long videos'}. Proven ${r.n.proven}, trending ${r.n.trending} (not in bars), controls ${r.n.controls}, channels ${r.n.channels}.`,
    'Bars show median (25th to 75th percentile), ci (bootstrap over channels) and n. Shares leave out unclear. "no consensus" means no option reaches 60%.', '']
  const proven = r.lines.filter((l) => l.lane === 'proven')
  out.push('## Proven lane: bars', ...proven.map((l) => `- ${lineText(l)}`), '')
  if (r.groups.length) {
    out.push('## Groups by format')
    for (const g of r.groups) out.push(`### ${g.format}, n=${g.n}`, ...g.lines.map((l) => `- ${lineText(l)}`))
    out.push('')
  }
  if (r.group_notes.length) out.push('Smaller groups (notes only):', ...r.group_notes.map((g) => `- ${g.format}: ${g.n} videos`), '')
  if (r.pairs.length) out.push('## Against their own channels', 'Each outlier against the median of its channel controls.', ...r.pairs.map((p) => `- ${p.field}: outlier higher in ${p.outlier_higher} of ${p.n}`), '')
  const hm = r.heatmap
  if (hm.n_videos) {
    out.push('## Replay peaks', `${hm.n_videos} videos. Open max: ${hm.open_max.yes} of ${hm.open_max.of}.`, ...hm.peaks.map((p) => `- ${p.zone}: ${p.n} peaks${hm.kinds[p.zone] ? ` (${Object.entries(hm.kinds[p.zone]).map(([k, n]) => `${k} ${n}`).join(', ')})` : ''}`), '')
  }
  out.push('## Trending lane (not in bars)')
  if (!r.trending.length) out.push('- none')
  for (const t of r.trending) out.push(`- ${t.id}: ${t.title ?? 'no title'}, ${t.age_hours} h old, ${fmt(t.views)} views, ratio ${t.ratio}, velocity ${t.velocity}${t.format ? `, ${t.format}` : ''}${t.hook_family ? `, ${t.hook_family}` : ''}`)
  const tl = r.lines.filter((l) => l.lane === 'trending')
  if (tl.length) out.push('', ...tl.map((l) => `- ${lineText(l)}`))
  out.push('', '## Caveats', ...r.caveats.map((c) => `- ${c}`), '')
  return clean(out.join('\n'))
}

// ---- files ----
const read = (dir, name, kind) => readRecord(path.join(dir, name), { kind })

/** Every library record of the set's videos (proven, trending, controls). */
export function loadRecords(config, set) {
  const ids = new Set(['proven', 'trending', 'controls'].flatMap((k) => (set[k] ?? []).map((r) => r.id)))
  const records = {}
  for (const id of ids) {
    const dir = libraryDir(config, id)
    records[id] = { snapshot: read(dir, 'snapshot.json', 'snapshot'), transcript: read(dir, 'transcript.json', 'transcript'), measures: read(dir, 'measures.json', 'measures'), coded: read(dir, 'coded.json', 'coded answers'), deep: read(dir, 'deep.json', 'deep') }
  }
  return records
}

/** yt refs report: reads set.json and the library, writes report.json and report.md in the study folder. */
export function reportRun({ root = null, out = null, config, now = Date.now() }) {
  const dir = studyDir({ root, out })
  const set = readRecord(path.join(dir, 'set.json'), { kind: 'set' })
  if (!set) throw new Error(`yt refs report: no set.json in ${dir}; run yt refs find until it picks the set`)
  const cfg = refsConfig(config)
  const calFile = path.join(sharedDir(config), 'calibration.json')
  const calibration = fs.existsSync(calFile) ? readRecord(calFile, { kind: 'calibration' }) : null
  const json = buildReport({ set, records: loadRecords(config, set), calibration, cfg, now })
  writeRecord(path.join(dir, 'report.json'), json)
  fs.writeFileSync(path.join(dir, 'report.md'), renderReport(json))
  return { json, dir, lines: [`report: ${json.lines.length} lines, ${json.groups.length} groups, ${json.pairs.length} pair fields`, `wrote ${path.join(dir, 'report.json')} and report.md`] }
}

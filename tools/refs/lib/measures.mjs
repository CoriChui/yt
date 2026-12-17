// Per-video measures: numbers and flags the tool computes with no model. measures.json holds them next to the snapshot as
// {schema_version, rubric_version, measured_at, fields: {<id>: {value, v, why?}}}. Text measures (this file) and image
// measures (Task 12) write into the same file, so writeMeasures merges.
import fs from 'node:fs'
import path from 'node:path'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { loadRubric, readRecord, writeRecord } from './records.mjs'

const DAY = 86400000
// This runtime's own model name is added at run time (the repo never writes it literally).
const modelName = () => runtimeName().replace(/^./, c => c.toUpperCase())
const AI_NAMES = ['AI', 'ChatGPT', 'GPT', 'Gemini', 'Grok', 'Copilot', 'LLM', 'Astra', 'Codex', 'Opus']
const TIME_FRAME = /\b\d+\s*(?:hours?|hrs?|days?|weeks?|months?|years?|minutes?|mins?)\b|\b24\s*h\b/i
// Capital I is case-sensitive; the lower-case words also count at the start of a title.
const FIRST_PERSON = /\b(?:I|I'm|I've|[Mm]y|[Mm]e|[Ww]e|[Oo]ur)\b/
const CONTRAST = new Set(['but', 'so', 'because', 'however', 'instead', 'until'])
const PEAK_GAP = 0.05
const OPEN_SHARE = 0.03

export const TEXT_FIELDS = [
  'views', 'multiple', 'age_days', 'likes_per_view', 'comments_per_view', 'followers', 'length_sec',
  'title_chars', 'title_number', 'title_time_frame', 'title_ai_named', 'title_first_person',
  'pace_wpm', 'pace_connectives_contrast', 'pace_connectives_and', 'chapters', 'heatmap_peaks', 'heatmap_open_max',
]

const round = (x, d) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null)
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The 3 highest local maxima at least 5% of the runtime apart, as start / duration, highest first. */
export function heatmapPeaks(heatmap, duration) {
  const pts = heatmap.map((h) => ({ at: h.start / duration, value: h.value }))
  const maxima = pts.filter((p, i) => {
    // The first point of a flat top counts once; a flat run at either end is not a peak.
    const l = i > 0 ? pts[i - 1].value : Infinity
    const r = i < pts.length - 1 ? pts[i + 1].value : Infinity
    if (i === 0) return p.value > r
    return p.value > l && (i === pts.length - 1 ? true : p.value >= r)
  })
  maxima.sort((a, b) => b.value - a.value || a.at - b.at)
  const kept = []
  for (const m of maxima) {
    if (kept.length === 3) break
    if (kept.every((k) => Math.abs(k.at - m.at) >= PEAK_GAP - 1e-9)) kept.push(m)
  }
  return kept.map((k) => round(k.at, 2))
}

const openMax = (heatmap, duration) => {
  const open = heatmap.filter((h) => h.start / duration < OPEN_SHARE).map((h) => h.value)
  return open.length > 0 && Math.max(...open) === Math.max(...heatmap.map((h) => h.value))
}

/** {id: {value, why?}} for every text field. */
export function textMeasureEntries(snapshot, transcript, { multiple = null, now = Date.now(), aiNames = AI_NAMES } = {}) {
  aiNames = [...new Set([...aiNames, modelName()])]
  const out = {}
  const put = (id, value, why) => {
    out[id] = why === undefined ? { value } : { value, why }
  }
  const s = snapshot
  const dur = s.duration
  const views = s.view_count

  put('views', views ?? null)
  if (Number.isFinite(multiple)) put('multiple', round(multiple, 1))
  else put('multiple', null, 'no multiple given')
  put('age_days', s.published_at ? round((now - Date.parse(s.published_at)) / DAY, 1) : null)
  put('likes_per_view', views > 0 && s.like_count != null ? round(s.like_count / views, 5) : null)
  put('comments_per_view', views > 0 && s.comment_count != null ? round(s.comment_count / views, 6) : null)
  put('followers', s.followers ?? null)
  put('length_sec', dur ?? null)

  const title = s.title ?? ''
  const nameRe = new RegExp(`(?<![\\p{L}\\p{N}])(?:${aiNames.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'iu')
  put('title_chars', [...title].length)
  put('title_number', /\b\d/.test(title))
  put('title_time_frame', TIME_FRAME.test(title))
  put('title_ai_named', nameRe.test(title))
  put('title_first_person', FIRST_PERSON.test(title))

  const none = !transcript || !transcript.source || transcript.source === 'none'
  if (none) {
    for (const id of ['pace_wpm', 'pace_connectives_contrast', 'pace_connectives_and']) put(id, null, 'transcript source none')
  } else {
    const text = (transcript.segments ?? []).map((g) => g.text).join(' ')
    const tokens = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []
    const words = Number.isFinite(transcript.words) ? transcript.words : text.split(/\s+/).filter(Boolean).length
    put('pace_wpm', dur > 0 && words > 0 ? round(words / (dur / 60), 1) : null)
    const lang = transcript.language ?? s.language
    if (lang && !/^en/i.test(lang)) {
      put('pace_connectives_contrast', null, 'connectives are English words')
      put('pace_connectives_and', null, 'connectives are English words')
    } else {
      const per1000 = (n) => (words > 0 ? round((n / words) * 1000, 1) : null)
      put('pace_connectives_contrast', per1000(tokens.filter((t) => CONTRAST.has(t)).length))
      put('pace_connectives_and', per1000(tokens.filter((t) => t === 'and').length))
    }
  }

  put('chapters', Array.isArray(s.chapters) ? s.chapters.length : 0)
  const hm = s.heatmap
  if (!Array.isArray(hm) || hm.length === 0 || !(dur > 0)) {
    const why = s.heatmap_reason ?? 'no heatmap'
    put('heatmap_peaks', null, why)
    put('heatmap_open_max', null, why)
  } else {
    put('heatmap_peaks', heatmapPeaks(hm, dur))
    put('heatmap_open_max', openMax(hm, dur))
  }
  return out
}

/** {id: value|null} for every text field. */
export function textMeasures(snapshot, transcript, opts) {
  return Object.fromEntries(Object.entries(textMeasureEntries(snapshot, transcript, opts)).map(([id, e]) => [id, e.value]))
}

const isEntry = (x) => x !== null && typeof x === 'object' && !Array.isArray(x) && 'value' in x

/**
 * Merges fields into <dir>/measures.json, keeping the ones it is not given. A field is a value or {value, why}; it is
 * stored with the rubric's v for that id.
 */
export function writeMeasures(dir, fields, rubric = loadRubric(), { now = Date.now() } = {}) {
  const file = path.join(dir, 'measures.json')
  const old = readRecord(file, { kind: 'measures' })
  const merged = { ...(old?.fields ?? {}) }
  for (const [id, f] of Object.entries(fields)) {
    const rf = rubric.fields.find((x) => x.id === id)
    if (!rf) throw new Error(`yt refs: no rubric field "${id}"`)
    const e = isEntry(f) ? f : { value: f }
    merged[id] = { value: e.value, v: rf.v, ...(e.why !== undefined ? { why: e.why } : {}) }
  }
  fs.mkdirSync(dir, { recursive: true })
  writeRecord(file, {
    schema_version: 1,
    rubric_version: rubric.version,
    measured_at: new Date(now).toISOString().replace(/\.\d+Z$/, 'Z'),
    fields: merged,
  })
}

/**
 * The ids whose stored v is missing or differs from the rubric's, or all of them with refresh. A stored null with a why
 * (no transcript yet, no heatmap yet) is stale too, so it fills in when the input arrives.
 */
export function staleFields(dir, ids, { rubric = loadRubric(), refresh = false } = {}) {
  const want = ids.map((id) => {
    const rf = rubric.fields.find((x) => x.id === id)
    if (!rf) throw new Error(`yt refs: no rubric field "${id}"`)
    return rf
  })
  if (refresh) return [...ids]
  const stored = readRecord(path.join(dir, 'measures.json'), { kind: 'measures' })?.fields ?? {}
  return want.filter((rf) => {
    const e = stored[rf.id]
    return !e || e.v !== rf.v || (e.value === null && e.why !== undefined)
  }).map((rf) => rf.id)
}

/** Runs the text measures for one video and writes the fields that are not done at the rubric's v (all, with refresh). */
export function measureText(dir, snapshot, transcript, { multiple = null, now = Date.now(), aiNames, refresh = false, rubric = loadRubric() } = {}) {
  const todo = staleFields(dir, TEXT_FIELDS, { rubric, refresh })
  if (todo.length === 0) return []
  const all = textMeasureEntries(snapshot, transcript, { multiple, now, aiNames })
  writeMeasures(dir, Object.fromEntries(todo.map((id) => [id, all[id]])), rubric, { now })
  return todo
}

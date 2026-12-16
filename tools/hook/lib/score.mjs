// Scores hook candidates against the angle table in config. The table orders
// the list (the same family order on every run); the bakeoff judges the
// sentences. Pure: callers pass in the table, the pitch and the outlier rows.
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'
import { openingProblems } from '../../core/lib/speech.mjs'
import { loadRubric } from '../../refs/lib/records.mjs'

export const FAMILIES = ['mystery', 'result-show', 'how-to', 'warning', 'personal-stake']
const LEVELS = ['lead', 'maybe', 'title only', 'unproven']
const SIGNALS = ['clicks', 'talk', 'attention']

// Patterns live in JSON, which can't carry flags, so case is ignored here.
const compile = p => new RegExp(p, 'i')

export function isMethodQuestion(sentence, patterns = []) {
  return patterns.some(p => compile(p).test(sentence))
}

export function isAiHeadline(sentence, pattern) {
  return Boolean(pattern) && compile(pattern).test(sentence)
}

// All three signals: safe to lead with. Clicks alone: a title, not a video.
export function verdictFor(signals = {}) {
  const won = SIGNALS.filter(s => signals[s] === 'yes')
  if (won.length === 3) return 'lead'
  if (won.length === 0) return 'unproven'
  if (won.length === 1 && won[0] === 'clicks') return 'title only'
  return 'maybe'
}

export function dropVerdict(v) {
  const i = LEVELS.indexOf(v)
  return i < 0 ? v : LEVELS[Math.min(i + 1, LEVELS.length - 1)]
}

function median(xs) {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b)
  if (!s.length) return null
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

// How each family did in this video's own search, from the agent's title tags.
export function localAngleStats(outliers = [], tags = []) {
  const byId = new Map(outliers.map(o => [o.id, o]))
  const scores = {}
  for (const t of tags) {
    const row = byId.get(t.id)
    if (!row) continue
    ;(scores[t.family] ??= []).push(row.score)
  }
  return Object.fromEntries(Object.entries(scores).map(([f, xs]) => [f, { n: xs.length, median: median(xs) }]))
}

const parse = v => {
  if (typeof v !== 'string') return v ?? null
  try { return JSON.parse(v) } catch { return null }
}

// The refs a pitch can back a fact with. The scout stores evidence and
// packaging as JSON text; packaging.outliers holds evidence objects, or bare
// video ids in old rows.
export function pitchRefs(pitch) {
  const evidence = parse(pitch?.evidence)
  const packaging = parse(pitch?.packaging)
  const evidenceRefs = new Set()
  const outlierIds = new Set()
  for (const e of Array.isArray(evidence) ? evidence : []) {
    if (typeof e?.ref !== 'string') continue
    evidenceRefs.add(e.ref)
    if (e.kind === 'video') outlierIds.add(e.ref)
  }
  for (const o of Array.isArray(packaging?.outliers) ? packaging.outliers : []) {
    const id = typeof o === 'string' ? o : o?.ref
    if (typeof id === 'string' && id) outlierIds.add(id)
  }
  return { evidenceRefs, outlierIds }
}

// refs:<field> must be a line of the reference report; refs:<videoId>#<field> a video in it and a rubric field.
function refsFactOk(rest, refsLines, refsVideos) {
  const h = rest.indexOf('#')
  if (h < 0) return refsLines.has(`refs:${rest}`)
  return refsVideos.has(rest.slice(0, h)) && loadRubric().fields.some(f => f.id === rest.slice(h + 1))
}

// Each problem names the candidate, the fact and the ref. After recording (check
// mode) a planned fact must have become a moment; evidence and outlier facts are
// records that already exist, so they only have to still point at something real.
export function factProblems(candidate, { evidenceRefs, outlierIds, momentIds, mode, refsLines = new Set(), refsVideos = new Set() }) {
  const out = []
  for (const f of candidate.facts ?? []) {
    const ref = String(f.ref ?? '')
    const i = ref.indexOf(':')
    const kind = i < 0 ? '' : ref.slice(0, i)
    const rest = i < 0 ? '' : ref.slice(i + 1)
    let why = null
    if (kind === 'evidence') { if (!evidenceRefs.has(rest)) why = "is not in the pitch's evidence" }
    else if (kind === 'o') { if (!outlierIds.has(rest)) why = "is not in hook/outliers/outliers.json or the pitch's outliers" }
    else if (kind === 'planned') { if (mode === 'check') why = 'is planned, not filmed; after recording it must point at the moment that shows it' }
    else if (kind === 'moment') {
      if (!momentIds) why = 'is a moment id, but there is no moments/moments.json yet'
      else if (!momentIds.has(rest)) why = 'is not in moments/moments.json'
    } else if (kind === 'refs') { if (!refsFactOk(rest, refsLines, refsVideos)) why = 'is not in refs/report.json (run yt refs report)' }
    else why = 'has an unknown kind (use evidence:, o:, planned:, moment: or refs:)'
    if (why) out.push(`${candidate.id}: fact "${f.text}" points at ${ref}, which ${why}`)
  }
  return out
}

function textProblems(c) {
  const out = []
  for (const [where, text] of [['sentence', c.sentence], ['first20', c.first20], ...(c.titles ?? []).map((t, i) => [`title ${i + 1}`, t])]) {
    // Hook candidates live in a video folder, where the product name is fine (owner, 2026-11-23).
    if (findBannedWord(text ?? '', { allowVendorName: true }).length) out.push(`${c.id}: the ${where} names the agent runtime; outward text must not`)
    if (findEmDashes(text ?? '').length) out.push(`${c.id}: the ${where} has an em-dash; use a comma, parentheses or two sentences`)
  }
  return out
}

const order = r => (r.verdict === 'context' ? LEVELS.length : LEVELS.indexOf(r.verdict))

// doc: hook/candidates.json. Returns ranked rows, skipped families and problems.
// refs: { refsLines, refsVideos, setRows } from readRefsReport; set rows count in the family stats only, never as o: ids.
export function scoreCandidates(doc, { table, outliers = [], tags = [], pitch = null, momentIds = null, mode = 'score', speech = null, refs: report = {} }) {
  const refs = { ...pitchRefs(pitch), refsLines: report.refsLines ?? new Set(), refsVideos: report.refsVideos ?? new Set() }
  for (const o of outliers) if (o?.id) refs.outlierIds.add(o.id)
  const have = new Set(outliers.map(o => o?.id))
  const local = localAngleStats([...outliers, ...(report.setRows ?? []).filter(r => !have.has(r.id))], tags)
  const problems = []
  const warnings = []
  const rows = []
  const skipped = []
  const seen = new Set()
  for (const c of doc.candidates ?? []) {
    if (c.family !== undefined) seen.add(c.family)
    // An empty table means the channel has no evidence yet: the family is not checked against it and the row says so.
    const noTable = Object.keys(table.families ?? {}).length === 0
    const fam = noTable ? { lift: null, n: null, signals: {}, note: 'no angle table for this channel' } : table.families?.[c.family]
    if (!fam) { problems.push(c.family === undefined ? `${c.id}: needs a family from the angle table (${Object.keys(table.families).join(', ')})` : `${c.id}: family "${c.family}" is not in the angle table`); continue }
    if (c.skipped) { skipped.push({ id: c.id, family: c.family, skipped: c.skipped }); continue }
    problems.push(...factProblems(c, { ...refs, momentIds, mode }), ...textProblems(c))
    const notes = []
    let verdict = verdictFor(fam.signals)
    let role = 'stake'
    let aiLift = null
    const context = isMethodQuestion(c.sentence, table.methodPatterns)
    // The channel's speech checks (channels/<id>/voice.md) are warnings: they never fail the score. A method question is background for the story, never the hook, so it is not checked.
    if (!context) warnings.push(...openingProblems(c.sentence, speech?.opening).map(p => `${c.id}: the sentence may not sound like the owner's opening (${p.id}): ${p.detail}`))
    if (context) {
      role = 'context'
      verdict = 'context'
      notes.push('a method question: context for the story, never the stake')
    } else if (isAiHeadline(c.sentence, table.aiHeadline?.pattern)) {
      verdict = dropVerdict(verdict)
      aiLift = table.aiHeadline.lift
      notes.push(`AI as the headline: lift ${table.aiHeadline.lift} (n=${table.aiHeadline.n}), one verdict level down`)
    }
    if (fam.note) notes.push(fam.note)
    rows.push({ ...c, lift: fam.lift, n: fam.n, signals: fam.signals, verdict, role, aiLift, notes, local: c.family === undefined ? null : (local[c.family] ?? null) })
  }
  // The families required are the channel's table keys; an empty table requires none.
  for (const f of Object.keys(table.families ?? {})) if (!seen.has(f)) problems.push(`family "${f}" has no candidate; write one or add { "id", "family": "${f}", "skipped": "why" }`)
  rows.sort((a, b) => order(a) - order(b) || (b.lift ?? 0) - (a.lift ?? 0) || a.id.localeCompare(b.id))
  return { rows, skipped, problems, warnings }
}

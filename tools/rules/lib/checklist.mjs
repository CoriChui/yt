// The checklist of the principles a step checks, in three groups, strongest first, printed in batches that fit a cap.
import { GROUPS, formatProblem, groupOf, listed, originOf, strength, tierOf } from './bank.mjs'

const DEFAULT_CAP = 6000

/** Compare two strength keys, strongest first. */
function byStrength(bank) {
  return (a, b) => {
    const x = strength(bank, a)
    const y = strength(bank, b)
    const i = x.findIndex((v, n) => v !== y[n])
    return i === -1 ? a.id.localeCompare(b.id) : y[i] - x[i]
  }
}

const MAX_HOW_WORDS = 14

/** The format note of a line: the principle's `how` for a format it adapts to, cut to 14 words. Empty otherwise. */
function adaptation(p, format) {
  const f = format ? p.formats?.[format] : undefined
  if (f?.fit !== 'adapt' || !f.how?.trim()) return ''
  const how = f.how.trim().split(/\s+/).slice(0, MAX_HOW_WORDS).join(' ').replace(/[.,;:]+$/, '')
  return ` (${format}: ${how})`
}

/**
 * One checklist line: id, the short line, grade and best source tier. A status other than active is shown.
 * With a format, an adapt fit adds how this video should use the line.
 */
export function lineOf(bank, p, format) {
  const status = p.status === 'active' ? '' : ` [${p.status}]`
  const from = originOf(p) === 'study' ? `our data: ${p.stat ?? p.ourData?.note ?? 'no numbers'}` : originOf(p) === 'owner' ? 'owner rule' : `grade ${p.evidence}, ${tierOf(bank, p).best}`
  return `${p.id} ${p.short} (${from})${status}${adaptation(p, format)}`
}

/** The heading line of one checklist group. */
export const groupHeading = (origin) => `${GROUPS[origin].title} (${GROUPS[origin].rule}):`

/**
 * Keeps as many of the lines (already sorted strongest first) as fit in `cap` characters together with the
 * closing lines. `tail(cut)` builds the line that says how many were cut. Returns { kept, cut }.
 */
export function capLines(lines, cap, tail, extra = []) {
  const size = (ls) => ls.join('\n').length
  const fixed = (cut) => [...(cut ? [tail(cut)] : []), ...extra]
  let n = lines.length
  while (n > 0 && size([...lines.slice(0, n), ...fixed(lines.length - n)]) > cap) n--
  return { kept: lines.slice(0, n), cut: lines.length - n }
}

/** The part of the batch line that names the next command. */
const nextBatch = (step, k, of) => (k < of ? `next: yt rules checklist ${step} --batch ${k + 1}` : 'this is the last batch')

/**
 * Packs the grouped lines ([{ origin, line }], in print order) into batches that each fit `cap` characters with their
 * header, group headings and closing lines. A line longer than the cap gets a batch of its own. Returns arrays of items.
 */
function pack(items, cap, fixedSize) {
  const out = []
  let cur = []
  let size = fixedSize
  let origin = null
  for (const it of items) {
    const add = (o) => it.line.length + 1 + (it.origin !== o ? groupHeading(it.origin).length + 1 : 0)
    if (cur.length && size + add(origin) > cap) {
      out.push(cur)
      cur = []
      size = fixedSize
      origin = null
    }
    size += add(origin)
    cur.push(it)
    origin = it.origin
  }
  if (cur.length || !out.length) out.push(cur)
  return out
}

/**
 * The checklist of one step: every active principle of the step's concepts that fits the format and is not contradicted
 * by our data, in three groups (owner, 2026-12-09: "2, apply this to all rules sections"). YouTuber rules (strict), YouTuber
 * notes (weaker tier or grade: judged, a fail is a note) and our data (hints). No line is dropped to fit a size: `lines`
 * holds every one, and every one needs an entry in rules/<step>.json.
 * Concepts the step names that have no bank file yet are listed in `missing`. An unknown format is noted in `notes` and
 * not used as a filter. owner voice-style principles are left out of the script step when the video has a voice style.
 * The printed text is split into batches of at most `cap` characters, so an agent can read it in parts: `text` is batch
 * `batch` (1 by default) of `batches`. cap Infinity prints all of it at once.
 * Returns { lines, strictLines, noteLines, studyLines, batch, batches, missing, notes, text }.
 */
export function checklist(bank, step, { format, voiceStyle, cap = bank.steps?.cap ?? DEFAULT_CAP, batch = 1 } = {}) {
  const concepts = bank.steps?.steps?.[step]
  if (!concepts) throw new Error(`unknown step "${step}" (steps: ${Object.keys(bank.steps?.steps ?? {}).join(', ') || 'none'})`)
  const notes = []
  const note = formatProblem(format)
  if (note) notes.push(note)
  const useFormat = note ? undefined : format
  const missing = concepts.filter((c) => !bank.concepts.includes(c))
  const picked = []
  for (const p of bank.principles.values()) {
    if (!concepts.includes(p.concept)) continue
    if (listed(bank, p, { format: useFormat, voiceStyle: step === 'script' ? voiceStyle : false })) picked.push(p)
  }
  picked.sort(byStrength(bank))
  const of = (g) => picked.filter((p) => groupOf(bank, p) === g).map((p) => lineOf(bank, p, useFormat))
  const strictLines = of('creator')
  const noteLines = of('notes')
  const studyLines = of('study')
  const items = [
    ...strictLines.map((line) => ({ origin: 'creator', line })),
    ...noteLines.map((line) => ({ origin: 'notes', line })),
    ...studyLines.map((line) => ({ origin: 'study', line })),
  ]
  const total = items.length
  const counts = `${strictLines.length} strict, ${noteLines.length} notes, ${studyLines.length} our data`
  const headerOf = (k, n) => `${step}: ${total} lines for ${useFormat ?? 'all formats'} (${counts})${n > 1 ? `, batch ${k} of ${n}` : ''}`
  const extra = missing.length ? [`no bank file yet: ${missing.join(', ')}`] : []
  const footerOf = (k, n) => (n > 1 ? [`batch ${k} of ${n}: every line in every batch needs an entry in rules/${step}.json; ${nextBatch(step, k, n)}`] : [])
  // room for the header and the closing lines at their longest, so packing never runs over the cap
  const fixedSize = [headerOf(99, 99), ...footerOf(99, 99), ...extra].join('\n').length + 1
  const batches = pack(items, cap, fixedSize)
  const n = batches.length
  if (!Number.isInteger(batch) || batch < 1 || batch > n) throw new Error(`no batch ${batch}: the ${step} checklist has ${n} batch${n > 1 ? 'es' : ''}`)
  const out = [headerOf(batch, n)]
  let origin = null
  for (const it of batches[batch - 1]) {
    if (it.origin !== origin) out.push(groupHeading(it.origin))
    out.push(it.line)
    origin = it.origin
  }
  out.push(...extra, ...footerOf(batch, n))
  return {
    lines: items.map((it) => it.line), strictLines, noteLines, studyLines,
    batch, batches: n, missing, notes, text: out.join('\n'),
  }
}

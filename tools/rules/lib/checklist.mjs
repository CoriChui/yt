// Prints a capped checklist of the principles a step should check: eligible ones only, strongest first.
import { GROUPS, eligible, formatProblem, originOf, strength, tierOf } from './bank.mjs'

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
  const from = originOf(p) === 'study' ? `our data: ${p.stat ?? p.ourData?.note ?? 'no numbers'}` : `grade ${p.evidence}, ${tierOf(bank, p).best}`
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

/**
 * The checklist of one step. Concepts the step names that have no bank file yet are listed in `missing`.
 * An unknown format is noted in `notes` and not used as a filter. owner voice-style principles are left out of the
 * script step when the video has a voice style.
 * The text has two groups: YouTuber rules (strict) and our data (hints). `lines` holds both, YouTuber rules first.
 * Returns { lines, creatorLines, studyLines, cut, missing, notes, text }.
 */
export function checklist(bank, step, { format, voiceStyle, cap = bank.steps?.cap ?? DEFAULT_CAP } = {}) {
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
    if (eligible(bank, p, { format: useFormat, voiceStyle: step === 'script' ? voiceStyle : false })) picked.push(p)
  }
  picked.sort(byStrength(bank))
  // Our data lines are few and always kept; the cap cuts the weakest YouTuber rules.
  const study = picked.filter((p) => originOf(p) === 'study')
  const creator = picked.filter((p) => originOf(p) === 'creator')
  const studyLines = study.map((p) => lineOf(bank, p, useFormat))
  const all = creator.map((p) => lineOf(bank, p, useFormat))
  const tailConcepts = (cut) => [...new Set(creator.slice(creator.length - cut).map((p) => p.concept))].join(' or ')
  const extra = missing.length ? [`no bank file yet: ${missing.join(', ')}`] : []
  const headerOf = (n) => `${step}: ${n + studyLines.length} of ${all.length + studyLines.length} lines for ${useFormat ?? 'all formats'}`
  const tail = (c) => `${c} more in the bank (weaker tier or grade): yt rules list ${tailConcepts(c)}`
  const studyBlock = studyLines.length ? [groupHeading('study'), ...studyLines] : []
  const fixedSize = [headerOf(all.length), groupHeading('creator'), ...studyBlock].join('\n').length + 1
  const { kept, cut } = capLines(all, cap - fixedSize, tail, extra)
  const out = [headerOf(kept.length)]
  if (kept.length || cut) out.push(groupHeading('creator'), ...kept)
  if (cut) out.push(tail(cut))
  out.push(...studyBlock, ...extra)
  return { lines: [...kept, ...studyLines], creatorLines: kept, studyLines, cut, missing, notes, text: out.join('\n') }
}

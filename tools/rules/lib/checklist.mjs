// Prints a capped checklist of the principles a step should check: eligible ones only, strongest first.
import { eligible, formatProblem, strength, tierOf } from './bank.mjs'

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

/** One checklist line: id, the short line, grade and best source tier. A status other than active is shown. */
export function lineOf(bank, p) {
  const status = p.status === 'active' ? '' : ` [${p.status}]`
  return `${p.id} ${p.short} (grade ${p.evidence}, ${tierOf(bank, p).best})${status}`
}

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
 * Returns { lines, cut, missing, notes, text }.
 */
export function checklist(bank, step, { format, voiceStyle, cap = bank.steps?.cap ?? DEFAULT_CAP } = {}) {
  const concepts = bank.steps?.steps?.[step]
  if (!concepts) throw new Error(`unknown step "${step}" (steps: ${Object.keys(bank.steps?.steps ?? {}).join(', ') || 'none'})`)
  const notes = []
  const note = formatProblem(format)
  if (note) notes.push(note)
  const useFormat = note ? undefined : format
  const missing = concepts.filter((c) => !bank.concepts.includes(c))
  const seen = new Set()
  const picked = []
  for (const p of bank.principles.values()) {
    if (!concepts.includes(p.concept) || seen.has(p.id)) continue
    seen.add(p.id)
    if (eligible(bank, p, { format: useFormat, voiceStyle: step === 'script' ? voiceStyle : false })) picked.push(p)
  }
  picked.sort(byStrength(bank))
  const all = picked.map((p) => lineOf(bank, p))
  const tailConcepts = (cut) => [...new Set(picked.slice(picked.length - cut).map((p) => p.concept))].join(' or ')
  const extra = missing.length ? [`no bank file yet: ${missing.join(', ')}`] : []
  const { kept, cut } = capLines(all, cap, (c) => `${c} more in the bank: yt rules list ${tailConcepts(c)}`, extra)
  const out = [...kept]
  if (cut) out.push(`${cut} more in the bank: yt rules list ${tailConcepts(cut)}`)
  out.push(...extra)
  return { lines: kept, cut, missing, notes, text: out.join('\n') }
}

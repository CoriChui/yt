// The rules bank: one JSON file per concept, each an array of principles. Loads and checks them,
// resolves ids (new, old R ids, merges) and decides which principles may reach a checklist.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { validateIssues } from '../../core/lib/validate.mjs'

export const RULES_DIR = join(FOUNDATION_ROOT, 'rules')

const TIER_RANK = { staff: 2, top: 1, other: 0 }
const GRADE_RANK = { A: 3, B: 2, C: 1, D: 0 }
export const FORMATS = ['build', 'commentary', 'character']

const readJson = (file, fallback, problems) => {
  if (!existsSync(file)) return fallback
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    problems.push(`${file}: ${e.message}`)
    return fallback
  }
}

/** Reads <dir>/bank/*.json plus sources.json, steps.json and aliases.json. Problems are listed, never thrown. */
export function loadBank(dir = RULES_DIR) {
  const problems = []
  const principles = new Map()
  const concepts = []
  const bankDir = join(dir, 'bank')
  const files = existsSync(bankDir) ? readdirSync(bankDir).filter((f) => f.endsWith('.json')).sort() : []
  for (const file of files) {
    const concept = file.replace(/\.json$/, '')
    concepts.push(concept)
    const list = readJson(join(bankDir, file), [], problems)
    if (!Array.isArray(list)) {
      problems.push(`${file}: must be an array of principles`)
      continue
    }
    for (const p of list) {
      const id = p?.id ?? '(no id)'
      for (const issue of validateIssues('rules-bank', p)) {
        problems.push(`${file}: ${id}: ${issue.message.replace(/^rules-bank\.json: /, '')}`)
      }
      if (principles.has(p?.id)) problems.push(`${file}: ${id}: duplicate id, also in ${principles.get(p.id).file}`)
      else if (p?.id) principles.set(p.id, { ...p, file })
    }
  }
  const sources = readJson(join(dir, 'sources.json'), { videos: {}, speakers: {} }, problems)
  const steps = readJson(join(dir, 'steps.json'), {}, problems)
  const aliases = readJson(join(dir, 'aliases.json'), {}, problems)
  return { principles, concepts, sources, steps, aliases, problems }
}

/** The principle an id points to: a new id, an old R id through the aliases, following mergedInto. Null when none. */
export function resolveId(bank, id) {
  let cur = bank.aliases[id] ?? id
  const seen = new Set()
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    const p = bank.principles.get(cur)
    if (!p) return null
    if (!p.mergedInto) return p
    cur = p.mergedInto
  }
  return null
}

/** The best speaker tier among a principle's sources and the count per tier. An unknown speaker counts as other. */
export function tierOf(bank, p) {
  const counts = { staff: 0, top: 0, other: 0 }
  for (const s of p.sources ?? []) {
    const tier = bank.sources?.speakers?.[s.speaker]?.tier
    counts[Object.hasOwn(counts, tier) ? tier : 'other']++
  }
  const best = counts.staff ? 'staff' : counts.top ? 'top' : 'other'
  return { best, counts }
}

/** A note naming a format value that is not one of FORMATS, or null. Callers print it and use no format filter. */
export function formatProblem(format) {
  return !format || FORMATS.includes(format) ? null : `unknown format "${format}" (known: ${FORMATS.join(', ')}), so no format filter`
}

/**
 * creator (what the YouTubers teach), owner (a call the owner made, always strict) or study (our own view studies,
 * hints). Absent is creator.
 */
export const originOf = (p) => (p.origin === 'study' ? 'study' : p.origin === 'owner' ? 'owner' : 'creator')

/**
 * The three groups a checklist and a fail summary are split into, in the order they print (owner, 2026-12-09: "2, apply
 * this to all rules sections"). creator: the strong YouTuber rules, strict. notes: the weaker YouTuber rules (only an
 * other-tier source, grade C or D, no support in our data), judged with a fail as a note. study: our own data, hints.
 */
export const GROUPS = {
  creator: { title: 'YouTuber rules', rule: 'strict: fix a fail, or the owner waives it' },
  notes: { title: 'YouTuber notes', rule: 'weaker tier or grade: judged, a fail is a note' },
  study: { title: 'Our data', rule: 'hints from our view studies: a fail is a note' },
}

/** Which group a principle belongs to: creator (strict), notes or study. An owner rule is always strict. Needs no video: tier, grade and origin only. */
export function groupOf(bank, p) {
  if (originOf(p) === 'study') return 'study'
  if (originOf(p) === 'owner') return 'creator'
  const best = tierOf(bank, p).best
  return best !== 'other' || p.evidence === 'A' || p.evidence === 'B' || p.ourData?.verdict === 'supported' ? 'creator' : 'notes'
}

/**
 * Whether a principle is on a step's checklist for this format (build, commentary, character), in any group: active,
 * not contradicted by our data, not unfit for the format, and not a voice-style rule when the video has a voice style.
 */
export function listed(bank, p, { format, voiceStyle } = {}) {
  if (p.status !== 'active') return false
  if (p.ourData?.verdict === 'contradicted') return false
  if (format && p.formats?.[format]?.fit === 'no') return false
  if (voiceStyle && p.owner === 'voice-style') return false
  return true
}

/** Whether a principle is on the checklist in a strict or our-data group (listed, and not a YouTuber note). */
export function eligible(bank, p, ctx = {}) {
  return listed(bank, p, ctx) && groupOf(bank, p) !== 'notes'
}

/** Sort key, strongest first when sorted descending: tier rank, grade rank, source count. */
export function strength(bank, p) {
  return [TIER_RANK[tierOf(bank, p).best], GRADE_RANK[p.evidence] ?? 0, p.sources?.length ?? 0]
}

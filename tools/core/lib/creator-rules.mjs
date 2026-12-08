// One stage section of skills/story-principles/creator-rules.md, read from the file. The raw commands that
// skip a slash command (yt hook score, yt packaging candidates) load their section here, print it, and refuse
// a candidates file that does not cite the rule ids it applied. The scout has the same reader for the Idea
// section (scout/src/idea/rules.ts).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { FOUNDATION_ROOT } from './foundation.mjs'
import { loadBank, resolveId } from '../../rules/lib/bank.mjs'

export const RULES_FILE = join(FOUNDATION_ROOT, 'skills', 'story-principles', 'creator-rules.md')

/** { name, text, ids } for one "## <name>" section. Throws when the file or section is missing: a gate must not pass on nothing. */
export function ruleSection(name, file = RULES_FILE) {
  if (!existsSync(file)) throw new Error(`${file} is missing: the ${name} rules cannot be loaded`)
  const part = readFileSync(file, 'utf8').split(/^## /m).slice(1).find(p => p.split('\n')[0].trim() === name)
  if (!part) throw new Error(`${file} has no "${name}" section`)
  const lines = part.split('\n').slice(1)
  return { name, text: lines.join('\n').trim(), ids: lines.flatMap(l => l.match(/^- ([A-Z]{1,2}\d+) \(/)?.[1] ?? []) }
}

/** True when a cited id is a line of the section, or an old or merged id of a principle whose line is. */
function inSection(cited, ids, bank) {
  const id = cited.trim()
  if (ids.includes(id)) return true
  const p = resolveId(bank, id)
  return !!p && (ids.includes(p.id) || ids.includes(p.alias))
}

/**
 * Why a rulesApplied list is refused, or null. `command` and `slash` name the raw command and the slash command that
 * loads the section, so the message says where to go. The section text follows the reason, so a raw run loads it too.
 */
export function citeProblem(cited, section, { command, slash }) {
  const ids = section.ids
  const bank = loadBank()
  let why = null
  if (!Array.isArray(cited) || cited.length === 0) why = `needs "rulesApplied": the ${section.name} rule ids you applied (${ids.join(', ')})`
  else {
    const bad = cited.find(c => typeof c !== 'string' || !inSection(c, ids, bank))
    if (bad !== undefined) why = `"rulesApplied" cites "${bad}", which is not a rule in the ${section.name} section (${ids.join(', ')})`
  }
  if (!why) return null
  return `${why}. ${command} does not load the creator rules by itself: run ${slash}, which reads the ${section.name} section first. The section:\n${section.text}`
}

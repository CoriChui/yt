// The map from every requirement line to the check that holds it, in <video>/shot-requirements.map.json:
//   { "lines": [ { "id": "sr-1a2b3c4d", "text": "...", "check": "machine" | "judge" | "both",
//                  "rules": ["footage-full-width", "video-rule:vr-3"], "why": "one plain sentence" } ] }
// machine: yt cut qa rules (ids from RULES in roughcut/lib/qa-waivers.mjs, or the video's own rules/video-rules.json).
// judge: only a viewer can say; the shot-requirements verdict (lib/verdict.mjs) must answer it. both: a machine check
// covers part and the viewer still judges the rest.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { RULES } from '../../roughcut/lib/qa-waivers.mjs'
import { loadVideoRules } from '../../rules/lib/video-rules.mjs'
import { requirementLines } from './lines.mjs'

export const mapFile = (root) => join(root, 'shot-requirements.map.json')
export const requirementsFile = (root) => join(root, 'shot-requirements.md')
export const CHECKS = ['machine', 'judge', 'both']

export function readMap(root) {
  const f = mapFile(root)
  if (!existsSync(f)) return { lines: [], problems: [] }
  try {
    const doc = JSON.parse(readFileSync(f, 'utf8'))
    return { lines: Array.isArray(doc.lines) ? doc.lines : [], problems: Array.isArray(doc.lines) ? [] : ['shot-requirements.map.json needs a "lines" list'] }
  } catch (e) {
    return { lines: [], problems: [`shot-requirements.map.json does not parse: ${e.message}`] }
  }
}

export const writeMap = (root, lines) => writeFileSync(mapFile(root), `${JSON.stringify({ lines }, null, 2)}\n`)

/** Which ids a machine check may name. */
export function knownRules(root) {
  const own = (() => { try { return loadVideoRules(root).rules.map((r) => `video-rule:${r.id}`) } catch { return [] } })()
  return new Set([...RULES, ...own])
}

/**
 * { lines, unmapped, stale, invalid, judged, ok }. lines: the requirement lines now. unmapped: lines with no entry (the error).
 * stale: entries whose line is gone or reworded. invalid: entries with a bad check, a rule no check knows, or no why.
 */
export function mapStatus(root, { known = knownRules(root) } = {}) {
  const md = existsSync(requirementsFile(root)) ? readFileSync(requirementsFile(root), 'utf8') : null
  if (md === null) return { present: false, lines: [], unmapped: [], stale: [], invalid: [], judged: [], ok: true }
  const lines = requirementLines(md)
  const map = readMap(root)
  const byId = new Map(map.lines.map((e) => [e.id, e]))
  const ids = new Set(lines.map((l) => l.id))
  const unmapped = lines.filter((l) => !byId.has(l.id))
  const stale = map.lines.filter((e) => !ids.has(e.id))
  const invalid = [...map.problems]
  for (const e of map.lines) {
    if (!ids.has(e.id)) continue
    if (!CHECKS.includes(e.check)) { invalid.push(`${e.id}: check must be ${CHECKS.join(', ')}`); continue }
    if (!String(e.why ?? '').trim()) invalid.push(`${e.id}: say why in one sentence`)
    if (e.check !== 'judge') {
      const rules = Array.isArray(e.rules) ? e.rules : []
      if (!rules.length) invalid.push(`${e.id}: a machine check names its rules`)
      for (const r of rules) if (!known.has(r)) invalid.push(`${e.id}: no QA rule "${r}"`)
    }
  }
  const judged = lines.filter((l) => ['judge', 'both'].includes(byId.get(l.id)?.check))
  return { present: true, lines, unmapped, stale, invalid, judged, ok: !unmapped.length && !invalid.length }
}

/** The sentence an error or a doctor line shows. */
export function mapMessage(s) {
  const bits = []
  if (s.unmapped.length) bits.push(`${s.unmapped.length} requirement line${s.unmapped.length > 1 ? 's have' : ' has'} no mapped check: ${s.unmapped.slice(0, 3).map((l) => `${l.id} "${l.text.slice(0, 60)}"`).join('; ')}${s.unmapped.length > 3 ? ` and ${s.unmapped.length - 3} more` : ''}`)
  if (s.invalid.length) bits.push(`bad map entries: ${s.invalid.slice(0, 3).join('; ')}`)
  return bits.length ? `${bits.join('. ')}. Map each in shot-requirements.map.json (yt shotreq list shows them; yt shotreq map <id> --machine <rules> | --judge --why "...")` : null
}

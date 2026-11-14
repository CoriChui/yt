// Which beats are spoken in the owner's clone, and their `synthetic` mark. A beat is cloned when its voice line is one of
// the lines in the sidecar of voice.file (voice-clone.json or voice-revoiced.json, which carry `clone: true`); the booth's
// own reading has no such sidecar. yt voice clone mark lists and writes the marks; lint makes a missing one an error with
// no waiver, and refuses a mark that names an AI vendor (packaging.vendorNames), since the mark's text reaches packaging.
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { sidecarFor } from './clone.mjs'

export const SYNTHETIC_CLONE = "a line in the owner's cloned voice"

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const isMarked = (b) => typeof b?.synthetic === 'string' && b.synthetic.trim() !== ''

/** The cloned lines (normalised text) from the sidecar of voice.file, or [] when voice.file is not a clone reading. */
export function clonedLines({ config, root = null }) {
  if (!config.voice?.file) return []
  const side = sidecarFor(path.resolve(root ?? '.', expandHome(config.voice.file)))
  let j
  try {
    j = JSON.parse(fs.readFileSync(side, 'utf8'))
  } catch {
    return []
  }
  if (j?.clone !== true || !Array.isArray(j.lines)) return []
  return j.lines.map((l) => oneLine(l?.line)).filter(Boolean)
}

/** Indexes of beats whose voice line is cloned and that have no synthetic mark. */
export function unmarkedCloned(raw, lines) {
  const set = new Set(lines.map(oneLine))
  return (Array.isArray(raw?.beats) ? raw.beats : []).flatMap((b, i) => (set.has(oneLine(b?.voice)) && !isMarked(b) ? [i] : []))
}

/** A copy of the cut list with the clone mark on the given beats. */
export function markCloned(raw, idx) {
  const out = structuredClone(raw)
  for (const i of idx) out.beats[i].synthetic = SYNTHETIC_CLONE
  return out
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Lint's errors: a cloned beat with no mark, and a mark that names a vendor (whole word, any case). where(i) names a beat. */
export function cloneMarkProblems(raw, { lines, vendorNames = [], where }) {
  const out = unmarkedCloned(raw, lines).map((i) => `${where(i)}: the line is in the owner's cloned voice and has no synthetic mark; run yt voice clone mark --write (this cannot be waived)`)
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  beats.forEach((b, i) => {
    if (!isMarked(b)) return
    const hit = vendorNames.find((n) => new RegExp(`(?<![\\w-])${escape(n)}(?![\\w-])`, 'i').test(b.synthetic))
    if (hit) out.push(`${where(i)}: synthetic names "${hit}"; say what is synthetic without naming the vendor or the model (it reaches the packaging)`)
  })
  return out
}

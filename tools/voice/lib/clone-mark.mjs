// Which beats are spoken in the owner's clone, and their `synthetic` mark. The sidecar of voice.file (voice-clone.json or
// voice-revoiced.json, which carry `clone: true`) names each cloned line's beat (number and label); the booth's own reading
// has no such sidecar. A beat is found by that identity, not by its text: its label at the recorded number, else the one beat
// with that label, else (an older sidecar with no beat) the beats whose voice line is the recorded text. A beat whose line
// changed after the clone is still cloned, so it still needs the mark, and lint says the text changed. yt voice clone mark
// lists and writes the marks; lint makes a missing one an error with no waiver, and refuses a mark that names an AI vendor
// (packaging.vendorNames), since the mark's text reaches packaging.
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { sidecarFor } from './clone.mjs'

export const SYNTHETIC_CLONE = "a line in the owner's cloned voice"

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const isMarked = (b) => typeof b?.synthetic === 'string' && b.synthetic.trim() !== ''

/** The cloned lines from the sidecar of voice.file, [{ beat, label, line }], or [] when voice.file is not a clone reading. */
export function clonedLines({ config, root = null }) {
  if (!config.voice?.file) return []
  return readingLines(path.resolve(root ?? '.', expandHome(config.voice.file)))
}

/**
 * The cloned lines of one reading file (absolute), from its sidecar: [{ beat, label, line }], or [] when the reading is
 * not a clone (no sidecar, one that does not read, or no clone: true). read is injectable for tests.
 */
export function readingLines(file, { read = (f) => JSON.parse(fs.readFileSync(f, 'utf8')) } = {}) {
  let j
  try {
    j = read(sidecarFor(file))
  } catch {
    return []
  }
  if (j?.clone !== true || !Array.isArray(j.lines)) return []
  return j.lines
    .map((l) => ({ beat: Number.isInteger(l?.beat) && l.beat > 0 ? l.beat : null, label: typeof l?.label === 'string' ? l.label : '', line: oneLine(l?.line) }))
    .filter((l) => l.beat || l.line)
}

/** The beats of one cloned line: by beat number and label, else by label alone, else by text. A plain string is text only. */
function beatsOf(beats, entry) {
  const l = typeof entry === 'string' ? { beat: null, label: '', line: oneLine(entry) } : entry
  if (l.beat) {
    const b = beats[l.beat - 1]
    if (b && (!l.label || b.label === l.label)) return [l.beat - 1]
  }
  if (l.label) {
    const same = beats.flatMap((b, i) => (b?.label === l.label ? [i] : []))
    if (same.length === 1) return same
  }
  return l.line ? beats.flatMap((b, i) => (oneLine(b?.voice) === l.line ? [i] : [])) : []
}

/** Every cloned beat: a Map of beat index -> the text the clone said. */
export function clonedBeats(raw, lines) {
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const out = new Map()
  for (const entry of lines) {
    const said = typeof entry === 'string' ? oneLine(entry) : entry.line
    for (const i of beatsOf(beats, entry)) if (!out.has(i)) out.set(i, said)
  }
  return out
}

/** Indexes of cloned beats that have no synthetic mark. */
export function unmarkedCloned(raw, lines) {
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  return [...clonedBeats(raw, lines).keys()].filter((i) => !isMarked(beats[i])).sort((a, b) => a - b)
}

/** A copy of the cut list with the clone mark on the given beats. */
export function markCloned(raw, idx) {
  const out = structuredClone(raw)
  for (const i of idx) out.beats[i].synthetic = SYNTHETIC_CLONE
  return out
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Lint's errors: a cloned beat with no mark (saying so when its text changed since the clone), and a mark that names a
 * vendor (whole word, any case). where(i) names a beat.
 */
export function cloneMarkProblems(raw, { lines, vendorNames = [], where }) {
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const said = clonedBeats(raw, lines)
  const out = unmarkedCloned(raw, lines).map((i) => {
    const head = `${where(i)}: the line is in the owner's cloned voice and has no synthetic mark;`
    const was = said.get(i)
    if (was && oneLine(beats[i]?.voice) !== was) {
      return `${head} its text changed since the clone (the clone says "${was}"): re-run yt voice clone, or run yt voice clone mark --write to confirm it is still the clone (this cannot be waived)`
    }
    return `${head} run yt voice clone mark --write (this cannot be waived)`
  })
  beats.forEach((b, i) => {
    if (!isMarked(b)) return
    const hit = vendorNames.find((n) => new RegExp(`(?<![\\w-])${escape(n)}(?![\\w-])`, 'i').test(b.synthetic))
    if (hit) out.push(`${where(i)}: synthetic names "${hit}"; say what is synthetic without naming the vendor or the model (it reaches the packaging)`)
  })
  return out
}

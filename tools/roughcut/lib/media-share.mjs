// Beats that share a clip, and clips that belong to another shot. Two warnings for yt cut lint, both from an animated story
// (what-if-boss-ai, 2026-12-08) where a scenario rewrite kept the old shot ids:
//   a media key shared by beats in different states (a new shot, a kept shot, a planned change): pointing the key at a new
//     file changes every beat on it, so one beat's fix silently changes the others. Give the beat its own key: yt cut src.
//   a beat whose clip file carries another shot's id ("S03-01 F-SCREEN" plays S02-01.mp4) and is not marked as a reuse: a
//     new S02 and the built S02 that another day reuses clash. A reuse is said with `reuse: "S02-01"` on the beat, or the
//     editor's note line "built clip S02-01".
// Both read the raw cut list and never throw.
import { basename } from 'node:path'

const SHOT_ID = /^[A-Za-z]{1,4}\d+[-_.]\d+[A-Za-z]?$/
const FILE_ID = /(?:^|[^A-Za-z0-9])([A-Za-z]{1,4}\d+-\d+[A-Za-z]?)(?=[^A-Za-z0-9-]|$)/

/** The shot id a label starts with ("S02-01 F-DESK" -> "S02-01"), or null. */
export function labelShot(label) {
  const first = String(label ?? '').trim().split(/\s+/)[0]
  return first && SHOT_ID.test(first) ? first : null
}

/** The shot id in a clip's file name ("…/shots/S02-01.mp4" -> "S02-01"), or null. */
export function fileShot(file) {
  const m = basename(String(file ?? '')).match(FILE_ID)
  return m ? m[1] : null
}

/** The built shot a beat says it reuses: its `reuse`, else "built clip <id>" in its note, else null. */
export function reuseOf(beat) {
  if (typeof beat?.reuse === 'string' && beat.reuse.trim()) return beat.reuse.trim()
  return String(beat?.note ?? '').match(/\bbuilt clip ([A-Za-z]{1,4}\d+-\d+[A-Za-z]?)\b/)?.[1] ?? null
}

const stateOf = (b) => (typeof b?.standin === 'string' && b.standin.trim() ? `standin: ${b.standin.trim()}` : 'no standin')

/**
 * Warnings for media keys shared by beats whose state differs (standin reason, or none). where(i) places beat i.
 * One warning per key, naming each beat with its state.
 */
export function sharedKeyWarnings(raw, where) {
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const byKey = new Map()
  beats.forEach((b, i) => {
    if (typeof b?.src !== 'string' || !b.src) return
    if (!byKey.has(b.src)) byKey.set(b.src, [])
    byKey.get(b.src).push(i)
  })
  const out = []
  for (const [key, list] of byKey) {
    if (list.length < 2) continue
    const states = new Set(list.map((i) => stateOf(beats[i])))
    if (states.size < 2) continue
    const file = raw?.media?.[key]
    const who = list.map((i) => `${where(i)} (${stateOf(beats[i])})`).join('; ')
    out.push(`media key "${key}"${typeof file === 'string' ? ` (${basename(file)})` : ''} is shared by beats in different states: ${who}. Pointing the key at a new file changes all of them; give one beat its own key with yt cut src <beat> <file>`)
  }
  return out
}

/**
 * Warnings for beats that play a clip named for another shot and are not marked as a reuse of it. where(i) places beat i.
 */
export function shotClashWarnings(raw, where) {
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const media = raw?.media && typeof raw.media === 'object' ? raw.media : {}
  return beats.flatMap((b, i) => {
    const own = labelShot(b?.label)
    const file = typeof b?.src === 'string' ? media[b.src] : null
    const theirs = typeof file === 'string' ? fileShot(file) : null
    if (!own || !theirs || own === theirs || reuseOf(b) === theirs) return []
    return [`${where(i)} plays ${basename(file)}, the clip of shot ${theirs}, and is not marked as a reuse of it. A planned reuse: add "reuse": "${theirs}" to the beat (or "built clip ${theirs}" in its note). A new shot: give it its own clip with yt cut src ${i + 1} <file>`]
  })
}

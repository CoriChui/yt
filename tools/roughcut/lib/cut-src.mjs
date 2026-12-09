// yt cut src <beat> <file> [--in <seconds>]: points one beat at a new clip without touching any other beat. A media key used by
// that beat alone is repointed; a key other beats share is left as it is, and the beat gets a key of its own (its shot id,
// "S02-01", or beat-<n>, made unique). The beat is its number or its label ("S02-01 F-DESK") or the shot id its label
// starts with. Pure: it returns the new cut list and what changed; the command writes it.
import { labelShot } from './media-share.mjs'

/** The index of the beat a word names: a number from 1, an exact label, or the shot id its label starts with. Throws a sentence. */
export function findBeat(beats, word) {
  const w = String(word ?? '').trim()
  if (/^\d+$/.test(w)) {
    const i = Number(w) - 1
    if (i < 0 || i >= beats.length) throw new Error(`there is no beat ${w}; the cut has ${beats.length} beats`)
    return i
  }
  const exact = beats.findIndex((b) => b?.label === w)
  if (exact >= 0) return exact
  const byShot = beats.map((b, i) => (labelShot(b?.label) === w ? i : -1)).filter((i) => i >= 0)
  if (byShot.length === 1) return byShot[0]
  if (byShot.length > 1) throw new Error(`${byShot.length} beats start with ${w} (beats ${byShot.map((i) => i + 1).join(', ')}); name the beat by its number`)
  throw new Error(`no beat is labelled "${w}" or starts with that shot id`)
}

/** A key not in media: the base, else base-2, base-3 and on. */
export function freeKey(media, base) {
  if (!Object.hasOwn(media, base)) return base
  for (let n = 2; ; n++) if (!Object.hasOwn(media, `${base}-${n}`)) return `${base}-${n}`
}

/**
 * The cut list with beat `word` pointed at `file` (and its `in` set when inSec is a number). Returns
 * { raw, beat (1-based), key, created, oldKey, others (1-based beats still on the old key) }. The input is not changed.
 */
export function pointBeat(raw, word, file, { inSec = null } = {}) {
  if (!raw || !Array.isArray(raw.beats)) throw new Error('the cut list has no beats')
  if (typeof file !== 'string' || !file.trim()) throw new Error('give the new clip file')
  const next = structuredClone(raw)
  next.media = next.media && typeof next.media === 'object' ? next.media : {}
  const i = findBeat(next.beats, word)
  const b = next.beats[i]
  if (b.placeholder !== undefined) throw new Error(`beat ${i + 1} "${b.label}" is a placeholder; give it src, in and dur by hand first`)
  const oldKey = typeof b.src === 'string' ? b.src : null
  const others = oldKey ? next.beats.map((x, j) => (j !== i && x?.src === oldKey ? j + 1 : 0)).filter(Boolean) : []
  let key = oldKey
  let created = false
  if (!oldKey || others.length) {
    key = freeKey(next.media, labelShot(b.label) ?? `beat-${i + 1}`)
    created = true
    b.src = key
  }
  next.media[key] = file
  if (inSec !== null) {
    if (!Number.isFinite(inSec) || inSec < 0) throw new Error('--in must be seconds, 0 or more')
    b.in = inSec
  }
  return { raw: next, beat: i + 1, key, created, oldKey, others }
}

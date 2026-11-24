// What the motion shots draw on one beat. A long cut's shot names its beat by number (1-based), by the start of its label,
// or with no beat by its output file (the beat whose media file is <name>.mp4 or <name>.draft.mp4). A Short has one Short
// shot for all its beats (tools/motion/hf/Short), with each beat's pieces in props.beats[n] (its type lines, counter,
// stand-in). Every check that reads a beat's shot text (story, honesty, picture, reading time) reads it here.
import { strings } from './strings.mjs'

// no node:path: scenes bundle this file (through reading.mjs) for the browser
const basename = (p) => String(p).split(/[\\/]/).pop()

/**
 * The 0-based index in `beats` of the beat a shot draws: its number (1-based), the start of a label, or with no beat its output
 * file (the beat whose media file is <name>.mp4 or <name>.draft.mp4, which needs the cut's media map). -1 when none.
 */
export function shotBeatIndex(s, beats, media = null) {
  if (s?.beat === undefined) {
    if (typeof s?.name !== 'string' || !media) return -1
    return beats.findIndex((x) => typeof media[x?.src] === 'string' && ['.mp4', '.draft.mp4'].some((e) => basename(media[x.src]) === `${s.name}${e}`))
  }
  if (typeof s.beat === 'number') return Number.isInteger(s.beat) && s.beat >= 1 && s.beat <= beats.length ? s.beat - 1 : -1
  return beats.findIndex((x) => String(x?.label ?? '').startsWith(s.beat ?? '\u0000'))
}

/**
 * The props that draw beat n (1-based): every shot that draws it, and a Short shot's pieces for it. beats and media: the cut's
 * beats and media map, for shots that name a label or no beat; without beats only a number names a beat.
 */
export function beatShotProps(shots, n, { beats = null, media = null } = {}) {
  const out = []
  for (const s of shots ?? []) {
    if (s?.composition === 'Short') {
      const piece = s.props?.beats?.[n]
      if (piece !== undefined) out.push(piece)
      continue
    }
    const i = beats ? shotBeatIndex(s, beats, media) : s?.beat === n ? n - 1 : -1
    if (i === n - 1 && s?.props !== undefined) out.push(s.props)
  }
  return out
}

/** Every string the shots draw on beat n (1-based), joined with spaces: the text the checks count as on screen. */
export const beatShotText = (shots, n, opts = {}) => beatShotProps(shots, n, opts).flatMap(strings).join(' ')

/**
 * Every motion shot with the number of the beat it draws: [{ beat, shot }]. A Short shot comes once per beat it draws, as a
 * shot whose props are that beat's pieces (so a check on one beat's text reads only that beat's). beats: raw or read beats
 * (`n` is used when a beat has it); media: the cut's media map, for shots that name no beat.
 */
export function beatShotItems(shots, beats, media = null) {
  const out = []
  for (const s of shots ?? []) {
    if (s?.composition === 'Short') {
      for (const [k, piece] of Object.entries(s.props?.beats ?? {})) {
        const i = Number(k) - 1
        if (Number.isInteger(i) && i >= 0 && i < beats.length && piece && typeof piece === 'object') out.push({ beat: beats[i]?.n ?? i + 1, shot: { name: s.name, composition: 'Short', beat: i + 1, props: piece } })
      }
      continue
    }
    const i = shotBeatIndex(s, beats, media)
    if (i >= 0) out.push({ beat: beats[i]?.n ?? i + 1, shot: s })
  }
  return out
}

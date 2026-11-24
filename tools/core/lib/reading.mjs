// How long a viewer needs to read words on screen. One number, used by the story check and QA:
// readingSec(words) is a base plus one second per `readWordsPerSec` words. Provisional until the
// channel's own data replaces it. The settings live in config story.thresholds (readBaseSec,
// readWordsPerSec); a video.json or a cut's own story.thresholds overrides them.
import { beatShotProps } from './beat-shots.mjs'
import { strings } from './strings.mjs'

export const READING = { readBaseSec: 2, readWordsPerSec: 3 }

/** Words as written, split on spaces. A number is one word. */
export const countWords = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean).length

/** Seconds the viewer needs for `words` words. 0 for no words. `th` is story.thresholds. */
export function readingSec(words, th = {}) {
  if (!(words > 0)) return 0
  const base = th.readBaseSec ?? READING.readBaseSec
  const rate = th.readWordsPerSec ?? READING.readWordsPerSec
  return base + words / rate
}

// prop keys whose strings are drawn on screen
const SHOWN = new Set(['text', 'heading', 'line', 'question', 'caption', 'tag', 'label', 'who', 'time', 'name', 'mono', 'title'])

/** Texts a shot draws, from its props. */
export function shownTexts(props) {
  const found = []
  const walk = (v, key) => {
    if (typeof v === 'string') {
      if (SHOWN.has(key) && v.trim() && !v.startsWith('file:') && !v.startsWith('frame:')) found.push(v)
    } else if (Array.isArray(v)) v.forEach(x => walk(x, key))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'theme' && k !== 'format') walk(x, k)
  }
  walk(props, '')
  return [...new Set(found)]
}

/**
 * The words a viewer has to read in beat `n`: a graphic's drawn text (all its shots in motion.json, or a Short shot's
 * pieces for it, core/lib/beat-shots.mjs), a footage beat's `held` label. Never `verify` (proof text for the OCR check,
 * not words the viewer must read) and never the voice. opts: { beats, media } of the cut, for shots that name a label.
 */
export function beatReadText(beat, n, shots = [], opts = {}) {
  if (beat.type === 'graphic') return [...new Set(beatShotProps(shots, n, opts).flatMap(p => shownTexts(p)))].join(' ')
  return strings(beat.held).join(' ')
}

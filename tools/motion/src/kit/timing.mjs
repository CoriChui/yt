// Pure timing helpers of the kit: the overlap sequencer, crowd delays, voice leads, reading holds, arrival pulses, drift.
import { readingSec } from '../../../core/lib/reading.mjs'
import { lerp, ramp } from './ease.mjs'

/**
 * Start times for a run of moves that overlap: the next one starts when the previous is `overlap` (0 to 1) done.
 * Give each its own duration, so the rhythm is uneven (a big card takes longer than a small one).
 */
export const chain = (durs, overlap = 0.65, start = 0) => {
  const out = []
  let a = start
  for (const d of durs) {
    out.push(a)
    a += d * overlap
  }
  return out
}

/** the delay of item i of n in a crowd that fills in `total` seconds (87 tiles in 1.0 s, not 90 ms each) */
export const crowd = (i, n, total = 1) => (i / Math.max(1, n)) * total

/** the narration leads the picture by 100 to 200 ms: the time a thing should appear for a word spoken at `word` */
export const onVoice = (word, lead = 0.15) => Math.max(0, word - lead)

/**
 * How long text the viewer must read stays up once it lands. This is the framework's one reading-time number
 * (tools/core/lib/reading.mjs, config story.thresholds readBaseSec and readWordsPerSec). The reel formula in the reference
 * kit (0.4 s plus 0.33 s a word) is how long text sits in fast showcase reels, not how long a first-time viewer needs.
 * `th` is story.thresholds; leave it out for the defaults.
 */
export const holdFor = (words, th = {}) => readingSec(words, th)

/** 0 to 1 to 0 over `dur` seconds after `at`: an arrival pulse (the outline of the thing that just landed) */
export const bump = (t, at, dur = 0.5) => (t < at || t > at + dur ? 0 : Math.sin(Math.PI * ((t - at) / dur)))

/** a slow creep of `px` over `dur` seconds from `at`, for a held thing (opposite signs on two layers give parallax) */
export const creep = (t, at, dur, px) => lerp(t, at, at + dur, 0, px)

/** speed of a path `pos(t) -> [x, y]` at time t, in px a second, from one frame back */
export const speedOf = (pos, t, fps) => {
  const e = 1 / fps
  const [x1, y1] = pos(t)
  const [x0, y0] = pos(t - e)
  return [Math.abs(x1 - x0) / e, Math.abs(y1 - y0) / e]
}

/** the scale of a scene that drifts at `rate` a second, `t` seconds in */
export const driftScale = (t, rate) => 1 + rate * Math.max(0, t)

/** the opacity of everything that is not marked, given how far the mark has got (0 to 1): a linear crossfade, same frame as what brightens. Designed text holds only, never footage (docs/decisions/0003). */
export const dimLevel = (k, level = 0.3) => 1 - (1 - level) * Math.min(1, Math.max(0, k))

/** the deterministic grain offset (px in a 256 tile) for a frame: it steps every 2 frames, seeded, so a render never differs */
export const grainStep = (frame, seed = 7919) => {
  const k = Math.floor(frame / 2)
  return [(k * seed) % 256, (k * 104729) % 256]
}

/** how marked a line is at t (0 to 1): up over `dur` seconds from `at`, back down from `out`. Same frame for the old line dimming and the new one lighting. */
export const markK = (t, at, out, dur = 0.3) => ramp(t, at, at + dur) * (out === undefined ? 1 : 1 - ramp(t, out, out + dur))

const norm = w => String(w).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu, '')

/**
 * The start of each word of a scene's text, taken from the voice's word times ([{ word, at }] from the `times` prop, seconds from the
 * shot start). Words are matched in order, ignoring case and punctuation: a scene never steps back in the voice, and a word that was not
 * heard gets undefined (the scene then uses its own step, nothing is invented). `from` is where in `times` to start looking (the
 * `next` of the call before), so several pieces of text on one shot share one pass. Returns { starts, next }.
 */
export function startsFor(text, times, from = 0) {
  const words = String(text).split(/\s+/).filter(Boolean)
  if (!Array.isArray(times) || !times.length) return { starts: words.map(() => undefined), next: from }
  let k = from
  const starts = words.map(w => {
    const n = norm(w)
    if (!n) return undefined
    for (let j = k; j < times.length; j++) {
      if (norm(times[j].word) === n) {
        k = j + 1
        return times[j].at
      }
    }
    return undefined
  })
  return { starts, next: k }
}

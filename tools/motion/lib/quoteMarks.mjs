// Which words of a quote light up: `highlight` lists exact phrases; every place one occurs in the words is marked.
// Punctuation does not count in the match ("works." matches "works"). Plain numbers and sets so a test can check them.
// paceOf holds the Quote's pace sums, so the HyperFrames scene and its prop check share one copy.
import { onVoice, startsFor } from './kit/timing.mjs'

const bare = w => w.replace(/[^\p{L}\p{N}']/gu, '').toLowerCase()

/** The word numbers (0-based) of `words` that fall inside one of the phrases. */
export function markedWords(words, phrases = []) {
  const marks = new Set()
  for (const phrase of phrases) {
    const hw = phrase.split(/\s+/).filter(Boolean)
    if (!hw.length) continue
    for (let i = 0; i + hw.length <= words.length; i++) {
      if (hw.every((w, k) => bare(words[i + k]) === bare(w))) for (let k = 0; k < hw.length; k++) marks.add(i + k)
    }
  }
  return marks
}

/**
 * The marked words as runs, [from, to) word numbers, one per place a phrase occurs: runs that overlap merge, runs that only
 * touch stay apart. A run is shown as one piece that never breaks across rows.
 */
export function markedRuns(words, phrases = []) {
  const found = []
  for (const phrase of phrases) {
    const hw = phrase.split(/\s+/).filter(Boolean)
    if (!hw.length) continue
    for (let i = 0; i + hw.length <= words.length; i++) {
      if (hw.every((w, k) => bare(words[i + k]) === bare(w))) found.push([i, i + hw.length])
    }
  }
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const runs = []
  for (const r of found) {
    const last = runs[runs.length - 1]
    if (last && r[0] < last[1]) last[1] = Math.max(last[1], r[1])
    else runs.push([...r])
  }
  return runs
}

/** How many words are on screen at time t: they come in from `start` at `wps` words a second, the first one right at `start`. */
export function wordsShown(t, { start = 0.4, wps = 6, total }) {
  return Math.max(0, Math.min(total, Math.floor((t - start) * wps) + 1))
}

/** The time the last word is in. */
export const doneAt = (total, { start = 0.4, wps = 6 } = {}) => start + (total - 1) / wps

const START = 0.4

/** Whether a voice times list can be read: left out, or a list of { word (text), at (seconds) }. */
export const timesOk = times => !Array.isArray(times) || times.every(t => t !== null && typeof t === 'object' && typeof t.word === 'string' && typeof t.at === 'number')

/**
 * The Quote's pace, with the Remotion Quote's own sums: its words (split on whitespace), when each starts (its voice time less
 * `lead` when it was heard, else 0.4 + i / wps) and `done`, the slower of the wps pace and the last word. Read `times` with
 * timesOk first.
 */
export function paceOf({ text, times, wps = 6 }, lead) {
  const words = String(text).split(/\s+/).filter(Boolean)
  const voice = startsFor(text, times).starts
  const starts = words.map((_, i) => (voice[i] !== undefined ? onVoice(voice[i], lead) : START + i / wps))
  return { words, starts, done: Math.max(doneAt(words.length, { start: START, wps }), ...starts) }
}

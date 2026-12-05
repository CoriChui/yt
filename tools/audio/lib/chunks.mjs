// Word chunks for a Short's captions: one word at a time by default (config shorts.look.captions), from the real voice's
// word times. A chunk too short to read takes the next word (never past maxWords); a chunk shows until the next one starts,
// or until holdSec after its last word when a pause follows; the last one ends with its word.
import { shotsByBeat } from '../../roughcut/lib/shot-beats.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { finalCaptions } from './final-captions.mjs'

/** [{ start, end, words: [text] }] from words [{ word, start, end }] in timeline seconds. */
export function chunkWords(words, { wordsPerChunk = 1, maxWords = 3, minSec = 0.25, holdSec = 0.6 } = {}) {
  const groups = []
  let i = 0
  while (i < words.length) {
    const g = words.slice(i, i + wordsPerChunk)
    i += g.length
    while (i < words.length && g.length < maxWords && g.at(-1).end - g[0].start < minSec) g.push(words[i++])
    groups.push(g)
  }
  return groups.map((g, k) => {
    const next = groups[k + 1]
    const end = next ? Math.min(next[0].start, g.at(-1).end + holdSec) : g.at(-1).end
    return { start: g[0].start, end, words: g.map((x) => x.word) }
  })
}

/** chunkWords as finalCaptions' split: cues carry lines (the chunk's text, for the srt) and words. */
export const chunkSplit = (look) => (words) => chunkWords(words, look).map((c) => ({ ...c, lines: [c.words.join(' ')] }))

const norm = (w) => String(w).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

/**
 * The words the Short shot's type column shows, per Short beat: Map<beat, Set<normalized word>>. A caption would say them twice.
 */
export function typeWords(shots = []) {
  const out = new Map()
  for (const sh of shots.filter((x) => x.composition === 'Short')) {
    for (const [n, b] of Object.entries(sh.props?.beats ?? {})) {
      const set = out.get(+n) ?? new Set()
      for (const t of b.type ?? []) for (const w of String(t.text ?? '').split(/\s+/)) if (norm(w)) set.add(norm(w))
      out.set(+n, set)
    }
  }
  return out
}

/**
 * A Short's caption cues: finalCaptions with word chunks, no caption for a word the Short shot's type column shows on that
 * beat (Ruling 32) only when the captions share the word slot with the column; with the kit's own caption slot
 * (opts.ownSlot, kit.captionSlot set) the cue is the whole spoken phrase, never fragments; none over a Card or Lines beat of a portrait list (their words are the frame's text; both are dropped
 * and reported), the beat's `emphasis` word marked as the accent (once a beat), and the first cue
 * pulled to frame 0 when it starts within look.firstAtMaxSec. opts: finalCaptions' options plus `shots` (the motion list's
 * shots). look: config shorts.look.captions. Returns { cues: [{ start, end, words: [{ text, accent }] }], dropped }.
 */
export function shortCues(words, raw, read, spans, opts, look) {
  const { shots = [], ownSlot = false, ...rest } = opts
  const designed = shotsByBeat(shots, raw.beats)
  const skipBeats = new Set([...designed].filter(([, s]) => ['Card', 'Lines'].includes(s.composition ?? 'Card')).map(([n]) => n))
  const shown = ownSlot ? new Map() : typeWords(shots)
  const skipWord = (beat, w) => shown.get(beat)?.has(norm(w)) ?? false
  const r = finalCaptions(words, raw, read, spans, { ...rest, split: chunkSplit(look), skipBeats, skipWord })
  const starts = timelineStarts(read)
  const used = new Set()
  const cues = r.cues.map((c) => {
    const beat = Math.max(0, starts.findLastIndex((s) => s.start <= c.start + 1e-9))
    const em = raw.beats[beat]?.emphasis
    return {
      start: c.start,
      end: c.end,
      words: c.words.map((t) => {
        const accent = em !== undefined && !used.has(beat) && norm(t) === norm(em)
        if (accent) used.add(beat)
        return { text: t, accent }
      }),
    }
  })
  if (cues.length && cues[0].start > 0 && cues[0].start <= look.firstAtMaxSec) cues[0].start = 0
  return { cues, dropped: r.dropped }
}

/**
 * Every spoken word of a Short on the timeline, for the text block (shorts.style.text mode block): [{ text, start, end }]
 * in timeline seconds, the type column's words included (the block shows them in its key phrase, with the bar under
 * them). Words over a Card or Lines beat are left out, as in shortCues, and the first word is pulled to frame 0 the same
 * way (look.firstAtMaxSec). opts: finalCaptions' options plus `shots`. look: config shorts.look.captions.
 */
export function shortBlockWords(words, raw, read, spans, opts, look = {}) {
  const { shots = [], ...rest } = opts
  const designed = shotsByBeat(shots, raw.beats)
  const skipBeats = new Set([...designed].filter(([, s]) => ['Card', 'Lines'].includes(s.composition ?? 'Card')).map(([n]) => n))
  const one = (ws) => ws.map((w) => ({ start: w.start, end: w.end, word: w.word, lines: [w.word] }))
  const out = finalCaptions(words, raw, read, spans, { ...rest, split: one, skipBeats }).cues.map((c) => ({ text: c.word, start: c.start, end: c.end }))
  if (out.length && out[0].start > 0 && out[0].start <= (look.firstAtMaxSec ?? 0)) out[0].start = 0
  return out
}

/** Where a Short's caption cues for the overlay live: next to its srt, captions.json. */
export const shortCaptionsJson = (srt) => srt.replace(/\.srt$/i, '') + '.json'

// The text view of a cut, written by yt cut qa next to its json: <output>/qa/<cut>-qa.txt. One block per beat:
// timeline time, the voice line, the word times, what a designed shot draws (scene, scalar props, when each
// item comes in) and the text OCR read on screen, then the flags of that beat. It is small on purpose
// (about 12 KB for a short cut). The critic and the QA agent read it first and ask for a frame only where a
// claim has no match here. Times are timeline times (m:ss.s).
import fs from 'node:fs'

import { loadTiming, matchSpans, voicePieces } from '../../audio/lib/retime.mjs'
import { fmtTimeline } from './timeline.mjs'
import { pictureLines } from './qa-pixels.mjs'
import { revealedItems } from './qa-guards.mjs'

const LINE_MAX = 600
const MAX_TEXT_LINES = 15
const cut = (s, n = LINE_MAX) => (String(s).length > n ? `${String(s).slice(0, n - 1)}...` : String(s))
const one = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** Where the text view of a QA run goes, from the base the json and html use. */
export const textFile = (base) => `${base}.txt`

/** Word times as word@seconds (timeline seconds, one decimal). */
export const words = (list) => list.map((w) => `${one(w.word)}@${w.start.toFixed(1)}`).join(' ')

/** What a shot draws: its scene, scalar props, and the size of each list prop. Returns { head, items }. */
export function shotLayout(shot, th = {}) {
  const props = shot?.props ?? {}
  const bits = []
  for (const [k, v] of Object.entries(props)) {
    if (Array.isArray(v)) bits.push(`${k}[${v.length}]`)
    else if (typeof v === 'number' || typeof v === 'boolean') bits.push(`${k}=${v}`)
    else if (typeof v === 'string' && v.length <= 40) bits.push(`${k}=${JSON.stringify(v)}`)
  }
  const items = revealedItems(shot ?? {}, th.guards ?? th).map((it) => `"${one(it.text)}" at ${it.at.toFixed(1)} s`)
  return { head: bits.length ? `${shot?.composition ?? 'scene'}; ${bits.join(' ')}` : shot?.composition ?? 'scene', items }
}

/** The unique lines of text read in a beat's frames, in order, without the burned-in label strip. */
export function beatTextFromFrames(files, lines, pixels) {
  const seen = new Set()
  const out = []
  for (const f of files) {
    for (const l of pictureLines(lines.get(f) ?? [], pixels)) {
      const t = one(l.text)
      if (t && !seen.has(t)) {
        seen.add(t)
        out.push(t)
      }
    }
  }
  return out
}

/** Earlier reads stay for beats this run did not read, while the beat's label is the same. old, fresh: { n: { label, lines } }. */
export function mergeBeatText(old, fresh, beats) {
  const label = new Map(beats.map((b) => [b.n, b.label ?? '']))
  const out = {}
  for (const [n, v] of Object.entries(old ?? {})) if (label.has(Number(n)) && (v.label ?? '') === label.get(Number(n))) out[n] = v
  return { ...out, ...fresh }
}

/**
 * result: the QA result ({ meta, flags, waived }); beats: layout beats; shots: Map(beat n -> motion shot with its
 * defaults merged); words: [{ word, start, end }] in timeline seconds, or null (wordsNote says why); text:
 * { n: lines[] } or { n: { lines } } read from the frames; th: config qa.
 */
export function renderTranscript({ result, beats, shots, words: heard, wordsNote = '', text, th }) {
  const out = []
  const m = result.meta
  out.push(`Cut check text view: ${m.cut}${m.cutHash ? ` (cut ${m.cutHash})` : ''}`)
  out.push(`${m.beats} beats, ${fmtTimeline(m.timelineSec)} long. ${m.counts.error} errors, ${m.counts.warn} warnings. Times are timeline times.`)
  if (!heard && wordsNote) out.push(`Word times: ${wordsNote}`)
  out.push('')
  for (const b of beats) {
    const kind = b.kind === 'placeholder' ? 'placeholder' : b.type ?? 'footage'
    out.push(`Beat ${b.n} "${b.label ?? ''}" ${fmtTimeline(b.tlStart)} to ${fmtTimeline(b.tlEnd)} (${(b.tlEnd - b.tlStart).toFixed(1)} s), ${kind}${b.scene ? `, scene ${b.scene}` : ''}${b.speed && b.speed !== 1 ? `, speed ${b.speed}` : ''}`)
    if (one(b.voice)) out.push(`  voice: ${cut(one(b.voice))}`)
    if (heard) {
      const mine = heard.filter((w) => w.start >= b.tlStart - 1e-6 && w.start < b.tlEnd - 1e-6)
      if (mine.length) out.push(`  words: ${cut(words(mine))}`)
    }
    const shot = shots.get(b.n)
    if (shot) {
      const { head, items } = shotLayout(shot, th)
      out.push(`  layout: ${cut(head)}`)
      if (items.length) out.push(`  comes in: ${cut(items.join(', '))}`)
    }
    const t = text[b.n]
    const lines = Array.isArray(t) ? t : t?.lines
    const shown = lines?.slice(0, MAX_TEXT_LINES) ?? []
    const more = lines && lines.length > shown.length ? ` | (${lines.length - shown.length} more)` : ''
    out.push(`  on screen: ${lines ? (lines.length ? cut(shown.join(' | ') + more) : '(no text)') : '(not read yet)'}`)
    const mine = [...result.flags, ...result.waived.map((f) => ({ ...f, waived: true }))].filter((f) => f.beat === b.n)
    if (mine.length) out.push(`  flags: ${mine.map((f) => `${f.waived ? 'waived ' : ''}${f.severity} ${f.rule}: ${cut(one(f.evidence), 160)}`).join('; ')}`)
  }
  out.push('')
  return out.join('\n')
}

/**
 * Word times on the timeline, from the voice timing (yt audio retime). Returns { words, note }: words null with a plain note
 * when there is no real timed voice. The mapping is the one the final captions use (the voice pieces).
 */
export function timelineWords({ raw, read, config, voiceFile }) {
  let timing
  try {
    timing = loadTiming(config, { voiceFile })
  } catch (e) {
    return { words: null, note: e.message }
  }
  if (!timing) return { words: null, note: 'no voice timing yet (yt audio retime)' }
  try {
    const heard = JSON.parse(fs.readFileSync(timing.words, 'utf8'))
    const a = config.audio ?? {}
    const pieces = voicePieces(raw, read, matchSpans(raw, timing.spans, { config }), { lead: timing.lead ?? a.lead, tail: timing.tail ?? a.tail, joinGap: a.joinGapSec })
    const fps = read.fps
    const out = []
    for (const w of heard) {
      const f = w.start * fps
      const p = pieces.find((x) => f >= x.srcFrame - 1e-6 && f < x.srcFrame + x.durFrames)
      if (p) out.push({ word: w.word, start: p.toTimeline(w.start), end: p.toTimeline(w.end) })
    }
    return { words: out.sort((x, y) => x.start - y.start), note: '' }
  } catch (e) {
    return { words: null, note: `word times not read: ${e.message}` }
  }
}

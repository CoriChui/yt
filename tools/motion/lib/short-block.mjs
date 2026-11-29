// A Short's text block (video.json shorts.style.text, mode "block"): one block of type in one place instead of the type
// column and the caption chunks. In order "voice" the beat's key phrase (its type lines) sits on top in the accent role, the
// spoken chunk under it in ink, and an accent bar runs under the word the voice is saying. In order "spoken" there is no key
// phrase line: only the spoken words, in spoken order, chunk by chunk, each line of a chunk showing when its first word is
// said, and the punch words (the type lines' `accent` lists) in the accent role wherever they fall. One face and one size for the whole block,
// left aligned from text.x, its first line at text.top. Widths are measured from the font file at the block's own weight
// and width axis (fontkit), the same advances the browser draws with, so a line that would leave the safe box wraps at a
// word, and a beat whose longest word alone is too wide is set smaller as a whole. A line is never cut.
//
// Chunks: the beat's spoken words that are not key phrase words, cut at sentence ends and pauses over text.pauseSec and
// around key words, each run split evenly into chunks of at most text.words words. A chunk shows from its first word to
// the next chunk (or the beat's end). The key phrase at a time is the beat's latest type line that has started.
// The bar sits under each word from its start to the next word's; a key word puts it under that word in the key phrase.
import fs from 'node:fs'
import { create } from 'fontkit'

import { faceOf, missingGlyphs } from '../hf/_shared/fonts.mjs'
import { EASE, cubicBezier } from './kit/ease.mjs'
import { ease as styleEase } from './short-time.mjs'

/** Every key of shorts.style.text and its default. Only mode "block" turns the block on. */
export const TEXT_DEFAULTS = Object.freeze({
  mode: 'block',
  face: 'Martian Mono',
  weight: 800,
  stretch: 75,
  size: 140,
  tracking: -0.03,
  lineHeight: 1,
  x: 72,
  top: 460,
  words: 4,
  pauseSec: 0.5,
  // "voice": the key phrase on top and the spoken chunk under it, every piece starting when its time says.
  // "spoken": no key phrase line; the beat's spoken words in spoken order, a line of a chunk showing when its first word is
  // said (top line first), the type lines only naming the punch words (their `accent`, or their words with accent "phrase").
  order: 'voice',
  // "phrase": the whole key phrase (order "voice") or every word of the type lines (order "spoken") is in the accent role.
  // "marked": only the words a type line names in its `accent` list are in the accent role, the rest is ink.
  accent: 'phrase',
  shadow: Object.freeze({ x: 8, y: 8, role: 'stage' }),
  bar: Object.freeze({ on: true, h: 16, gap: 6, moveSec: 0.1 }),
  pop: Object.freeze({ scale: 0.9 }),
})

const SUBS = ['shadow', 'bar', 'pop']

/** The block settings of a style with every default filled in, or null when the style does not use the block. */
export function textOf(style) {
  const t = style?.text
  if (!t || t.mode !== 'block') return null
  const out = { ...TEXT_DEFAULTS, ...t }
  for (const k of SUBS) out[k] = { ...TEXT_DEFAULTS[k], ...(t[k] && typeof t[k] === 'object' ? t[k] : {}) }
  // bar: false is the short way to say bar: { on: false }
  if (t.bar === false) out.bar.on = false
  return out
}

/** Whether a style draws the text block (and so no type column and no caption slot). */
export const isBlock = (style) => textOf(style) !== null

// ---- measuring ----

const FONT_DIR = new URL('../hf/_shared/fonts/', import.meta.url)
const fonts = new Map()

/** The block's face at its weight and width: { face, upm, ascent, descent, cap, advance(ch) } in font units. */
export function metricsOf(text) {
  const key = `${text.face}|${text.weight}|${text.stretch}`
  if (fonts.has(key)) return fonts.get(key)
  const face = faceOf(text.face, 'shorts.style.text.face')
  const font = create(fs.readFileSync(new URL(face.file, FONT_DIR)))
  const axes = font.variationAxes ?? {}
  const coords = {}
  if (axes.wght) coords.wght = text.weight
  if (axes.wdth && face.stretch) coords.wdth = text.stretch
  const f = Object.keys(coords).length ? font.getVariation(coords) : font
  const memo = new Map()
  const m = {
    face,
    upm: font.unitsPerEm,
    ascent: font.ascent,
    descent: font.descent,
    cap: font.capHeight,
    advance(ch) {
      if (!memo.has(ch)) memo.set(ch, f.layout(ch).advanceWidth)
      return memo.get(ch)
    },
  }
  fonts.set(key, m)
  return m
}

/**
 * The width a line takes at `size` px: its advances plus the tracking after every character but the last (the browser
 * adds letter-spacing after the last one too; that trailing space is not ink).
 */
export function lineWidth(s, text, size = text.size) {
  const m = metricsOf(text)
  const chars = Array.from(String(s))
  if (!chars.length) return 0
  const units = chars.reduce((a, ch) => a + m.advance(ch), 0)
  return (units / m.upm) * size + text.tracking * size * (chars.length - 1)
}

/** Where the baseline sits in a line box of `size` px (the browser splits the leading evenly above and below). */
export function baselineOf(text, size = text.size) {
  const m = metricsOf(text)
  const content = ((m.ascent - m.descent) / m.upm) * size
  return (size * text.lineHeight - content) / 2 + (m.ascent / m.upm) * size
}

// ---- words ----

const EDGE = /^[.,;:!?"'“”‘’()[\]…–—]+|[.,;:!?"'“”‘’()[\]…–—]+$/gu
/** A word as the block draws it: capitals, no punctuation at its ends. */
export const shown = (w) => String(w).toUpperCase().replace(EDGE, '')
/** A word as the key phrase match reads it. */
export const norm = (w) => String(w).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
const ENDS = /[.!?;:]["'”’)]*$/u

/** Words wrapped into lines of at most `width` px; a word wider than the line gets a line of its own and is never cut. */
export function wrap(words, text, size, width) {
  const lines = []
  for (const w of words) {
    const last = lines.at(-1)
    if (last && lineWidth([...last, w].join(' '), text, size) <= width + 1e-6) last.push(w)
    else lines.push([w])
  }
  return lines
}

/** The run of spoken words split evenly into chunks of at most max words (5 at 4 is 3 and 2, never 4 and 1). */
export function evenSplit(run, max) {
  const k = Math.ceil(run.length / max)
  const out = []
  let i = 0
  for (let j = 0; j < k; j++) {
    const n = Math.floor(run.length / k) + (j < run.length % k ? 1 : 0)
    out.push(run.slice(i, i + n))
    i += n
  }
  return out
}

/**
 * A beat's spoken words into chunks: [{ start, end, words: [{ text, start, end }] }]. words: the beat's words in time order,
 * { text, start, end } in timeline seconds; keys: the set of key phrase words (norm). A key word ends a run and joins no chunk.
 */
export function chunkBeat(words, keys, text, beatEnd) {
  const runs = []
  let run = []
  const close = () => { if (run.length) runs.push(run); run = [] }
  for (const w of words) {
    if (keys.has(norm(w.text)) || !shown(w.text)) { close(); continue }
    const prev = run.at(-1)
    if (prev && (ENDS.test(prev.text) || w.start - prev.end > text.pauseSec)) close()
    run.push(w)
  }
  close()
  const chunks = runs.flatMap((r) => evenSplit(r, text.words))
  return chunks.map((c, i) => ({ start: c[0].start, end: chunks[i + 1]?.[0].start ?? beatEnd, words: c }))
}

// ---- the plan ----

/**
 * The beats a plan reads, from a Short shot's timing ([{ beat, start, dur }], shortTiming) and its beats prop: each beat's
 * type lines are its key phrases, their at moved onto the timeline.
 */
export const blockBeats = (timing, beats = {}) => timing.map(({ beat, start, dur }) => ({
  beat,
  start,
  end: start + dur,
  key: keyLinesOf(beats?.[beat], start),
  ...blockOf(beats?.[beat]),
}))

/** A beat's type lines on the timeline: [{ text, at, accent? }]. */
export const keyLinesOf = (beat, start) => (beat?.type ?? []).map((l) => ({ text: l.text, at: start + (l.at ?? 0), ...(l.accent ? { accent: l.accent } : {}) }))

/** A beat's own place for the block (its `block` piece): { top?, size?, avoid? }; top is the block's first line instead of text.top, size the beat's type size instead of text.size (a chunk that wraps to three lines in a tight spot fits two at a smaller size), avoid the footage UI the block must not cover. */
export const blockOf = (beat) => {
  const b = beat?.block
  if (!b) return {}
  return { ...(Number.isFinite(b.top) ? { top: b.top } : {}), ...(Number.isFinite(b.size) ? { size: b.size } : {}), ...(Array.isArray(b.avoid) && b.avoid.length ? { avoid: b.avoid } : {}) }
}

/** The faces a page with the block declares: [{ family, weight }]. */
export const blockFaces = (text) => (text ? [{ family: metricsOf(text).face.family, weight: text.weight }] : [])

const R = (v) => Math.round(v * 100) / 100

/**
 * Every piece of the block, per beat. beats: [{ beat, start, end, key: [{ text, at }] }] with at in timeline seconds;
 * words: [{ text, start, end }], every spoken word on the timeline (none before the voice); text: textOf(style).
 * Returns [{ beat, start, end, size, pitch, baseline, keys, chunks, bars }]:
 *   keys:   [{ start, end, text, accent?, lines: [{ text, x, y, w }], words: [{ norm, x, y, w }] }], accent only in marked mode: the
 *           accent words (norm), so the page colours those words and the rest is ink
 *   chunks: [{ start, end, accent?, lines: [{ text, x, y, w, at? }], words: [{ text, start, end, x, y, w }] }], at only in order
 *           "spoken": when the line shows (its first word's start); accent: the punch words (norm) of the beat, in order "spoken"
 *   bars:   [{ start, end, x, y, w, h, move }], move when it slides from the word before instead of cutting to its place; none
 *           with text.bar.on false
 * y is the top of a line box; a key or chunk word's box is its line's. A beat's own `top` (blockBeats) replaces text.top and its
 * `avoid` boxes come back on the beat.
 */
export function blockPlan({ beats, words = [], text, safe }) {
  const width = safe.x1 - text.x - Math.max(0, text.shadow.x)
  return beats.map((b) => {
    const spokenOrder = text.order === 'spoken'
    const typeLines = [...(b.key ?? [])].sort((p, q) => p.at - q.at)
    // spoken order: the type lines only name the punch words; nothing of them is drawn as a line
    const keyLines = spokenOrder ? [] : typeLines
    const punch = spokenOrder
      ? new Set(typeLines.flatMap((l) => (text.accent === 'marked' ? (l.accent ?? []) : String(l.text).split(/\s+/))).flatMap((a) => String(a).split(/\s+/)).map(norm).filter(Boolean))
      : null
    const top = b.top ?? text.top
    const keySet = new Set(keyLines.flatMap((l) => String(l.text).split(/\s+/).map(norm).filter(Boolean)))
    const spoken = words.filter((w) => w.start >= b.start - 1e-9 && w.start < b.end - 1e-9).sort((p, q) => p.start - q.start)
    const chunkWords = chunkBeat(spoken, keySet, text, b.end)
    // one size a beat: the block's size, or smaller when one word alone is wider than the line
    const all = [...keyLines.flatMap((l) => String(l.text).split(/\s+/)), ...spoken.map((w) => w.text)].map(shown).filter(Boolean)
    const widest = Math.max(0, ...all.map((w) => lineWidth(w, text, 1)))
    const baseSize = b.size ?? text.size
    const size = widest > 0 ? Math.min(baseSize, Math.floor(width / widest)) : baseSize
    const pitch = size * text.lineHeight
    const place = (ws, row0) => {
      const rows = wrap(ws, text, size, width)
      const lines = rows.map((r, i) => ({ text: r.join(' '), x: text.x, y: R(top + (row0 + i) * pitch), w: R(lineWidth(r.join(' '), text, size)) }))
      const boxes = rows.flatMap((r, i) => r.map((w, j) => {
        const before = r.slice(0, j).join(' ')
        const x = text.x + (j ? lineWidth(`${before} `, text, size) + text.tracking * size : 0)
        return { word: w, x: R(x), y: lines[i].y, w: R(lineWidth(w, text, size)) }
      }))
      return { lines, boxes, rows }
    }
    const keys = keyLines.map((l, i) => {
      const ws = String(l.text).split(/\s+/).map(shown).filter(Boolean)
      const p = place(ws, 0)
      const marked = text.accent === 'marked' ? (l.accent ?? []).flatMap((a) => String(a).split(/\s+/)).map(norm).filter(Boolean) : null
      return { start: Math.max(b.start, l.at), end: Math.min(b.end, keyLines[i + 1]?.at ?? b.end), text: ws.join(' '), ...(marked ? { accent: marked } : {}), lines: p.lines, words: p.boxes.map((x, k) => ({ norm: norm(String(l.text).split(/\s+/).filter((w) => shown(w))[k]), x: x.x, y: x.y, w: x.w })) }
    }).filter((k) => k.end > k.start)
    const keyRows = Math.max(0, ...keys.map((k) => k.lines.length))
    const chunks = chunkWords.map((c) => {
      const p = place(c.words.map((w) => shown(w.text)), keyRows)
      // spoken order: a line shows when its first word is said
      let at = 0
      const lines = p.lines.map((l, i) => { const first = c.words[at]; at += p.rows[i].length; return spokenOrder ? { ...l, at: first.start } : l })
      return { start: c.start, end: c.end, ...(punch ? { accent: [...punch] } : {}), lines, words: c.words.map((w, k) => ({ text: shown(w.text), start: w.start, end: w.end, x: p.boxes[k].x, y: p.boxes[k].y, w: p.boxes[k].w })) }
    })
    const baseline = baselineOf(text, size)
    const bars = text.bar.on === false ? [] : barsOf({ spoken, keys, chunks, keySet, beatEnd: b.end, baseline, text })
    return { beat: b.beat, start: b.start, end: b.end, size, pitch: R(pitch), baseline: R(baseline), keys, chunks, bars, ...(b.avoid ? { avoid: b.avoid } : {}) }
  })
}

function barsOf({ spoken, keys, chunks, keySet, beatEnd, baseline, text }) {
  const marks = []
  const used = new Map()
  for (const w of spoken) {
    let at = null
    if (keySet.has(norm(w.text))) {
      const k = keys.findLast((x) => x.start <= w.start + 1e-9 && w.start < x.end)
      if (k) {
        const from = used.get(k) ?? -1
        const n = norm(w.text)
        let i = k.words.findIndex((x, j) => j > from && x.norm === n)
        if (i < 0) i = k.words.findIndex((x) => x.norm === n)
        if (i >= 0) { used.set(k, i); at = { box: k.words[i], end: k.end, chunk: null } }
      }
    } else {
      const c = chunks.find((x) => x.words.some((y) => y.start === w.start && y.text === shown(w.text)))
      const box = c?.words.find((y) => y.start === w.start && y.text === shown(w.text))
      if (box) at = { box, end: c.end, chunk: c }
    }
    if (at) marks.push({ start: w.start, ...at })
  }
  const bars = []
  marks.forEach((m, i) => {
    const end = Math.min(m.end, marks[i + 1]?.start ?? beatEnd, beatEnd)
    if (end <= m.start) return
    const prev = bars.at(-1)
    // a new chunk pops in with its bar in place; inside one block the bar slides to the next word
    const fresh = m.chunk && m.chunk.start === m.start
    bars.push({ start: m.start, end, x: m.box.x, y: R(m.box.y + baseline + text.bar.gap), w: m.box.w, h: text.bar.h, move: !!prev && Math.abs(prev.end - m.start) < 1e-6 && !fresh })
  })
  return bars
}

// ---- motion ----

const KIT = { ...EASE, reveal: cubicBezier(0.16, 1, 0.3, 1) }

/**
 * How the block moves: { popSec, moveSec, scale, ease }. The video's motionStyle (video.json) gives the ease and the pop's
 * length (its shortest duration); without one the Short style's easeOut and enterSec do. text.pop.sec overrides the length.
 */
export function blockMotion(text, style, motionStyle = null) {
  const kitEase = motionStyle?.ease && KIT[motionStyle.ease]
  const popSec = text.pop.sec ?? (motionStyle?.durations?.length ? Math.min(...motionStyle.durations) : style.motion.enterSec)
  return { popSec, moveSec: text.bar.moveSec, scale: text.pop.scale, ease: kitEase ?? styleEase(style.motion.easeOut) }
}

// ---- the checks ----

/** The ink boxes of a beat's block, each with its time: [{ what, start, end, x, y, w, h }] with the hard shadow in them. */
export function blockBoxes(p, text) {
  const m = metricsOf(text)
  const cap = (m.cap / m.upm) * p.size
  const sx = Math.max(0, text.shadow.x)
  const sy = Math.max(0, text.shadow.y)
  const lx = Math.min(0, text.shadow.x)
  const line = (what, l, start, end) => ({ what, start, end, x: l.x + lx, y: l.y + p.baseline - cap, w: l.w + sx - lx, h: cap + sy })
  return [
    ...p.keys.flatMap((k) => k.lines.map((l) => line(`the key phrase "${k.text}"`, l, k.start, k.end))),
    ...p.chunks.flatMap((c) => c.lines.map((l) => line(`the chunk "${c.lines.map((x) => x.text).join(' ')}"`, l, l.at ?? c.start, c.end))),
    ...p.bars.map((b) => ({ what: 'the word bar', start: b.start, end: b.end, x: b.x + lx, y: b.y, w: b.w + sx - lx, h: b.h + sy })),
  ]
}

/** The characters of the block's words its face does not draw: [{ beat, text, missing }]. */
export function blockGlyphProblems(plan, text) {
  const face = metricsOf(text).face
  const out = []
  for (const p of plan) {
    for (const s of [...p.keys.map((k) => k.text), ...p.chunks.map((c) => c.lines.map((l) => l.text).join(' '))]) {
      const missing = missingGlyphs(s, face)
      if (missing.length) out.push({ beat: p.beat, text: s, missing })
    }
  }
  return out
}

/** The band the block can take on screen, top and bottom in pixels: from its first line's caps to its lowest box. */
export function blockBand(plan, text) {
  const boxes = plan.flatMap((p) => blockBoxes(p, text))
  if (!boxes.length) return null
  return { y0: Math.min(...boxes.map((b) => b.y)), y1: Math.max(...boxes.map((b) => b.y + b.h)) }
}

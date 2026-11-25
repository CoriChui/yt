// QA for a Short's text block (shorts.style.text mode block, tools/motion/lib/short-block.mjs). The block replaces the type
// column and the caption cues, so the rules that place those (the caption and type parts of shorts-safe-zone, and
// shorts-caption-type) do not apply to it. In their place shorts-text-block holds every line and the word bar inside the
// safe box at their measured width, and names any character the face cannot draw. The OCR caption-zone check reads the
// block's band, minus the block's own words.
import { blockBand, blockBoxes, blockGlyphProblems, blockPlan, norm, textOf } from '../../motion/lib/short-block.mjs'
import { edgeOf } from './qa-shorts.mjs'

const r1 = (v) => Math.round(v * 10) / 10

/**
 * The block's plan for a Short, or null when its style does not use the block. short: the Short shot; beats: [{ n, start,
 * end }] in timeline seconds; words: captions.json words ([{ text, start, end }], none before the voice).
 */
export function shortBlockPlan({ short = null, beats = [], words = [], config }) {
  const text = textOf(config.shorts?.style)
  if (!text) return null
  const key = (n, start) => (short?.props?.beats?.[n]?.type ?? []).map((l) => ({ text: l.text, at: start + (l.at ?? 0) }))
  const plan = blockPlan({ beats: beats.map((b) => ({ beat: b.n, start: b.start, end: b.end, key: key(b.n, b.start) })), words, text, safe: config.shorts.safeBox })
  return { text, plan }
}

/**
 * shorts-text-block, error: a line of the block (a key phrase or a spoken chunk, its hard shadow included) or the word bar
 * runs out of the safe box at its measured width, or the face cannot draw a character of it. A chunk that does not fit
 * wraps at a word and a too-long word shrinks its beat, so a flag here means the block itself is placed wrong (x, top,
 * size or too many lines for the room).
 */
export function checkTextBlock(block, config) {
  if (!block) return []
  const safe = config.shorts.safeBox
  const out = []
  for (const p of block.plan) {
    for (const b of blockBoxes(p, block.text)) {
      const e = edgeOf(b, safe)
      if (!e) continue
      out.push({ beat: p.beat, rule: 'shorts-text-block', severity: 'error', t: b.start, evidence: `${b.what} at ${r1(b.start)} s runs to ${e}; move shorts.style.text x or top, or lower its size` })
      break
    }
  }
  for (const g of blockGlyphProblems(block.plan, block.text)) {
    out.push({ beat: g.beat, rule: 'shorts-text-block', severity: 'error', evidence: `"${g.text}" has ${g.missing.map((c) => `"${c}"`).join(', ')}, which ${block.text.face} does not draw; reword it` })
  }
  return out
}

/** The caption zone for the OCR check in block mode: the block's band as { top, bottom } shares of the frame height. */
export function blockZone(block, height) {
  const band = block && blockBand(block.plan, block.text)
  return band ? { top: band.y0 / height, bottom: band.y1 / height } : null
}

/** Every word the block shows on beat n (its key phrases and chunks), normalised: OCR lines made only of these are the block itself. */
export function blockWordsOf(block, n) {
  const p = block?.plan.find((q) => q.beat === n)
  if (!p) return new Set()
  return new Set([...p.keys.flatMap((k) => k.text.split(/\s+/)), ...p.chunks.flatMap((c) => c.words.map((w) => w.text))].map(norm).filter(Boolean))
}

/** OCR lines that are not the block's own text: a line with a word the block does not show on that beat is content. */
export const notBlockText = (lines, words) => lines.filter((l) => !String(l.text).split(/\s+/).map(norm).filter(Boolean).every((w) => words.has(w)))

// QA for a Short's text block (shorts.style.text mode block, tools/motion/lib/short-block.mjs). The block replaces the type
// column and the caption cues, so the rules that place those (the caption and type parts of shorts-safe-zone, and
// shorts-caption-type) do not apply to it. In their place shorts-text-block holds every line and the word bar inside the
// safe box at their measured width, and names any character the face cannot draw. The OCR caption-zone check reads the
// block's band, minus the block's own words.
import { blockBand, blockBoxes, blockGlyphProblems, blockOf, blockPlan, keyLinesOf, norm, textOf } from '../../motion/lib/short-block.mjs'
import { labelsOf } from '../../motion/lib/short-label.mjs'
import { edgeOf } from './qa-shorts.mjs'

const r1 = (v) => Math.round(v * 10) / 10

/**
 * The block's plan for a Short, or null when its style does not use the block. short: the Short shot; beats: [{ n, start,
 * end }] in timeline seconds; words: captions.json words ([{ text, start, end }], none before the voice).
 */
export function shortBlockPlan({ short = null, beats = [], words = [], labels = {}, config }) {
  const text = textOf(config.shorts?.style)
  if (!text) return null
  const spec = (n) => short?.props?.beats?.[n]
  // a stack panel's label is footage UI the block must keep clear of: it joins the beat's avoid boxes
  const ui = (n) => (labels[n] ?? []).map((l) => ({ x: l.x, y: l.y, w: l.w, h: l.h, what: `the ${l.text} label` }))
  const withLabels = (n) => { const b = blockOf(spec(n)); const avoid = [...(b.avoid ?? []), ...ui(n)]; return avoid.length ? { ...b, avoid } : b }
  const plan = blockPlan({ beats: beats.map((b) => ({ beat: b.n, start: b.start, end: b.end, key: keyLinesOf(spec(b.n), b.start), ...withLabels(b.n) })), words, text, safe: config.shorts.safeBox })
  return { text, plan }
}

/** The panel labels of each stack beat of a cut, by beat number: labelsOf boxes (lib/short-label.mjs). */
export function labelBoxesOf(raw, config) {
  const out = {}
  ;(raw?.beats ?? []).forEach((b, i) => {
    const l = labelsOf(b?.frame, { style: config.shorts?.style, safe: config.shorts?.safeBox, look: config.shorts?.look })
    if (l.length) out[i + 1] = l
  })
  return out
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

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * shorts-block-over-ui, error: a line of the text block (its hard shadow included) covers a box the beat declares as footage
 * UI to keep clear (props.beats[n].block.avoid, design pixels), such as a typed prompt box, while both are on screen. Only a
 * declared box can be found: when footage carries UI under the block's band, declare it, or move the block with block.top.
 */
export function checkBlockOverUi(block) {
  if (!block) return []
  const out = []
  for (const p of block.plan) {
    for (const u of p.avoid ?? []) {
      const hit = blockBoxes(p, block.text).find((b) => b.what !== 'the word bar' && overlap(b, u))
      if (!hit) continue
      out.push({ beat: p.beat, rule: 'shorts-block-over-ui', severity: 'error', t: hit.start, evidence: `${hit.what} at ${r1(hit.start)} s covers ${u.what ?? 'a box of the footage'} (y ${Math.round(hit.y)} to ${Math.round(hit.y + hit.h)} against its y ${u.y} to ${u.y + u.h}); move the block for this beat with block.top, or shorten the line` })
    }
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

/**
 * shorts-label-offset, error: two panel labels of one stack beat (both top-*) sit at
 * different offsets in their panels (more than 2 px apart). labels: labelBoxesOf by beat number. shorts-label-zone, error: a
 * panel label runs below y 1500, the Shorts title zone, (a label never leaves its panel: labelsOf keeps it inside).
 */
export function checkLabelPlacement(labels) {
  const out = []
  for (const [n, ls] of Object.entries(labels ?? {})) {
    const beat = Number(n)
    if (ls.length === 2 && ls[0].side === 'top' && ls[1].side === 'top' && Math.abs(ls[0].off - ls[1].off) > 2) {
      out.push({ beat, rule: 'shorts-label-offset', severity: 'error', evidence: `stack panel labels sit at different offsets in their panels (${ls[0].text} ${Math.round(ls[0].off)} px, ${ls[1].text} ${Math.round(ls[1].off)} px); give both the same pos so they line up` })
    }
    for (const l of ls) {
      if (l.y + l.h > 1500) out.push({ beat, rule: 'shorts-label-zone', severity: 'error', evidence: `the ${l.text} label runs to y ${Math.round(l.y + l.h)}, past y 1500 (the Shorts title zone); move it with pos` })
    }
  }
  return out
}

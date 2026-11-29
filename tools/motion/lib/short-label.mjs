// Panel labels of a Short's stack frame: `frame.top.label` and `frame.bottom.label`, { text, pos? }. The Short scene draws
// them on the page (never in the footage), in the style's plate and the ink role, so a recording's own baked labels can be
// cropped away and the video's look names the panels. Pure: the scene, the props and the QA all read the same boxes.
import { viewBoxes } from '../../roughcut/lib/reframe.mjs'

export const POSITIONS = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
export const LABEL = Object.freeze({ size: 36, margin: 24, maxChars: 24, W: 1080, H: 1920 })
const PANELS = ['top', 'bottom']

/** Every problem of a frame's panel labels, as sentences. */
export function labelProblems(frame) {
  const out = []
  if (!frame || typeof frame !== 'object') return out
  if (frame.mode !== 'stack') {
    if (frame.label !== undefined) out.push('a label is for a stack panel: put it on frame.top or frame.bottom')
    return out
  }
  for (const panel of PANELS) {
    const l = frame[panel]?.label
    if (l === undefined) continue
    if (!l || typeof l.text !== 'string' || !l.text.trim() || l.text.length > LABEL.maxChars) out.push(`${panel} label: text is 1 to ${LABEL.maxChars} characters`)
    if (l?.pos !== undefined && !POSITIONS.includes(l.pos)) out.push(`${panel} label: pos is one of ${POSITIONS.join(', ')}`)
  }
  return out
}

/**
 * The boxes of a stack frame's labels, in page pixels: [{ panel, text, pos, x, y, w, h, size, padX, padY }]. The box is the
 * plate (the text and the style's typePlate padding); the text sits at x + padX, y + padY. It stays inside its panel and the
 * safe box, a margin from the corner it names. Two top-* labels share one offset below their panel tops, the larger; then the one in the lower panel may pass the safe box (never its panel). `off` is that offset. The width is an upper bound (characters x the face's advance x size), as the
 * type kit measures a plate.
 * opts: { style, safe, look } (shorts.style, shorts.safeBox, shorts.look).
 */
export function labelsOf(frame, { style, safe, look }) {
  if (frame?.mode !== 'stack') return []
  const view = viewBoxes({ width: LABEL.W, height: LABEL.H }, 'stack', look)
  const padX = style?.typePlate?.padX ?? 0
  const padY = style?.typePlate?.padY ?? 0
  const advance = style?.face?.advance ?? 0.7
  const rows = []
  for (const panel of PANELS) {
    const l = frame[panel]?.label
    if (!l || typeof l.text !== 'string' || !l.text.trim()) continue
    const text = l.text.trim().toUpperCase()
    const pos = l.pos ?? 'top-left'
    const area = view[panel]
    const w = Math.ceil(text.length * advance * LABEL.size) + 2 * padX
    const h = LABEL.size + 2 * padY
    const x = pos.endsWith('left') ? safe.x0 : safe.x1 - w
    const side = pos.startsWith('top') ? 'top' : 'bottom'
    // the offset from the panel edge the label hangs from, as the safe box forces it
    const off = side === 'top' ? Math.max(area.y, safe.y0) - area.y + LABEL.margin : area.y + area.h - Math.min(area.y + area.h, safe.y1) + LABEL.margin
    rows.push({ panel, text, pos, side, area, x, w, h, off })
  }
  // two top-* labels sit at the same offset below their panel tops: the larger one, which the safe box forces. The lower
  // panel's label may then pass the safe box bottom; it stays in its panel. Bottom-* labels are not matched: the larger offset
  // would lift the top panel's label above the safe box, into the Shorts top UI.
  const out = []
  for (const r of rows) {
    const off = rows.length === 2 && rows[0].side === 'top' && rows[1].side === 'top' ? Math.max(rows[0].off, rows[1].off) : r.off
    const y = r.side === 'top' ? r.area.y + off : r.area.y + r.area.h - off - r.h
    out.push({ panel: r.panel, text: r.text, pos: r.pos, x: r.x, y, w: r.w, h: r.h, size: LABEL.size, padX, padY, side: r.side, off })
  }
  return out
}

// Dot's hands with fingers (owner 2026-11-26: hand sheet, styles B and D tried in a test shot). A hand is drawn at the
// arm's end, turned along the arm's last bend: glove (B) is a black palm with four fingers and a thumb, lines (D) three
// finger lines and a thumb, no palm. Each grip is a set of fingers in the hand's own frame (x forward along the arm,
// y to its side), from the hand sheet (scratchpad/hands/sheet.mjs). Plain ES module, bundled into the page.
const r = n => Math.round(n * 100) / 100
const F = (b, c, t) => [b, c, t]
export const GRIPS = Object.freeze({
  rest: { fingers: [F([16, -7], [26, -8], [30, -3]), F([18, -2], [30, -2], [33, 4]), F([18, 3], [29, 4], [31, 9]), F([16, 8], [24, 10], [25, 14])], thumb: F([8, -9], [14, -17], [21, -17]) },
  grip: { fingers: [F([16, -8], [30, -10], [30, 2]), F([18, -3], [33, -4], [32, 8]), F([18, 2], [32, 2], [31, 13]), F([16, 7], [28, 8], [27, 17])], thumb: F([8, -9], [12, -16], [18, -18]) },
  hold: { fingers: [F([16, -6], [26, -8], [27, 0]), F([17, -1], [28, -1], [27, 6]), F([16, 4], [26, 6], [24, 11]), F([14, 8], [22, 11], [19, 15])], thumb: F([10, -8], [16, -16], [24, -13]) },
  flat: { fingers: [F([16, -6], [30, -6], [42, -4]), F([17, -2], [32, -1], [45, 1]), F([17, 2], [31, 3], [43, 6]), F([15, 6], [27, 7], [37, 10])], thumb: F([8, -8], [16, -14], [26, -14]) },
  pinch: { fingers: [F([16, -5], [32, -10], [40, -2]), F([16, 0], [22, 4], [18, 6]), F([15, 4], [20, 8], [16, 9]), F([13, 7], [18, 10], [14, 11])], thumb: F([8, -8], [24, 6], [40, 1]) },
  // the pinch about to close: finger and thumb tips apart, either side of the crumb
  pinchOpen: { fingers: [F([16, -5], [34, -14], [44, -9]), F([16, 0], [22, 4], [18, 6]), F([15, 4], [20, 8], [16, 9]), F([13, 7], [18, 10], [14, 11])], thumb: F([8, -8], [26, 12], [42, 9]) },
  // round the back of a controller seen from behind (owner 2026-11-27): the index on the trigger at the top edge, the thumb
  // over the top, the other three fingers down the grip. In both hands y runs up the screen, x toward the controller's middle
  wrap: { fingers: [F([11, 6], [14, 13], [17, 20]), F([14, 0], [21, -2], [23, -9]), F([13, -4], [19, -7], [21, -14]), F([11, -7], [16, -11], [17, -17])], thumb: F([8, 9], [13, 13], [20, 16]) },
  point: { fingers: [F([16, -4], [32, -4], [46, -4]), F([16, 0], [22, 5], [17, 6]), F([15, 4], [20, 8], [15, 9]), F([13, 7], [18, 10], [13, 10])], thumb: F([9, -7], [16, -2], [18, 3]) },
})
/** where a pinch's tips meet, in the hand's frame (the crumb it holds) */
export const PINCH_TIP = Object.freeze([40, -1])
export const HAND_STYLES = Object.freeze(['glove', 'lines'])
/** how big a hand is against the sheet's (drawing units of the canonical figure) and its line weights */
export const SIZE = { glove: 1.1, lines: 1.0 }
export const FINGER_WIDTH = Object.freeze({ glove: 5.5, lines: 3.4 })

/**
 * The hand's palm and fingers as paths: `style` glove or lines, `grip` a GRIPS name, at the wrist `w`, pointing `angle`
 * degrees, `flip` mirroring its side (the left hand), `scale` x its size (a close-up), `lift` { i, k } (or a list of them) finger i raised k of
 * the way (a tap: its tip goes up on screen, its middle half as far). Lines draw three fingers and the thumb.
 */
export function handShape(style, grip, w, angle, flip, scale = 1, lift = null) {
  const g = GRIPS[grip] ?? GRIPS.rest, k = (SIZE[style] ?? 1) * scale
  const a = angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), side = flip ? -1 : 1
  const at = ([x, y]) => `${r(w.x + k * (x * c - side * y * s))} ${r(w.y + k * (x * s + side * y * c))}`
  const pt = ([x, y], up = 0) => ({ x: w.x + k * (x * c - side * y * s), y: w.y + k * (x * s + side * y * c) - up })
  const p2 = q => `${r(q.x)} ${r(q.y)}`
  const UP = 14 * k
  const lifts = lift == null ? [] : [lift].flat()
  const curve = ([b, m, t], i) => { const up = UP * (lifts.find(f => f.i === i)?.k ?? 0); return `M${p2(pt(b))} Q${p2(pt(m, up / 2))} ${p2(pt(t, up))}` }
  const fingers = (style === 'lines' ? g.fingers.slice(0, 3) : g.fingers)
  const out = { fingers: [...fingers, g.thumb].map(curve).join(' '), palm: '' }
  if (style === 'glove') {
    // the palm: an ellipse 12 x 10 about (11, 0) in the hand's frame, as a path
    const pts = Array.from({ length: 16 }, (_, i) => { const t = i * Math.PI / 8; return grip === 'wrap' ? at([9 + 11 * Math.cos(t), 9 * Math.sin(t)]) : at([11 + 12 * Math.cos(t), 10 * Math.sin(t)]) })
    out.palm = `M${pts.join(' L')} Z`
  }
  return out
}

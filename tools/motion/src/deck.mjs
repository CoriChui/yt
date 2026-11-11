// Card deck maths: one card in front, the rest stacked behind it. Card i sits at position i - progress:
// 0 is the front, 1..3 are the stack behind, below 0 it has slid away. Plain numbers so a test can check them.
// Offsets are in design units (the 1920 x 1080 box of parts.tsx), tilt in degrees.
const clamp01 = x => Math.min(1, Math.max(0, x))
const easeOutCubic = x => 1 - (1 - x) ** 3

/** Progress is -1 before the first card rises and n-1 after the last one has. Transition k ends at ends[k] and lasts `dur`. */
export function deckProgress(t, ends, dur = 0.4) {
  let p = -1
  for (const end of ends) p += easeOutCubic(clamp01((t - (end - dur)) / dur))
  return p
}

/** how many cards are still stacked behind the front one (3 for the first of four, 0 for the last) */
export function deckBehind(progress, n) {
  return Math.max(0, n - 1 - Math.round(progress))
}

const lerp = (xs, ys, x) => {
  if (x <= xs[0]) return ys[0]
  for (let k = 1; k < xs.length; k++) if (x <= xs[k]) return ys[k - 1] + ((ys[k] - ys[k - 1]) * (x - xs[k - 1])) / (xs[k] - xs[k - 1])
  return ys[ys.length - 1]
}

// front card, then the stack behind it
const POS = [0, 1, 2, 3, 4]
// every card is opaque; the fourth stack slot sits exactly behind the third so it only ever shows as a card edge
const X = [0, 28, 52, -26, -26]
const Y = [0, -22, -40, 18, 18]
const ROT = [-1, 2.2, 4, -2.5, -2.5]
const SHADE = [0, 0.12, 0.28, 0.4, 0.4]

/** the card's place and size in the design box: the card is 880 of 1080 tall and the stack behind it reaches about 95 percent (full height) */
export const CARD = { left: 200, top: 119, w: 1520, h: 880 }

/** where a card at position `pos` is drawn; a negative pos slides it off to the left with a slight spin */
export function deckPose(pos) {
  if (pos >= 0) return { x: lerp(POS, X, pos), y: lerp(POS, Y, pos), rot: lerp(POS, ROT, pos), opacity: 1, shade: lerp(POS, SHADE, pos), content: 1 }
  const q = clamp01(-pos)
  return { x: -q * 1800, y: q * 60, rot: -1 - q * 9, opacity: 1, shade: 0, content: 1 }
}

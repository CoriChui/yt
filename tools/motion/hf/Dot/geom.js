// Dot's geometry, shared by the Node side (parts.mjs, the tests) and the page (draw.js). Plain ES module: no Node APIs,
// no colours. Numbers are in the canonical drawing's units (channels/story/dot/dot-canonical.svg).

/** A number with at most one decimal, as SVG text. */
export const fmt = n => String(Math.round(n * 10) / 10)

/** A quadratic limb through a bend point: shoulder to hand, or hip to foot. */
export function limbPath(from, bend, to) {
  return `M${fmt(from.x)} ${fmt(from.y)} Q${fmt(bend.x)} ${fmt(bend.y)} ${fmt(to.x)} ${fmt(to.y)}`
}

/** A closed ellipse as one path (a filled mouth shape). */
export function ellipsePath(cx, cy, rx, ry) {
  return `M${fmt(cx - rx)} ${fmt(cy)} A${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx + rx)} ${fmt(cy)} A${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx - rx)} ${fmt(cy)} Z`
}

/**
 * A flat-top eye (CHARACTER.md): the white is the shape under the lid line, the rim is the lower arc only, and the lid
 * is a straight line. `lid` null (or above the eye) is a fully open eye: a circle with no lid line. A lid at the bottom
 * leaves a sliver, never nothing, so a blink reads as a line.
 */
export function eyeShapes({ cx, cy, r, lid }) {
  if (lid === null || lid === undefined || lid <= cy - r) {
    const circle = ellipsePath(cx, cy, r, r)
    return { white: circle, rim: circle, lidLine: '' }
  }
  const y = Math.min(lid, cy + r - 1.5)
  const dx = Math.sqrt(Math.max(0, r * r - (y - cy) ** 2))
  const large = y < cy ? 1 : 0
  const arc = `M${fmt(cx - dx)} ${fmt(y)} A${fmt(r)} ${fmt(r)} 0 ${large} 0 ${fmt(cx + dx)} ${fmt(y)}`
  return { white: `${arc} Z`, rim: arc, lidLine: `M${fmt(cx - dx)} ${fmt(y)} L${fmt(cx + dx)} ${fmt(y)}` }
}

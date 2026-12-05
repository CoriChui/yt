// The trace rig's figure: a traced body (outline, collar, tie) or a canonical body mapped onto the drawn body's box, two-segment
// arms (limb.mjs) with gloves from the video's library (trace.gloves), and foreshortened legs (a short line into an upright
// sole). Markup builders shared by node and the page. Colours come in as C = { ink, body, paper } (the channel's look).
import { armD, soleD } from './limb.mjs'
const f = v => (Math.round(v * 100) / 100).toString()
/** a glove's transform: wrist at W, turned th degrees, s px per glove unit; the left drawings are stored mirrored (y flip) */
export const gloveTf = g => { const ys = (g.key.endsWith('.l') !== !!g.flip) ? -1 : 1; return `translate(${f(g.W[0])} ${f(g.W[1])}) rotate(${f(g.th)}) scale(${f(g.s)} ${f(ys * g.s)})` }
export function gloveSvg(g, GL, C) {
  const d = GL[g.key]; return `<g transform="${gloveTf(g)}"><path d="${d.d}" fill="${C.ink}" stroke="none"/>${d.crease ? `<path d="${d.crease}" fill="${C.paper}" stroke="none"/>` : ''}</g>`
}
/** a small prop held in the pinch's hole: an ink lens with a paper crease, its long axis along the glove (glove units) */
export function heldSvg(g, GL, C, b = { rx: 6.2, ry: 4.4, rot: 0 }) {
  const a = GL[g.key].at
  return `<g transform="${gloveTf(g)}"><g transform="translate(${a[0]} ${a[1]}) rotate(${b.rot ?? 0})"><ellipse rx="${b.rx}" ry="${b.ry}" fill="${C.ink}" stroke="none"/>`
    + `<path d="M${-b.rx * 0.75} 0.6 C${-b.rx * 0.25} -1.6 ${b.rx * 0.25} 1.6 ${b.rx * 0.75} -0.6" fill="none" stroke="${C.paper}" stroke-width="1.5" stroke-linecap="round"/></g></g>`
}
export const armSvg = a => `<path d="${armD(a.S, a.E, a.W, a.r, a.bu, a.bf)}" fill="none"/>`
export const legSvg = (l, C) => `<path d="${armD(l.hip, [(l.hip[0] + l.ankle[0]) / 2, (l.hip[1] + l.ankle[1]) / 2], l.ankle, 0, l.bow, 0)}" fill="none"/>`
  + `<path d="${soleD(l.sole.c, l.sole.a1, l.sole.a2, l.sole.b, l.sole.n, l.sole.rot)}" fill="${C.ink}" stroke="none"/>`
/** the pieces behind the body (legs, the floor arm) and in front (the reaching arm, its glove and the held prop) */
export function backSvg(p, GL, C) { return legSvg(p.legs.l, C) + legSvg(p.legs.r, C) + armSvg(p.floor) + gloveSvg(p.floor.glove, GL, C) }
export function frontSvg(p, GL, C) { return p.reach ? armSvg(p.reach) + gloveSvg(p.reach.glove, GL, C) + (p.reach.noProp || GL[p.reach.glove.key]?.ownBean ? '' : heldSvg(p.reach.glove, GL, C, p.reach.propShape)) : '' }
/** a closed smooth path through points (Catmull-Rom as cubics) */
export function closedD(P) {
  const n = P.length, at = i => P[(i + n) % n]; let d = `M${f(P[0][0])} ${f(P[0][1])}`
  for (let i = 0; i < n; i++) { const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2)
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}` }
  return d + 'Z'
}
const polyD = P => 'M' + P.map(p => `${f(p[0])} ${f(p[1])}`).join('L') + 'Z'
/** CANON: { body, collar, tie (path d), box: { x0, y0, x1, y1 } (the body's box in those paths' units) } */
export function bodySvg(CANON, bodyBox, C, lw, inner = '', traced = null) {
  // traced (trace_body.py): the outline, collar and tie knot traced off the drawing; else CANON's body, collar and tie mapped onto bodyBox
  if (traced) return `<path d="${closedD(traced.outline)}" fill="${C.body}"/>${traced.collar.map(T => `<path d="${polyD(T)}" fill="${C.paper}"/>`).join('')}<path d="${polyD(traced.tie)}" fill="${C.ink}"/>${inner}`
  const CB = CANON.box, fx = (bodyBox[2] - bodyBox[0]) / (CB.x1 - CB.x0), fy = (bodyBox[3] - bodyBox[1]) / (CB.y1 - CB.y0)
  const tf = `translate(${bodyBox[0]} ${bodyBox[1]}) scale(${fx.toFixed(4)} ${fy.toFixed(4)}) translate(${-CB.x0} ${-CB.y0})`
  return `<g transform="${tf}" stroke-width="${f(lw / ((fx + fy) / 2))}"><path d="${CANON.body}" fill="${C.body}"/><path d="${CANON.collar}" fill="${C.paper}"/><path d="${CANON.tie}" fill="${C.ink}"/>${inner}</g>`
}
/** a pose from a fit JSON: key 'body' (no reaching arm) or a key name */
export function poseOf(fit, key) {
  const legs = { l: fit.legL, r: fit.legR }, fl = fit.floor
  const p = { legs, floor: { ...fl.arm, glove: fl.glove } }
  if (key !== 'body') { const k = fit.keys[key]; p.reach = { ...k.arm, glove: k.glove } }
  return p
}
/** a whole static figure (for the scorer): <g> in puppet px */
export function figureSvg(p, { GL, CANON, bodyBox, C, lw, traced = null }) {
  return `<g stroke="${C.ink}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round">${backSvg(p, GL, C)}${bodySvg(CANON, bodyBox, C, lw, '', traced)}${frontSvg(p, GL, C)}</g>`
}

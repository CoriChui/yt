// The shot lint for traced shots (yt trace lint): every drawing (spec.step a second, 12 by default) of a shot built on the trace
// rig, checked for
//   reach: the wrist past the bones' length (a stretched arm);
//   locked straight: the arm at 98.5 % or more of its length (a stick);
//   wrist bend: the glove more than 38 deg off the forearm, unless the wrist is hidden inside the body outline;
//   props: the shot's own report, props(t, page), one sentence per problem;
//   draw: the page's draw(t, D) must not throw (in the browser a throw leaves the last drawing up: a stale frame, no error);
//   legs: leg length against body height from the pose data, at the shot's framing (legLint below).
// And propLint: every prop in a glove or resting on a surface at every frame (from the video kit's pose solver, 2026-12-04).
//
// The shot module exports `spec` ({ data, page, step?, limbs? }), `seconds`, and optionally `props(t, page)` and
// `propLint: { anim, contacts }`. The page module (spec.page, relative to the shot) exports keyed(track, t),
// limbAt(track, t, lean, pivot) -> { S, E, W, r, th }, and draw(t, D). A limb track is a list of keys { at, U, F, ... }.
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { wristDir } from './limb.mjs'

export const WRIST_MAX = 38

/** true when p is inside the polygon poly ([[x, y]...]) */
export function inside(p, poly) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c
  }
  return c
}

/** the limb tracks of the shot's data: spec.limbs, else every list of keys that carry bone lengths (U and F) */
export function limbNames(spec) {
  if (Array.isArray(spec.limbs)) return spec.limbs
  const D = spec.data ?? {}
  return Object.keys(D).filter((k) => Array.isArray(D[k]) && D[k].length && D[k].every((q) => typeof q?.U === 'number' && typeof q?.F === 'number'))
}

const wrap180 = (d) => { while (d > 180) d -= 360; while (d < -180) d += 360; return d }

/** the problems of one limb at one drawing: l the drawn limb ({S, E, W, r, th}), a and b the keys around t, outline the body's */
export function limbProblems(name, t, l, a, b, outline) {
  const out = []
  const reach = Math.hypot(l.W[0] - l.S[0], l.W[1] - l.S[1]), full = Math.max(a.U + a.F, b.U + b.F)
  const at = `t ${t.toFixed(3)} ${name}`
  if (reach > full + 1) out.push(`${at}: wrist ${Math.round(reach - full)} px past the arm's reach (stretched)`)
  else if (reach / full > 0.985 && full > 30) out.push(`${at}: arm locked straight (${Math.round((reach / full) * 100)} %)`)
  if (typeof l.th === 'number') {
    const bend = wrap180(l.th - (wristDir(l.S, l.E, l.W, l.r ?? 0, 0, 0) * 180) / Math.PI)
    if (Math.abs(bend) > WRIST_MAX && !(outline && inside(l.W, outline))) out.push(`${at}: glove ${Math.round(bend)} deg off the forearm`)
  }
  return out
}

/** every problem of a shot (shot and page modules already loaded); C the colours handed to draw */
export function traceLint(shot, page, { C = { ink: '#000', body: '#888', paper: '#fff' } } = {}) {
  const S = shot.spec, D = S.data, step = S.step ?? 12, out = []
  const names = limbNames(S)
  for (let i = 0; i <= Math.round(shot.seconds * step); i++) {
    const t = i / step
    const lean = D.lean && page.keyed ? page.keyed(D.lean, t).rot ?? 0 : 0
    for (const name of names) {
      const track = D[name], l = page.limbAt(track, t, lean, D.pivot)
      const a = track.findLast((k) => k.at <= t) ?? track[0], b = track.find((k) => k.at > t) ?? track.at(-1)
      out.push(...limbProblems(name, t, l, a, b, D.body?.outline))
    }
    for (const p of shot.props?.(t, page) ?? []) out.push(`t ${t.toFixed(3)} ${p}`)
    try {
      page.draw?.(t, { ...structuredClone(D), C })
    } catch (e) {
      out.push(`t ${t.toFixed(3)} draw throws: ${e.message}`)
    }
  }
  if (shot.propLint) out.push(...propLint(shot.propLint.anim, shot.propLint.contacts, { seconds: shot.seconds, fps: shot.propLint.fps ?? 30 }))
  return out
}

/** loads a shot module and its page, then lints it */
export async function lintShotFile(file, opts = {}) {
  const { shot, page } = await loadShot(file)
  if (typeof page.limbAt !== 'function') throw new Error(`${shot.spec.page}: the page exports no limbAt(track, t, lean, pivot)`)
  const legs = legLint(shot, page, opts.proportion)
  return Object.assign([...traceLint(shot, page, opts), ...legs.flags], { legs: legSummary(legs, opts.proportion) })
}

/** imports a shot module and its page module (spec.page, relative to the shot) */
export async function loadShot(file) {
  const abs = path.resolve(file)
  const shot = await import(pathToFileURL(abs).href)
  if (!shot.spec?.page) throw new Error(`${file}: the shot exports no spec.page (its page module)`)
  const page = await import(pathToFileURL(path.resolve(path.dirname(abs), shot.spec.page)).href)
  return { shot, page }
}

// ---- leg proportion from the pose data (yt trace lint, yt motion proportion --shot)
// Pixels can't always see the legs (thin dark ink on a night plate reads as "cropped"), so this reads them from the shot's own
// figure state at every drawing. Leg length is measured from the body's foot (the lowest point of its outline, where the leg
// comes out) down to the sole, along the leg, against the body's height. Canon is trace.proportion.canonLegRatio.
//   a leg whose sole is in frame: FLAG over canon x (1 + tolerance) (stilts);
//   a leg the frame's bottom edge cuts: FLAG when the part in frame is over cutLegRatio (canon when unset): no foot shows and
//   the unseen rest makes it longer still, so a long footless leg reads as stilts before it reaches canon. A shorter cut passes.
//   a leg running more sideways than down (lying, trailing, sitting toward the camera) is not measured.
// Where the legs come from, first match:
//   the shot exports legs(t, page) -> { outline: [[x, y]...], legs: [{ hip: [x, y], sole: [x, y] }...] };
//   spec.data.LEGS = [{ hip, sole }] (sole a point or { c: point }), with the outline from page.bodyAt(D, t) or data.body.outline;
//   spec.data.body = { outline, legs: { name: { top, bottom } } } with spec.data.legBottom: each leg runs from top along
//   top -> bottom down to y = legBottom (the page draws it that way).
// The frame is spec.camera at t ({ at, scale, x, y }: scale about (x, y) on a spec.size design, 1920 x 1080 by default).

const rotAbout = (p, deg, c) => {
  if (!deg || !c) return p
  const a = (deg * Math.PI) / 180, dx = p[0] - c[0], dy = p[1] - c[1]
  return [c[0] + dx * Math.cos(a) - dy * Math.sin(a), c[1] + dx * Math.sin(a) + dy * Math.cos(a)]
}

/** the design-space frame at t: { x0, y0, x1, y1 } */
export function frameAt(spec, t) {
  const [W, H] = spec.size ?? [1920, 1080]
  const cam = Array.isArray(spec.camera) && spec.camera.length ? (spec.camera.findLast((k) => (k.at ?? 0) <= t) ?? spec.camera[0]) : null
  if (!cam || !cam.scale || cam.scale === 1) return { x0: 0, y0: 0, x1: W, y1: H }
  const s = cam.scale, x0 = cam.x * (1 - 1 / s), y0 = cam.y * (1 - 1 / s)
  return { x0, y0, x1: x0 + W / s, y1: y0 + H / s }
}

/** the body outline and the legs ({ name, hip, sole }) at t, or null when the shot has no leg data */
export function legsAt(shot, page, t) {
  const S = shot.spec, D = S.data ?? {}
  const lean = D.lean && page?.keyed ? page.keyed(D.lean, t).rot ?? 0 : 0
  const lean2 = (o) => (lean && D.pivot ? o.map((p) => rotAbout(p, lean, D.pivot)) : o)
  if (typeof shot.legs === 'function') {
    const r = shot.legs(t, page)
    return r ? { outline: r.outline, legs: r.legs.map((l, i) => ({ name: l.name ?? String(i), ...l })) } : null
  }
  if (Array.isArray(D.LEGS)) {
    const outline = page?.bodyAt?.(D, t) ?? D.body?.outline
    return { outline: outline && lean2(outline), legs: D.LEGS.map((l, i) => ({ name: l.name ?? String(i), hip: l.hip, sole: Array.isArray(l.sole) ? l.sole : l.sole.c })) }
  }
  if (D.body?.legs && D.body.outline && typeof D.legBottom === 'number') {
    const legs = Object.entries(D.body.legs).map(([name, l]) => {
      const d = [l.bottom[0] - l.top[0], l.bottom[1] - l.top[1]], k = (D.legBottom - l.top[1]) / d[1]
      return { name, hip: l.top, sole: [l.top[0] + d[0] * k, D.legBottom] }
    })
    return { outline: lean2(D.body.outline), legs }
  }
  return null
}

/** the leg problems of one drawing; info collects what was measured */
export function legProblems(t, fig, frame, { canonLegRatio = 1, tolerance = 0.08, cutLegRatio = null } = {}, info = {}) {
  const cutMax = cutLegRatio ?? canonLegRatio
  const out = [], ys = fig.outline.map((p) => p[1]), top = Math.min(...ys), foot = Math.max(...ys), H = foot - top
  for (const l of fig.legs) {
    const dx = l.sole[0] - l.hip[0], dy = l.sole[1] - l.hip[1]
    if (dy <= 0 || Math.abs(dx) > dy) { info.sideways = (info.sideways ?? 0) + 1; continue }
    const along = Math.hypot(dx, dy) / dy, at = `t ${t.toFixed(3)} leg ${l.name}`
    if (foot >= frame.y1) { info.offFrame = (info.offFrame ?? 0) + 1; continue }
    if (l.sole[1] > frame.y1) {
      const seen = ((frame.y1 - foot) * along) / H
      info.cut = Math.max(info.cut ?? 0, seen)
      if (seen > cutMax) out.push(`${at}: the frame's foot cuts it ${seen.toFixed(2)} body heights below the body, over ${cutMax} with no foot in frame (stilts: crop higher or show the feet at canon ${canonLegRatio})`)
    } else {
      const r = ((l.sole[1] - foot) * along) / H
      info.full = Math.max(info.full ?? 0, r)
      if (r > canonLegRatio * (1 + tolerance)) out.push(`${at}: ${r.toFixed(2)} body heights from the body to the sole, over canon ${canonLegRatio} (stilts)`)
    }
  }
  return out
}

/** the leg proportion of every drawing of a shot: { lines, flags, info }, flags merged across drawings */
export function legLint(shot, page, proportion = {}) {
  const S = shot.spec, step = S.step ?? 12, info = {}, seen = new Map()
  let drawings = 0
  for (let i = 0; i <= Math.round(shot.seconds * step); i++) {
    const t = i / step, fig = legsAt(shot, page, t)
    if (!fig) return { flags: [], info: { none: true } }
    if (!fig.outline?.length) throw new Error('the shot has legs but no body outline to measure them against')
    drawings++
    for (const p of legProblems(t, fig, frameAt(S, t), proportion, info)) {
      const key = p.replace(/^t \S+ /, '').replace(/\d+\.\d\d/, '#')
      const e = seen.get(key) ?? { first: p, from: t, to: t, n: 0 }
      e.to = t; e.n++; seen.set(key, e)
    }
  }
  const flags = [...seen.values()].map((e) => (e.n > 1 ? `${e.first} (${e.n} drawings to t ${e.to.toFixed(3)})` : e.first))
  return { flags, info: { ...info, drawings } }
}

/** one line saying what the leg check measured */
export function legSummary(r, { canonLegRatio = 1, tolerance = 0.08, cutLegRatio = null } = {}) {
  const i = r.info
  if (i.none) return 'legs: no leg data in the shot (pixels only: yt motion proportion <mp4>)'
  const parts = []
  if (i.full !== undefined) parts.push(`longest full leg ${i.full.toFixed(2)} body heights`)
  if (i.cut !== undefined) parts.push(`longest leg in frame before the frame cuts it ${i.cut.toFixed(2)}`)
  if (i.offFrame) parts.push('legs below the frame')
  if (i.sideways) parts.push('lying or trailing legs not measured')
  return `legs over ${i.drawings} drawings, canon ${canonLegRatio} (FLAG over ${+(canonLegRatio * (1 + tolerance)).toFixed(3)}, or a cut leg over ${cutLegRatio ?? canonLegRatio}): ${parts.join('; ') || 'nothing measured'}`
}

// ---- propLint (the video kit's poses/solve.mjs, 2026-12-04, owner: "the spoon is floating")
const P = (x, y) => ({ x, y })
const mix = (a, b, u) => a + (b - a) * u
export const EASE = { linear: (u) => u, out: (u) => 1 - Math.pow(2, -10 * u) * (1 - u), inout: (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2), hold: (u) => (u >= 1 ? 1 : 0), in: (u) => u * u * u }

/**
 * propLint(anim, contacts, { seconds, fps }): every prop is in a glove or resting on something at every frame. anim: [{ id, keys:
 * [{ at, x, y, rot, cx, cy, opacity, ease }] }]. contacts: { <prop id>: [{ from, until, hand: t => ({ grip: { <side>: {x, y, deg} } }),
 * side, offset?, turn?, tol }, { from, until, on: { y, x0, x1 }, foot: [dx, dy], tol }, { from, until, ride: <prop id>, tol },
 * { from, until, fall: true }] }. A frame with no contact, a glove contact off the grip point, or a rest off its surface is an
 * error. A fall may last 0.2 s.
 */
export function propLint(anim, contacts, { seconds, fps = 30 } = {}) {
  const out = [], byId = Object.fromEntries(anim.map((a) => [a.id, a]))
  const F = ['x', 'y', 'rot', 'cx', 'cy']
  const val = (keys, t) => {
    let a = keys[0]
    for (const q of keys) {
      if (q.at <= t) a = q
      else {
        const u = (t - a.at) / (q.at - a.at || 1), e = (EASE[q.ease ?? 'out'] ?? EASE.out)(Math.max(0, Math.min(1, u)))
        const o = { opacity: mix(a.opacity ?? 1, q.opacity ?? a.opacity ?? 1, e) }
        for (const f of F) o[f] = mix(a[f] ?? 0, q[f] ?? a[f] ?? 0, e)
        return o
      }
    }
    return { x: a.x ?? 0, y: a.y ?? 0, rot: a.rot ?? 0, cx: a.cx ?? 0, cy: a.cy ?? 0, opacity: a.opacity ?? 1 }
  }
  const world = (v, p) => { const a = (v.rot * Math.PI) / 180, dx = p[0] - v.cx, dy = p[1] - v.cy; return P(v.x + v.cx + dx * Math.cos(a) - dy * Math.sin(a), v.y + v.cy + dx * Math.sin(a) + dy * Math.cos(a)) }
  for (const [id, list] of Object.entries(contacts)) {
    const keys = byId[id]?.keys
    for (const c of list) if (c.fall && c.until - c.from > 0.2 + 1e-6) out.push(`${id}: falls ${(c.until - c.from).toFixed(2)} s (${c.from}-${c.until}), longer than a drop`)
    const bad = new Set()
    for (let i = 0; i <= Math.round(seconds * fps); i++) {
      const t = i / fps, c = list.find((q) => t >= q.from - 1e-6 && t <= q.until + 1e-6)
      const v = keys ? val(keys, t) : { x: 0, y: 0, rot: 0, cx: 0, cy: 0, opacity: 1 }
      if (v.opacity < 0.05) continue
      if (!c) { bad.add(`${id}: held by nothing and resting on nothing`); continue }
      if (c.hand) {
        const g = c.hand(t).grip[c.side]; let dd = Infinity
        if (g) { const o = c.offset ?? [0, 0], a = ((c.turn ? g.deg : 0) * Math.PI) / 180, ex = g.x + o[0] * Math.cos(a) - o[1] * Math.sin(a), ey = g.y + o[0] * Math.sin(a) + o[1] * Math.cos(a), w = world(v, [0, 0]); dd = Math.hypot(ex - w.x, ey - w.y) }
        if (dd > (c.tol ?? 6)) bad.add(`${id}: ${c.from}-${c.until} off the ${c.side} glove's grip point (${dd.toFixed(0)} px at t ${t.toFixed(2)})`)
      }
      if (c.on) { const w = world(v, c.foot ?? [0, 0]); if (Math.abs(w.y - c.on.y) > (c.tol ?? 4) || w.x < c.on.x0 || w.x > c.on.x1) bad.add(`${id}: ${c.from}-${c.until} not touching its surface (y ${w.y.toFixed(0)} against ${c.on.y} at t ${t.toFixed(2)})`) }
      if (c.ride) {
        const o = byId[c.ride]?.keys
        if (o) { const p0 = world(val(keys, c.from), [0, 0]), q0 = world(val(o, c.from), [0, 0]), p1 = world(v, [0, 0]), q1 = world(val(o, t), [0, 0]); const dd = Math.hypot(p1.x - q1.x - (p0.x - q0.x), p1.y - q1.y - (p0.y - q0.y)); if (dd > (c.tol ?? 4)) bad.add(`${id}: ${c.from}-${c.until} leaves ${c.ride} it rides (${dd.toFixed(0)} px at t ${t.toFixed(2)})`) }
      }
    }
    for (const b of bad) out.push(`${b} (floating)`)
  }
  return out
}

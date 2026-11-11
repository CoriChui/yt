// The maths of the transitions, apart from the drawing, so it can be tested. Design box 1920 x 1080 unless a size is passed.
import { EASE, clamp01, lerp, ramp } from './ease.mjs'

export const BOX = { w: 1920, h: 1080 }
export const TYPES = ['cut', 'push', 'iris', 'carry', 'camera']

/** Push: where the old and new scene are and how visible, at time t. A velocity-matched slide with the overlap hidden at peak speed. */
export function pushAt(t, at, dur = 0.5, { dir = -1, dist = 0.34 * BOX.w } = {}) {
  if (t < at) return { state: 'before', k: 0 }
  const k = EASE.slide(ramp(t, at, at + dur))
  if (k >= 1) return { state: 'after', k: 1 }
  return {
    state: 'during',
    k,
    fromX: dir * k * dist,
    toX: -dir * (1 - k) * dist,
    fromOpacity: 1 - ramp(k, 0, 0.7),
    toOpacity: ramp(k, 0.25, 1),
    fromScale: 1 - 0.03 * k,
    toScale: 0.97 + 0.03 * k,
  }
}

/** Iris: a disc seeded at 3 px at the cause (cx, cy), ease-in growth. `maxR` reaches the farthest corner. */
export function irisAt(t, at, dur, cx, cy, W = BOX.w, H = BOX.h) {
  const maxR = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) + 6
  if (t < at) return { state: 'before', k: 0, r: 0, maxR }
  const k = EASE.wipe(ramp(t, at, at + dur))
  if (k >= 1) return { state: 'after', k: 1, r: maxR, maxR }
  return { state: 'during', k, r: 3 + k * maxR, maxR }
}

/** Carry: the rect of the carried object at t (in-out cubic) and the visibility of the old and new content (the old one is gone before the new one starts, so two texts never overlap). */
export function carryAt(t, at, a, b, dur = 0.57, ease = 'inOut') {
  const k = EASE[ease](ramp(t, at, at + dur))
  return {
    k,
    rect: { x: lerp(k, 0, 1, a.x, b.x), y: lerp(k, 0, 1, a.y, b.y), w: lerp(k, 0, 1, a.w, b.w), h: lerp(k, 0, 1, a.h, b.h) },
    outA: 1 - ramp(k, 0, 0.4),
    inB: ramp(k, 0.5, 0.9),
  }
}

/** Camera: centre and zoom at t. It holds at each key and glides to the next on the slide curve over `move` seconds before that key's time. */
export function cameraAt(keys, t, move = 0.6, W = BOX.w, H = BOX.h) {
  let cur = keys[0]
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i]
    const from = keys[i - 1]
    if (t >= k.t - move) {
      const p = EASE.slide(clamp01((t - (k.t - move)) / move))
      cur = { t, x: from.x + (k.x - from.x) * p, y: from.y + (k.y - from.y) * p, z: from.z + (k.z - from.z) * p }
      if (t < k.t) return cur
      cur = k
    }
  }
  return cur ?? { t, x: W / 2, y: H / 2, z: 1 }
}

/**
 * The transition rules for a motion list: a hard cut is the default and free; any other transition needs a `cause`
 * (what became what) and counts against the video's budget (config motion.transitions.budget). Returns sentences, empty when fine.
 * A shot declares `transition: { type, cause }` in motion.json.
 */
export function transitionProblems(shots, budget = 3) {
  const out = []
  let used = 0
  for (const s of shots ?? []) {
    const tr = s.transition
    if (!tr) continue
    const type = typeof tr === 'string' ? tr : tr.type
    if (!TYPES.includes(type)) {
      out.push(`${s.name}: transition type "${type}" is not one of ${TYPES.join(', ')}`)
      continue
    }
    if (type === 'cut') continue
    used++
    if (!(typeof tr === 'object' && String(tr.cause ?? '').trim())) out.push(`${s.name}: a ${type} needs a cause (what became what)`)
  }
  if (used > budget) out.push(`${used} transitions, over the budget of ${budget}: keep a hard cut where nothing became anything`)
  return out
}

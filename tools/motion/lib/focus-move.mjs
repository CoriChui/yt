// What a Focus shot shows at a time, as plain numbers: the camera on the target line, the slow push-in, the covers and
// blurs, the dim around the target's pane, the spot boxes (an underline that draws as its words are spoken, or a ring)
// and the pop card. The maths of src/Focus.tsx, without a renderer, so the HyperFrames Focus draws each frame from it and
// a test holds both engines to the same frame (test/focus-move.test.mjs). Rects are cut-frame pixels before the camera.
import { cubicBezier } from './kit/ease.mjs'
import { spring } from './kit/spring.mjs'
import { SLIDE_SEC, fadeOut, riseIn, slideGone } from './popMotion.mjs'

const easeOut = cubicBezier(0.16, 1, 0.3, 1)
const cubicIn = x => x * x * x
const mix = (a, b, k) => a + (b - a) * k
const mixRect = (a, b, k) => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), w: mix(a.w, b.w, k), h: mix(a.h, b.h, k) })

/** A clamped 0 to 1 move of t between a and b, through an easing (Remotion's interpolate with both ends clamped). */
function between(t, a, b, ease) {
  const x = Math.min(Math.max(t, a), b)
  return ease((x - a) / (b - a))
}

/** 0 to 1 from `at` over `dur` seconds, eased out (the kit's reveal). */
export const reveal = (t, at, dur = 0.4) => between(t, at, at + dur, easeOut)

/** The padding around a spot box: the boxes are snapped to the glyphs, so the pads stay inside the gap to the next word and line. */
export const padsOf = r => ({ x: Math.min(18, r.h * 0.3), y: Math.min(18, r.h * 0.18) })
/** A spot box with its padding. */
export function litBox(r) {
  const p = padsOf(r)
  return { x: r.x - p.x, y: r.y - p.y, w: r.w + 2 * p.x, h: r.h + 2 * p.y }
}

/** An SVG subpath for a rounded rectangle. */
export const roundRect = (x, y, w, h, r) =>
  `M${x + r} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w} ${y + r} V${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x} ${y + h - r} V${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`

/**
 * The state at time t (seconds in the shot): { dz, cam: { s, tx, ty }, target, spots, sp, draw, frame, fr, blur, hide }.
 * dz: the push-in scale about the frame centre. cam: the camera (translate then scale from the top left). spots: the boxes to
 * light (unpadded). sp: the ring's opacity, draw: the underline's share drawn. frame: the pane that stays bright, fr: how
 * dark everything outside it is. blur, hide: what either neighbouring sample blurs or covers.
 */
export function focusAt(props, t) {
  const { samples = [], camAt = 0.3, camDur = 0.7, camFrom, spot, spotAt, kindAt, drift = 0, seconds } = props
  const dz = 1 + drift * Math.min(1, t / Math.max(0.1, seconds))
  // the sample in force and the next one; moves happen in the last 0.2 s before the next sample
  let k = 0
  while (k + 1 < samples.length && samples[k + 1].t <= t) k++
  const cur = samples[k]
  const next = samples[k + 1] ?? cur
  const m = next === cur ? 0 : next.switchAt !== undefined ? (t >= next.switchAt ? 1 : 0) : between(t, next.t - 0.2, next.t, easeOut)
  const target = cur?.target && next?.target ? mixRect(cur.target, next.target, m) : (cur?.target ?? null)
  const camNow = cur?.cam && next?.cam ? { s: mix(cur.cam.s, next.cam.s, m), tx: mix(cur.cam.tx, next.cam.tx, m), ty: mix(cur.cam.ty, next.cam.ty, m) } : (cur?.cam ?? null)
  // a shot opens already framed: with camFrom it glides from that camera, without it the camera is on its framing from frame 0
  const intro = camNow ? (camFrom ? between(t, camAt, camAt + camDur, easeOut) : 1) : 0
  const from = camFrom ?? { s: 1, tx: 0, ty: 0 }
  const cam = camNow ? { s: mix(from.s, camNow.s, intro), tx: mix(from.tx, camNow.tx, intro), ty: mix(from.ty, camNow.ty, intro) } : { s: 1, tx: 0, ty: 0 }
  // the spotlight shows only while the line is really on screen; boxes of a different count fade out and in, never morph
  const seenNow = (cur?.seen ? 1 - m : 0) + (next?.seen ? m : 0)
  const sameCount = !cur?.spots || !next?.spots || cur.spots.length === next.spots.length
  const dip = sameCount ? 1 : Math.abs(1 - 2 * m)
  const sp = spot && target ? reveal(t, spotAt ?? (camNow ? camAt + camDur * 0.6 : 0.3), 0.4) * seenNow * dip : 0
  const kStart = kindAt ?? (spotAt !== undefined && spotAt > 0 ? spotAt : camNow ? camAt + camDur * 0.6 : 0.3)
  const draw = reveal(t, kStart, 0.55) * seenNow * dip
  const blur = [...(cur?.blur ?? []), ...(next !== cur ? (next.blur ?? []) : [])]
  const hide = [...(cur?.hide ?? []), ...(next !== cur ? (next.hide ?? []) : [])]
  const spots = !target
    ? []
    : cur?.spots && next?.spots && cur.spots.length === next.spots.length
      ? cur.spots.map((r, i) => mixRect(r, next.spots[i], m))
      : m > 0.5 && next?.spots ? next.spots : (cur?.spots ?? [target])
  const frame = cur?.frame && next?.frame ? mixRect(cur.frame, next.frame, m) : (cur?.frame ?? null)
  const fr = frame ? (camNow || camFrom ? 1 : reveal(t, 0.2, 0.5)) : 0
  return { dz, cam, target, spots, sp, draw, frame, fr, blur, hide }
}

/**
 * What the Focus scene draws at time t, in cut-frame pixels: { dz, cam, blur, hide, pane, lines, rings }. pane is
 * { d, opacity } (the whole layer minus the rounded pane, even-odd) or null; lines are the underlines
 * { x, y, w, h, radius, scaleX } (with a `kind`), rings the spot rings { x, y, w, h, border, radius, opacity } (without).
 * Sizes inside the camera are divided by its scale, so they look the same at every push-in. `height` is the cut frame's.
 */
export function focusDraw(props, t) {
  const st = focusAt(props, t)
  const s = st.cam.s
  const pane = st.frame && st.fr > 0 ? { d: `M-8000 -8000 H12000 V12000 H-8000 Z ${roundRect(st.frame.x, st.frame.y, st.frame.w, st.frame.h, 6 / s)}`, opacity: st.fr } : null
  const on = !!(props.spot && st.target)
  const lit = on ? st.spots.map(litBox) : []
  const lines = props.kind ? lit.map(b => ({ x: b.x, y: b.y + b.h - 2 / s, w: b.w, h: 7 / s, radius: 4 / s, scaleX: st.draw })) : []
  const rings = props.kind ? [] : lit.map(b => ({ ...b, border: 5 / s, radius: 12 / s, opacity: st.sp }))
  return { dz: st.dz, cam: st.cam, blur: st.blur, hide: st.hide, pane, lines, rings }
}

// the default pop's spring
const POP_SPRING = Object.freeze({ damping: 9, stiffness: 190, mass: 0.7 })

/**
 * The pop card at time t, or null while it is not on screen: { left, top, height, opacity, dx, dy, rot, scale }, drawn
 * as translate(-50%, -50%) translate(dx, dy) rotate(rot deg) scale(scale) about the card's centre at left, top.
 */
export function popAt(pop, t, { width, height, fps }) {
  if (t < pop.at) return null
  const rise = pop.enter === 'rise'
  const fade = pop.exit === 'fade'
  const slide = pop.exit === 'slide-right'
  const inK = rise ? 1 : spring((t - pop.at) * fps, fps, POP_SPRING)
  const enter = rise ? riseIn(pop, t) : { opacity: 1, dy: 0 }
  const outStart = pop.at + pop.hold
  const outK = fade ? 0 : between(t, outStart, outStart + (slide ? SLIDE_SEC : 0.3), cubicIn)
  const opacity = enter.opacity * (fade ? fadeOut(pop, t) : 1)
  if (outK >= 1 || opacity <= 0) return null
  const dir = slide ? 1 : pop.x >= 0.5 ? 1 : -1
  const gone = slide ? slideGone(pop, width, height) : 1500 // far enough that the whole card has left the frame
  return {
    left: pop.x * width,
    top: pop.y * height,
    height: pop.h * height,
    opacity,
    dx: dir * outK * gone,
    dy: enter.dy * height,
    rot: slide || fade ? pop.tilt : pop.tilt + dir * outK * 6,
    scale: Math.max(0, inK),
  }
}

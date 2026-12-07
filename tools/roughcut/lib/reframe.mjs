// The window maths of a portrait reframe (Shorts): which part of a recording fills the 9:16 frame or a stack panel, how a
// follow window moves, and how the Focus shot lays the recording out so the window fills the view while its camera only pans.
// Pure. Rects are { x, y, w, h }; source rects are in clip pixels (lib/screen.mjs crops come off first: toClip).

const r4 = (x) => String(Math.round(x * 1e4) / 1e4)
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi))

/**
 * The views a frame mode fills, in frame pixels: { full } for follow and crop, { top, rule, bottom } for a stack, the frame
 * split at look.stack.split with a look.stack.rulePx rule between.
 */
export function viewBoxes(frame, mode, look) {
  const W = frame.width
  const H = frame.height
  if (mode !== 'stack') return { full: { x: 0, y: 0, w: W, h: H } }
  const { split, rulePx } = look.stack
  const th = Math.round((H - rulePx) * split)
  return {
    top: { x: 0, y: 0, w: W, h: th },
    rule: { y: th, h: rulePx },
    bottom: { x: 0, y: th + rulePx, w: W, h: H - th - rulePx },
  }
}

/**
 * Where the target sits in a window, as fractions of it: on a full frame the centre of the phone safe box, on a stack panel
 * the panel's middle.
 */
export function anchorOf(view, box, safeBox) {
  if (view !== 'full') return { ax: 0.5, ay: 0.5 }
  return { ax: (safeBox.x0 + safeBox.x1) / 2 / box.w, ay: (safeBox.y0 + safeBox.y1) / 2 / box.h }
}

/**
 * The window's size in recording pixels and its scale k (view pixels per recording pixel). The largest window of the view's
 * aspect the recording holds, narrowed until the target text (textPx tall in the recording) reaches minTextPx on the frame,
 * never past upscaleWarn. zoom (1 to 3) narrows it by hand instead.
 */
export function windowSize(src, box, { textPx = null, minTextPx, upscaleWarn, zoom = null }) {
  const k0 = Math.max(box.w / src.w, box.h / src.h)
  const k = zoom ? k0 * zoom : textPx ? Math.max(k0, Math.min(upscaleWarn, minTextPx / textPx)) : k0
  return { w: box.w / k, h: box.h / k, k }
}

/** The window of `size` that puts `centre` at the anchor, clamped inside the recording. */
export function placeWindow(size, centre, anchor, src) {
  return {
    x: clamp(centre.x - anchor.ax * size.w, 0, src.w - size.w),
    y: clamp(centre.y - anchor.ay * size.h, 0, src.h - size.h),
    w: size.w,
    h: size.h,
  }
}

const centreOf = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

// whether the target still reads well in this window: its centre inside the dead zone around the anchor, its box inside
function holds(win, target, anchor, deadZone) {
  const c = centreOf(target)
  const ax = win.x + anchor.ax * win.w
  const ay = win.y + anchor.ay * win.h
  const inZone = Math.abs(c.x - ax) <= (deadZone.w * win.w) / 2 && Math.abs(c.y - ay) <= (deadZone.h * win.h) / 2
  const inside = target.x >= win.x && target.y >= win.y && target.x + target.w <= win.x + win.w && target.y + target.h <= win.y + win.h
  return inZone && inside
}

/**
 * The follow window at each OCR sample: [{ t, win, move, found }]. The first found target places the window; it holds while
 * the target stays in the dead zone and inside the window, and re-anchors (move: true) when it leaves. A sample with no target
 * keeps the window (samples before the first find take the first window). No target at all: every window is centred on the
 * recording, found false.
 */
export function followPath(samples, src, size, { anchor, deadZone }) {
  const first = samples.find((s) => s.target)
  if (!first) {
    const win = { x: (src.w - size.w) / 2, y: (src.h - size.h) / 2, w: size.w, h: size.h }
    return samples.map((s) => ({ t: s.t, win, move: false, found: false }))
  }
  let win = placeWindow(size, centreOf(first.target), anchor, src)
  return samples.map((s) => {
    if (!s.target) return { t: s.t, win, move: false, found: false }
    let move = false
    if (!holds(win, s.target, anchor, deadZone)) {
      const next = placeWindow(size, centreOf(s.target), anchor, src)
      move = next.x !== win.x || next.y !== win.y
      win = next
    }
    return { t: s.t, win, move, found: true }
  })
}

/**
 * The recording laid out in view pixels so that `win` fills `box`. A window a hair off the box's aspect (a crop within lint's 1%)
 * is scaled to cover the box, centred, so no sliver of the backdrop shows at an edge.
 */
export function fillFit(src, win, box) {
  const k = scaleOf(win, box)
  return { x: box.x - win.x * k - (win.w * k - box.w) / 2, y: box.y - win.y * k - (win.h * k - box.h) / 2, w: src.w * k, h: src.h * k }
}

/** View pixels per recording pixel when `win` covers `box`. */
export const scaleOf = (win, box) => Math.max(box.w / win.w, box.h / win.h)

/** Each window of a path as a Focus camera that only pans (scale 1), relative to the first window; k from fillFit. */
export function panCams(path, k) {
  const w0 = path[0].win
  return path.map(({ win }) => ({ s: 1, tx: (w0.x - win.x) * k, ty: (w0.y - win.y) * k }))
}

/** How much a window is blown up to fill its view (1 = one recording pixel per frame pixel). */
export function upscaleOf(win, box) {
  return win.h === undefined || box.h === undefined ? box.w / win.w : scaleOf(win, box)
}

/**
 * Why a crop rect [x, y, w, h] cannot fill a view, as sentences: sizes not even, an aspect off the view's by more than 1%, or
 * (with the recording's size) a rect that runs outside it. src null skips the bounds (lint does not know the recording size).
 */
export function cropProblems(crop, src, box) {
  const [x, y, w, h] = crop
  const out = []
  if (w % 2 || h % 2) out.push(`crop width and height must be even (${w}x${h})`)
  const a = w / h
  const va = box.w / box.h
  if (Math.abs(a / va - 1) > 0.01) out.push(`crop ${w}x${h} is ${r4(a)}:1, the view is ${r4(va)}:1 (${box.w}x${box.h}); fix the rect`)
  if (src && (x < 0 || y < 0 || x + w > src.w || y + h > src.h)) out.push(`crop [${x}, ${y}, ${w}, ${h}] runs outside the recording (${src.w}x${src.h})`)
  return out
}

/**
 * The band a "fit" window fills: the window of any aspect wider than the frame's, scaled to the full frame width and centred
 * vertically (height rounded to an even number), so the stage shows above and below. frame: { width, height }.
 */
export function bandBox(crop, frame) {
  const [, , w, h] = crop
  const bh = Math.round((frame.width * h) / w / 2) * 2
  return { x: 0, y: Math.round((frame.height - bh) / 2), w: frame.width, h: bh }
}

/**
 * Why a "fit" rect [x, y, w, h] cannot be a band, as sentences: sizes not even, a window as tall as the frame or taller (that is
 * a crop), or (with the recording's size) a rect that runs outside the recording.
 */
export function fitProblems(crop, src, frame) {
  const [x, y, w, h] = crop
  const out = []
  if (w % 2 || h % 2) out.push(`fit width and height must be even (${w}x${h})`)
  if (w / h < (frame.width / frame.height) * 1.05) out.push(`fit ${w}x${h} is not clearly wider than the ${frame.width}x${frame.height} frame (needs 5% more), so it has no band; use mode crop`)
  if (src && (x < 0 || y < 0 || x + w > src.w || y + h > src.h)) out.push(`fit [${x}, ${y}, ${w}, ${h}] runs outside the recording (${src.w}x${src.h})`)
  return out
}

/** A rect in recording pixels as clip pixels, under a screens crop [x, y, w, h] (or none). */
export function toClip(rect, screenCrop) {
  if (!screenCrop) return { ...rect }
  return { ...rect, x: rect.x - screenCrop[0], y: rect.y - screenCrop[1] }
}

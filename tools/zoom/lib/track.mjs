// Finding the hero in a frame and turning the found path into crop windows. Pure: frames are rgb24 byte arrays.

const clampInt = (n, lo, hi) => Math.min(hi, Math.max(lo, Math.round(n)))

/** "r:200-255,g:60-170,b:0-90" -> { r: [200,255], g: [60,170], b: [0,90] }. A channel left out accepts 0-255. */
export function parseKey(text) {
  const key = { r: [0, 255], g: [0, 255], b: [0, 255] }
  const parts = String(text ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!parts.length) throw new Error('--key is empty; use r:200-255,g:60-170,b:0-90')
  for (const p of parts) {
    const m = /^([rgb]):(\d{1,3})-(\d{1,3})$/.exec(p)
    if (!m) throw new Error(`--key "${p}": use r:200-255 (channel r, g or b, then low-high from 0 to 255)`)
    const lo = Number(m[2])
    const hi = Number(m[3])
    if (lo > hi || hi > 255) throw new Error(`--key "${p}": low must be at most high, and high at most 255`)
    key[m[1]] = [lo, hi]
  }
  return key
}

/** "x,y,w,h" -> { x, y, w, h } in source pixels. */
export function parseRect(text) {
  const n = String(text).split(',').map((s) => Number(s.trim()))
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v)) || n[2] <= 0 || n[3] <= 0) throw new Error('--rect needs x,y,w,h in source pixels, with w and h above 0')
  return { x: n[0], y: n[1], w: n[2], h: n[3] }
}

/** "dx,dy" -> [dx, dy], source pixels added to the hero's centre. */
export function parseOffset(text) {
  const n = String(text).split(',').map((s) => Number(s.trim()))
  if (n.length !== 2 || n.some((v) => !Number.isFinite(v))) throw new Error('--offset needs dx,dy in source pixels')
  return n
}

/**
 * The median x and y of the pixels in one rgb24 frame that fall inside the key, skipping the first ignoreTop rows.
 * Returns { x, y, n } or null when fewer than minPixels match.
 */
export function findHero(frame, w, h, key, { ignoreTop = 0, minPixels = 30 } = {}) {
  const hx = new Uint32Array(w)
  const hy = new Uint32Array(h)
  let n = 0
  const [r0, r1] = key.r
  const [g0, g1] = key.g
  const [b0, b1] = key.b
  for (let y = ignoreTop; y < h; y++) {
    let i = y * w * 3
    for (let x = 0; x < w; x++, i += 3) {
      const r = frame[i]
      const g = frame[i + 1]
      const b = frame[i + 2]
      if (r >= r0 && r <= r1 && g >= g0 && g <= g1 && b >= b0 && b <= b1) {
        hx[x]++
        hy[y]++
        n++
      }
    }
  }
  if (n < minPixels) return null
  const median = (hist) => {
    let seen = 0
    for (let i = 0; i < hist.length; i++) {
      seen += hist[i]
      if (seen * 2 >= n) return i
    }
    return hist.length - 1
  }
  return { x: median(hx) + 0.5, y: median(hy) + 0.5, n }
}

/** Centre of a rect. */
export const rectCentre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

/** Frames with no hero take the last one found; before the first, fallback. points: [{x,y}|null]. Returns { path, missed }. */
export function fillMissing(points, fallback) {
  let last = null
  let missed = 0
  const first = points.find(Boolean)
  const path = points.map((p) => {
    if (p) return (last = p)
    missed++
    return last ?? first ?? fallback
  })
  return { path, missed }
}

/** Centred moving average of window frames (odd), the ends held. Returns a new array of { x, y }. */
export function smoothPath(path, window) {
  const win = Math.max(1, Math.round(window)) | 1
  const half = (win - 1) / 2
  const at = (i) => path[Math.min(path.length - 1, Math.max(0, i))]
  return path.map((_, i) => {
    let sx = 0
    let sy = 0
    for (let k = -half; k <= half; k++) {
      const p = at(i + k)
      sx += p.x
      sy += p.y
    }
    return { x: sx / win, y: sy / win }
  })
}

/** Top-left corner of a cw x ch crop centred on (x, y), whole pixels, kept inside a w x h frame. */
export function cropOrigin(x, y, cw, ch, w, h) {
  return { x: clampInt(x - cw / 2, 0, w - cw), y: clampInt(y - ch / 2, 0, h - ch) }
}

/** The crop size for an integer zoom, or throws when it does not divide the frame. */
export function cropSize(w, h, zoom) {
  if (!Number.isInteger(zoom) || zoom < 1) throw new Error('--zoom must be a whole number, 1 or more')
  if (w % zoom || h % zoom) throw new Error(`--zoom ${zoom} does not divide the ${w}x${h} frame; pick a zoom that does, so every pixel grows to the same size`)
  return { cw: w / zoom, ch: h / zoom }
}

// The small built previews inside each frame. Every component has preview { kind, params } (see assets/motion-library/previews.json).
// Each kind draws on a canvas from its params alone. Every preview in or near the viewport loops on its own; the ones
// scrolled away pause. The last LOOP_FADE seconds of a loop dissolve into its first frame, so the restart is seamless.
// One requestAnimationFrame loop draws them all: the contact sheet and the strip at GRID_FPS, the
// big loupe preview at the full rate. With prefers-reduced-motion every preview stays a still.
//
// Sizes in params ("px at preview size") are for a preview 160 px wide, so they scale with the canvas.
//
// A component with preview.live plays the same params on a real-looking subject instead (see live.js). Without it, or
// when the live renderer cannot draw those params, the abstract kind below draws it.

import { liveKind } from './live.js'

const C = {
  lit: '#e9ddc4', ink: '#271d16', ground: '#c3b59f', paper: '#f1ebdc', pxbg: '#ddcfb4', mid: '#93846f', hills: '#b0a38c',
  red: '#ba2c22', sky: '#7abbda', sun: '#fcb442', grass: '#417843', skin: '#822d22', black: '#0e0b08', flash: '#fffaf0',
}

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const lerp = (a, b, t) => a + (b - a) * t
const EASE = {
  linear: (t) => t,
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  inout: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
}
const out = EASE.out
const inout = EASE.inout

function rng(seed) {
  let h = 2166136261
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => {
    h += 0x6d2b79f5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h)
}
function circle(ctx, x, y, r) {
  ctx.beginPath()
  ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2)
}
function arrow(ctx, pts, k, alpha = 0.6) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = C.ink
  ctx.lineWidth = 1.6 * k
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.stroke()
  const [x1, y1] = pts[pts.length - 2]
  const [x2, y2] = pts[pts.length - 1]
  const a = Math.atan2(y2 - y1, x2 - x1)
  const s = 6 * k
  ctx.beginPath()
  ctx.moveTo(x2 - s * Math.cos(a - 0.5), y2 - s * Math.sin(a - 0.5))
  ctx.lineTo(x2, y2)
  ctx.lineTo(x2 - s * Math.cos(a + 0.5), y2 - s * Math.sin(a + 0.5))
  ctx.stroke()
  ctx.restore()
}
function dashedRect(ctx, x, y, w, h, k) {
  ctx.save()
  ctx.strokeStyle = C.ink
  ctx.globalAlpha = 0.7
  ctx.lineWidth = 1.4 * k
  ctx.setLineDash([4 * k, 3 * k])
  ctx.strokeRect(x, y, w, h)
  ctx.restore()
}

/* ---------- a small scene with depth, shared by camera and focus ---------- */

// depth 1 is far, 0 is near. `place(depth, draw)` lets a kind move or blur each layer.
function scene(ctx, W, H, place, { wide = false } = {}) {
  ctx.fillStyle = C.lit
  ctx.fillRect(-W * 2, -H * 2, W * 6, H * 6)
  place(1, () => {
    ctx.fillStyle = C.hills
    ctx.beginPath()
    const base = H * 0.72
    ctx.moveTo(-W, base)
    const peaks = wide ? 9 : 5
    for (let i = 0; i <= peaks * 2; i++) {
      const x = -W + (i / (peaks * 2)) * (wide ? W * 4 : W * 3)
      const y = i % 2 ? base - H * (0.2 + ((i * 37) % 11) / 40) : base - H * 0.05
      ctx.lineTo(x, y)
    }
    ctx.lineTo(wide ? W * 3 : W * 2, base)
    ctx.closePath()
    ctx.fill()
    if (wide) {
      ctx.fillStyle = C.ink
      circle(ctx, W * 1.42, H * 0.36, H * 0.17)
      ctx.fill()
    }
  })
  place(0.75, () => {
    ctx.fillStyle = C.ground
    ctx.fillRect(-W * 2, H * 0.7, W * 6, H * 2)
  })
  place(0.5, () => {
    const x = W * 0.2, y = H * 0.24, w = W * 0.38, h = H * 0.36, b = H * 0.035
    ctx.fillStyle = C.ink
    rrect(ctx, x, y, w, h, H * 0.02)
    ctx.fill()
    ctx.fillStyle = C.paper
    ctx.fillRect(x + b, y + b, w - 2 * b, h - 2 * b)
    ctx.fillStyle = C.ink
    ctx.fillRect(x + w * 0.14, y + h * 0.28, w * 0.5, h * 0.11)
    ctx.fillRect(x + w * 0.14, y + h * 0.56, w * 0.32, h * 0.11)
    if (wide) {
      ctx.fillStyle = C.ink
      ctx.fillRect(W * 1.86, H * 0.2, W * 0.05, H * 0.52)
      circle(ctx, W * 1.885, H * 0.2, W * 0.06)
      ctx.fill()
    }
  })
  place(0.2, () => figure(ctx, W * 0.71, H * 0.78, H * 0.34, C.ink))
}
function figure(ctx, cx, bottom, h, color) {
  ctx.fillStyle = color
  circle(ctx, cx, bottom - h * 0.8, h * 0.17)
  ctx.fill()
  rrect(ctx, cx - h * 0.2, bottom - h * 0.58, h * 0.4, h * 0.58, [h * 0.16, h * 0.16, 0, 0])
  ctx.fill()
}

/* ---------- the kinds ---------- */

const KINDS = {}

KINDS.swatch = {
  period: () => 1,
  poster: () => 0,
  // a swatch is one still picture, so it is drawn once and then skipped, and its loop needs no dissolve
  key: () => 0,
  seamless: true,
  draw(ctx, W, H, p) {
    const [bg, ...cs] = p.colors
    const c1 = cs[0], c2 = cs[1] ?? cs[0], c3 = cs[2] ?? c1
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)
    if (p.pattern === 'bars') {
      ctx.fillStyle = c1
      ctx.fillRect(W * 0.1, H * 0.2, W * 0.46, H * 0.18)
      ctx.fillStyle = c2
      ctx.fillRect(W * 0.1, H * 0.46, W * 0.3, H * 0.1)
      ctx.fillRect(W * 0.1, H * 0.62, W * 0.2, H * 0.1)
      ctx.fillStyle = c3
      ctx.fillRect(W * 0.66, H * 0.2, W * 0.22, H * 0.52)
    } else if (p.pattern === 'grid') {
      ctx.globalAlpha = 0.22
      ctx.fillStyle = c1
      for (let i = 1; i < 12; i++) ctx.fillRect((W * i) / 12, 0, Math.max(1, W / 320), H)
      ctx.globalAlpha = 1
      ctx.fillStyle = c2
      ctx.fillRect(W / 12, H * 0.16, (W * 3) / 12, H * 0.36)
      ctx.fillStyle = c1
      ctx.fillRect(W / 12, H * 0.7, (W * 9) / 12, H * 0.08)
      ctx.fillRect((W * 5) / 12, H * 0.16, (W * 4) / 12, H * 0.07)
      ctx.fillRect((W * 5) / 12, H * 0.3, (W * 2) / 12, H * 0.07)
    } else if (p.pattern === 'dots') {
      const s = W / 16
      for (let y = s / 2; y < H; y += s) {
        for (let x = s / 2; x < W; x += s) {
          ctx.fillStyle = (x / s + y / s) % 5 < 1 ? c2 : c1
          circle(ctx, x, y, s * 0.28)
          ctx.fill()
        }
      }
    } else if (p.pattern === 'stripes') {
      ctx.save()
      ctx.translate(W / 2, H / 2)
      ctx.rotate(-Math.PI / 5)
      for (let i = -12; i < 12; i++) {
        ctx.fillStyle = i % 4 === 0 ? c2 : c1
        ctx.fillRect(i * W * 0.08, -W, W * 0.035, W * 2)
      }
      ctx.restore()
    } else {
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = c1
      circle(ctx, W * 0.4, H * 0.48, H * 0.3)
      ctx.fill()
      ctx.fillStyle = c2
      circle(ctx, W * 0.58, H * 0.52, H * 0.3)
      ctx.fill()
      if (cs[2]) {
        ctx.fillStyle = c3
        circle(ctx, W * 0.5, H * 0.3, H * 0.16)
        ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
    }
  },
}

KINDS.pixels = {
  setup(p) {
    const gw = p.grid
    const gh = Math.max(4, Math.round((p.grid * 9) / 16))
    const s = Math.max(2, Math.round(gh * 0.34))
    return { gw, gh, s, steps: gw + s }
  },
  period(p) {
    return this.setup(p).steps / p.fps
  },
  poster(p) {
    return (this.setup(p).steps * 0.45) / p.fps
  },
  draw(ctx, W, H, p, t, still, env) {
    const { gw, gh, s, steps } = this.setup(p)
    const off = env.scratch(gw, gh)
    const o = off.getContext('2d')
    const n = p.colors
    const shades = [C.pxbg, C.ground, C.mid, C.ink]
    const pal = n >= 4 ? shades : n === 3 ? [C.pxbg, C.mid, C.ink] : [C.pxbg, C.ink]
    const extra = ['#c8743a', '#5b7f9a', '#e9ddc4', '#8a6a3a', '#3f5a3a', '#d9a441', '#6a4a6a', '#9a3a2a', '#2a4a5a', '#b9b08a', '#4a3a2a', '#7a8a6a']
    const col = (i) => (i < pal.length ? pal[i] : extra[(i - pal.length) % extra.length])
    o.fillStyle = col(0)
    o.fillRect(0, 0, gw, gh)
    const groundY = gh - Math.max(1, Math.round(gh * 0.2))
    for (let x = 0; x < gw; x++) {
      o.fillStyle = n >= 3 && x % 2 ? col(1) : col(n >= 3 ? 2 : 1)
      o.fillRect(x, groundY, 1, gh - groundY)
    }
    if (n >= 5) {
      o.fillStyle = col(4)
      o.fillRect(gw - Math.max(2, Math.round(gw / 6)) - 1, 1, Math.max(1, Math.round(gw / 8)), Math.max(1, Math.round(gw / 8)))
    }
    const frame = Math.floor(t * p.fps)
    const x = (frame % steps) - s
    const body = n >= 3 ? col(n - 1) : col(1)
    o.fillStyle = body
    o.fillRect(x, groundY - s - 1, s, s)
    o.fillRect(x + (frame % 2 ? 0 : s - 1), groundY - 1, 1, 1)
    o.fillRect(x + (frame % 2 ? s - 1 : 1), groundY - 1, 1, 1)
    if (s >= 3) {
      o.fillStyle = col(0)
      o.fillRect(x + s - 2, groundY - s, 1, 1)
    }
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(off, 0, 0, gw, gh, 0, 0, W, H)
    ctx.imageSmoothingEnabled = true
  },
}

const BOIL_SHAPES = (() => {
  const circ = []
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI * 2
    circ.push([116 + Math.cos(a) * 13, 30 + Math.sin(a) * 13])
  }
  return [
    circ,
    [[10, 68], [40, 67], [70, 68.5], [100, 67.5], [130, 68], [150, 67]],
    [[22, 68], [52, 34], [70, 52], [88, 40], [120, 68]],
    [[46, 46], [52, 34], [58, 44]],
  ]
})()
KINDS.boil = {
  period: (p) => p.drawings / p.fps,
  poster: () => 0,
  draw(ctx, W, H, p, t) {
    const k = W / 160
    ctx.fillStyle = C.paper
    ctx.fillRect(0, 0, W, H)
    const i = Math.floor(t * p.fps) % p.drawings
    const r = rng(`boil-${i}`)
    ctx.save()
    ctx.scale(W / 160, H / 90)
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 1.3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    for (const pts of BOIL_SHAPES) {
      pts.forEach(([x, y], j) => {
        const jx = x + (r() - 0.5) * 2 * p.amp
        const jy = y + (r() - 0.5) * 2 * p.amp
        j ? ctx.lineTo(jx, jy) : ctx.moveTo(jx, jy)
      })
    }
    ctx.stroke()
    ctx.restore()
    void k
  },
}

KINDS.camera = {
  timing(p) {
    if (p.move === 'static') return { lead: 0, hold: 0, total: 2 }
    if (p.move === 'handheld') return { lead: 0, hold: 0, total: Math.max(p.seconds, 2) }
    return { lead: 0.5, hold: 0.9, total: 0.5 + p.seconds + 0.9 }
  },
  period(p) {
    return this.timing(p).total
  },
  poster: () => 0,
  draw(ctx, W, H, p, t, still) {
    const k = W / 160
    const { lead } = this.timing(p)
    const a = p.amount
    const prog = (tt) => EASE[p.ease](p.move === 'handheld' ? (tt / p.seconds) % 1 : clamp((tt - lead) / p.seconds))
    let e = prog(t)
    if (still && p.move === 'pull') e = 1
    if (still && p.move === 'dollyzoom') e = 0.6
    const cx = W / 2, cy = H * 0.48
    const zoomAt = (z, x = cx, y = cy) => {
      ctx.translate(x, y)
      ctx.scale(z, z)
      ctx.translate(-x, -y)
    }
    const plain = (fn) => scene(ctx, W, H, (_d, draw) => draw(), fn)
    const layered = (tf) =>
      scene(ctx, W, H, (d, draw) => {
        ctx.save()
        tf(d)
        draw()
        ctx.restore()
      })
    const one = (ee, offX = 0, offY = 0) => {
      ctx.save()
      ctx.translate(offX, offY)
      switch (p.move) {
        case 'push': zoomAt(1 / (1 - (a / 100) * ee)); plain(); break
        case 'pull': zoomAt(1 / (1 - (a / 100) * (1 - ee))); plain(); break
        case 'crashzoom': zoomAt(1 / (1 - (a / 100) * ee), W * 0.71, H * 0.5); plain(); break
        case 'pan': ctx.translate(-(a / 100) * W * ee, 0); scene(ctx, W, H, (_d, draw) => draw(), { wide: true }); break
        case 'whip': ctx.translate(-(a / 100) * W * ee, 0); scene(ctx, W, H, (_d, draw) => draw(), { wide: true }); break
        case 'tilt': ctx.translate(0, (a / 100) * H * ee); plain(); break
        case 'crane': layered((d) => ctx.translate(0, (a / 100) * H * ee * (1.4 - d))); break
        case 'orbit': {
          const s = Math.sin(((a * Math.PI) / 180) * (ee - 0.5))
          layered((d) => ctx.translate(s * W * 0.32 * (0.6 - d), 0))
          break
        }
        case 'roll': ctx.translate(cx, cy); ctx.rotate(((a * Math.PI) / 180) * ee); ctx.scale(1.25, 1.25); ctx.translate(-cx, -cy); plain(); break
        case 'dollyzoom': layered((d) => d > 0.3 && zoomAt(1 + (a / 100) * ee * d)); break
        case 'shake': {
          const amp = a * k * (1 - ee) * (ee > 0 ? 1 : 0)
          ctx.translate(amp * Math.sin(t * 61), amp * 0.7 * Math.sin(t * 47 + 1.3))
          plain()
          break
        }
        case 'handheld': {
          const amp = a * k * 0.5
          ctx.translate(amp * (Math.sin(t * 2.3) + 0.5 * Math.sin(t * 5.1 + 0.4)), amp * (Math.sin(t * 1.7 + 1) + 0.4 * Math.sin(t * 4.3)))
          plain()
          break
        }
        default: plain()
      }
      ctx.restore()
    }
    const fast = p.move === 'whip' || p.move === 'crashzoom'
    if (fast && !still) {
      // motion blur: smear the frames between the last tick and this one
      const prev = prog(t - 1 / 30)
      if (Math.abs(e - prev) > 0.02) {
        const n = 7
        for (let i = 0; i < n; i++) {
          ctx.globalAlpha = i === 0 ? 1 : 1 / (i + 1)
          one(lerp(prev, e, i / (n - 1)))
        }
        ctx.globalAlpha = 1
        return
      }
    }
    if (still && (p.move === 'shake' || p.move === 'handheld')) {
      const amp = a * k * 0.6
      one(0)
      ctx.globalAlpha = 0.35
      one(0, amp, -amp * 0.5)
      ctx.globalAlpha = 1
      return
    }
    one(e)
    if (!still) return
    // at rest, a mark says where the camera goes
    const m = 0.08 * W
    switch (p.move) {
      case 'push':
      case 'crashzoom':
      case 'pull': {
        const f = 1 - a / 100
        const ox = p.move === 'crashzoom' ? W * 0.71 : cx
        const oy = p.move === 'crashzoom' ? H * 0.5 : cy
        dashedRect(ctx, ox - (ox * f), oy - (oy * f), W * f, H * f, k)
        break
      }
      case 'pan':
      case 'whip': arrow(ctx, [[W * 0.3, H * 0.9], [W * 0.3 + Math.min(W * 0.45, (a / 100) * W * 0.9 + m), H * 0.9]], k); break
      case 'tilt':
      case 'crane': arrow(ctx, [[W * 0.9, H * 0.7], [W * 0.9, H * 0.25]], k); break
      case 'orbit': {
        const pts = []
        for (let i = 0; i <= 16; i++) {
          const ang = Math.PI * (0.15 + 0.7 * (i / 16))
          pts.push([cx + Math.cos(ang) * W * 0.36, H * 0.86 + Math.sin(ang) * H * 0.07 - H * 0.07])
        }
        arrow(ctx, pts.reverse(), k)
        break
      }
      case 'roll': {
        const pts = []
        for (let i = 0; i <= 16; i++) {
          const ang = -Math.PI * 0.9 + Math.PI * 0.8 * (i / 16)
          pts.push([cx + Math.cos(ang) * H * 0.36, cy + Math.sin(ang) * H * 0.36])
        }
        arrow(ctx, pts, k)
        break
      }
      default:
    }
  },
}

function focusAt(p, t) {
  if (p.from === p.to) return p.from
  const half = 0.4 + p.seconds + 0.8
  const ph = t % (2 * half)
  const q = inout(clamp(((ph % half) - 0.4) / p.seconds))
  return ph < half ? lerp(p.from, p.to, q) : lerp(p.to, p.from, q)
}
KINDS.focus = {
  period: (p) => (p.from === p.to ? 2 : 2 * (0.4 + p.seconds + 0.8)),
  poster: () => 0,
  // the picture only changes while focus moves; on the holds the runner skips the draw
  key: (p, t) => focusAt(p, t).toFixed(3),
  draw(ctx, W, H, p, t) {
    const k = W / 160
    const f = focusAt(p, t)
    const blurOf = (d) => p.blurPx * k * Math.abs(d - f)
    const layer = (d, draw) => {
      const b = blurOf(d)
      ctx.save()
      if (b > 0.25) ctx.filter = `blur(${b.toFixed(2)}px)`
      draw()
      ctx.restore()
    }
    ctx.fillStyle = C.lit
    ctx.fillRect(0, 0, W, H)
    layer(1, () => {
      ctx.fillStyle = C.hills
      ctx.beginPath()
      ctx.moveTo(-W * 0.1, H * 0.74)
      ;[[0.14, 0.36], [0.28, 0.56], [0.46, 0.2], [0.64, 0.5], [0.8, 0.3], [1.1, 0.74]].forEach(([x, y]) => ctx.lineTo(W * x, H * y))
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = C.ground
      ctx.fillRect(-W * 0.1, H * 0.7, W * 1.2, H * 0.4)
    })
    layer(0.5, () => figure(ctx, W * 0.66, H * 0.8, H * 0.38, C.ink))
    layer(0, () => {
      ctx.fillStyle = C.ink
      circle(ctx, W * 0.2, H * 1.02, H * 0.42)
      ctx.fill()
    })
  },
}

/* transition: frame A is light with a dark round shape, frame B is dark with a light block */
function frameA(ctx, W, H) {
  ctx.fillStyle = C.lit
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = C.ink
  circle(ctx, W * 0.34, H * 0.5, H * 0.27)
  ctx.fill()
}
function frameB(ctx, W, H, kind) {
  ctx.fillStyle = C.ink
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = C.lit
  if (kind === 'match') {
    circle(ctx, W * 0.34, H * 0.5, H * 0.27)
    ctx.fill()
    ctx.fillStyle = C.mid
    ctx.fillRect(0, H * 0.84, W, H * 0.16)
  } else {
    rrect(ctx, W * 0.6, H * 0.22, W * 0.26, H * 0.56, H * 0.03)
    ctx.fill()
  }
}
KINDS.transition = {
  timing(p) {
    const dur = p.frames / 24
    const half = 0.8 + dur + 0.8
    return { dur, half }
  },
  period(p) {
    return 2 * this.timing(p).half
  },
  poster: () => 0,
  draw(ctx, W, H, p, t, still) {
    const { dur, half } = this.timing(p)
    const instant = p.kind === 'cut' || p.kind === 'match' || p.kind === 'flash'
    const A = () => frameA(ctx, W, H)
    const B = () => frameB(ctx, W, H, p.kind)
    if (still && instant) {
      // at rest: the two frames side by side with the cut between them
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, W / 2, H)
      ctx.clip()
      A()
      ctx.restore()
      ctx.save()
      ctx.beginPath()
      ctx.rect(W / 2, 0, W / 2, H)
      ctx.clip()
      B()
      ctx.restore()
      ctx.fillStyle = p.kind === 'flash' ? C.flash : C.paper
      ctx.fillRect(W / 2 - (p.kind === 'flash' ? W * 0.03 : 1), 0, p.kind === 'flash' ? W * 0.06 : 2, H)
      return
    }
    let from = A, to = B, q
    if (still) q = p.kind === 'iris' || p.kind === 'dip' || p.kind === 'flood' ? 0.3 : p.kind === 'carry' ? 0.42 : 0.5
    else {
      const ph = t % (2 * half)
      if (ph >= half) [from, to] = [B, A]
      const local = ph % half
      q = instant ? (local >= 0.8 ? 1 : 0) : clamp((local - 0.8) / dur)
      if (p.kind === 'flash' && local >= 0.8 && local < 0.8 + Math.max(dur, 2 / 24)) {
        ctx.fillStyle = C.flash
        ctx.fillRect(0, 0, W, H)
        return
      }
    }
    const e = inout(q)
    switch (p.kind) {
      case 'cut':
      case 'match':
      case 'flash':
        ;(q < 1 ? from : to)()
        break
      case 'dissolve':
        from()
        ctx.globalAlpha = e
        to()
        ctx.globalAlpha = 1
        break
      case 'dip':
        if (q < 0.5) from()
        else to()
        ctx.globalAlpha = q < 0.5 ? q * 2 : (1 - q) * 2
        ctx.fillStyle = C.black
        ctx.fillRect(0, 0, W, H)
        ctx.globalAlpha = 1
        break
      case 'wipe': {
        from()
        const x = e * W
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, 0, x, H)
        ctx.clip()
        to()
        ctx.restore()
        ctx.fillStyle = C.mid
        ctx.fillRect(x - W * 0.02, 0, W * 0.04, H)
        break
      }
      case 'iris': {
        const R = Math.hypot(W, H) / 2
        ctx.fillStyle = C.black
        ctx.fillRect(0, 0, W, H)
        const r = q < 0.5 ? (1 - out(q * 2)) * R : EASE.in((q - 0.5) * 2) * R
        ctx.save()
        circle(ctx, W / 2, H / 2, r)
        ctx.clip()
        ;(q < 0.5 ? from : to)()
        ctx.restore()
        break
      }
      case 'zoom': {
        ctx.save()
        const zi = lerp(0.82, 1, e)
        ctx.translate(W / 2, H / 2)
        ctx.scale(zi, zi)
        ctx.translate(-W / 2, -H / 2)
        to()
        ctx.restore()
        ctx.save()
        ctx.globalAlpha = 1 - e
        const zo = 1 + EASE.in(q) * 2.2
        ctx.translate(W / 2, H / 2)
        ctx.scale(zo, zo)
        ctx.translate(-W / 2, -H / 2)
        from()
        ctx.restore()
        break
      }
      case 'carry': {
        const fwd = from === A
        ;(e < 0.5 ? from : to)()
        // the hero shape is drawn on its own, so cover it in both frames first
        ctx.fillStyle = e < 0.5 ? (fwd ? C.lit : C.ink) : fwd ? C.ink : C.lit
        const ax = W * 0.34, ay = H * 0.5, bx = W * 0.73, by = H * 0.5
        if (e < 0.5 && fwd) {
          circle(ctx, ax, ay, H * 0.28)
          ctx.fill()
        }
        if (e >= 0.5 && fwd) ctx.fillRect(W * 0.59, H * 0.21, W * 0.28, H * 0.58)
        if (!fwd && e < 0.5) ctx.fillRect(W * 0.59, H * 0.21, W * 0.28, H * 0.58)
        if (!fwd && e >= 0.5) {
          circle(ctx, ax, ay, H * 0.28)
          ctx.fill()
        }
        const s = fwd ? e : 1 - e
        const x = lerp(ax, bx, s), y = lerp(ay, by, s) - Math.sin(s * Math.PI) * H * 0.3
        ctx.fillStyle = e < 0.5 === fwd ? C.ink : C.lit
        if (still) {
          ctx.save()
          ctx.strokeStyle = C.ink
          ctx.globalAlpha = 0.5
          ctx.lineWidth = 1.4 * (W / 160)
          ctx.setLineDash([3 * (W / 160), 3 * (W / 160)])
          ctx.beginPath()
          for (let i = 0; i <= 20; i++) {
            const ss = i / 20
            const px = lerp(ax, bx, ss), py = lerp(ay, by, ss) - Math.sin(ss * Math.PI) * H * 0.3
            i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)
          }
          ctx.stroke()
          ctx.restore()
          ctx.fillStyle = C.ink
        }
        circle(ctx, x, y, H * 0.12)
        ctx.fill()
        break
      }
      case 'morph': {
        const fwd = from === A
        const s = fwd ? e : 1 - e
        A()
        const x = lerp(W * 0.6, 0, s), y = lerp(H * 0.36, 0, s), w = lerp(W * 0.14, W, s), h = lerp(H * 0.28, H, s)
        ctx.fillStyle = C.ink
        rrect(ctx, x, y, w, h, lerp(H * 0.04, 0, s))
        ctx.fill()
        if (s > 0.75) {
          ctx.globalAlpha = (s - 0.75) / 0.25
          B()
          ctx.globalAlpha = 1
        }
        break
      }
      case 'push': {
        // B pushes A out of the frame
        ctx.save()
        ctx.translate(-e * W, 0)
        from()
        ctx.restore()
        ctx.save()
        ctx.translate((1 - e) * W, 0)
        to()
        ctx.restore()
        break
      }
      case 'flood': {
        // a flat colour fills the frame from the left, then drains away to the right, leaving B
        ;(q < 0.5 ? from : to)()
        ctx.fillStyle = C.red
        if (q < 0.5) ctx.fillRect(0, 0, W * out(q * 2), H)
        else {
          const x = W * out((q - 0.5) * 2)
          ctx.fillRect(x, 0, W - x, H)
        }
        break
      }
      case 'grid': {
        // B opens tile by tile across a grid, the tiles starting a frame or two apart
        from()
        const cols = 6, rows = 4, tw = W / cols, th = H / rows
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const lq = clamp((q - ((c + r) / (cols + rows - 2)) * 0.6) / 0.4)
            if (lq <= 0) continue
            ctx.save()
            ctx.beginPath()
            ctx.rect(c * tw + (tw * (1 - lq)) / 2, r * th + (th * (1 - lq)) / 2, tw * lq, th * lq)
            ctx.clip()
            to()
            ctx.restore()
          }
        }
        break
      }
      case 'flip': {
        // the frame turns on its vertical axis and the back side is B
        ctx.fillStyle = C.mid
        ctx.fillRect(0, 0, W, H)
        ctx.save()
        ctx.translate(W / 2, H / 2)
        ctx.scale(Math.max(0.02, Math.abs(Math.cos(e * Math.PI))), 1)
        ctx.translate(-W / 2, -H / 2)
        ;(e < 0.5 ? from : to)()
        ctx.restore()
        break
      }
      case 'glitch': {
        // horizontal slices jump sideways and flip between A and B
        const r = rng(`glitch${Math.floor(q * 12)}`)
        const n = 10, amp = Math.sin(q * Math.PI) * W * 0.2
        for (let i = 0; i < n; i++) {
          ctx.save()
          ctx.beginPath()
          ctx.rect(0, (i * H) / n, W, H / n + 1)
          ctx.clip()
          ctx.translate((r() - 0.5) * 2 * amp, 0)
          ;(q + (r() - 0.5) * 0.5 > 0.5 ? to : from)()
          ctx.restore()
        }
        break
      }
      case 'leak': {
        // a warm light sweeps across while A dissolves to B
        from()
        ctx.globalAlpha = e
        to()
        ctx.globalAlpha = 1
        const a = Math.sin(q * Math.PI), cx = W * (0.15 + 0.7 * q), cy = H * 0.3
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, W * 0.75)
        g.addColorStop(0, `rgba(255,170,70,${0.95 * a})`)
        g.addColorStop(1, 'rgba(255,90,40,0)')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, W, H)
        break
      }
      default:
        from()
    }
  },
}

/* enter: one card, or a row of cards, arrives and holds */
function card(ctx, x, y, w, h, k, alpha = 1, scale = 1, outline = false) {
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.translate(x + w / 2, y + h / 2)
  ctx.scale(scale, scale)
  ctx.translate(-w / 2, -h / 2)
  rrect(ctx, 0, 0, w, h, Math.min(w, h) * 0.08)
  if (outline) {
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 1.2 * k
    ctx.setLineDash([3 * k, 3 * k])
    ctx.stroke()
  } else {
    ctx.fillStyle = C.ink
    ctx.fill()
    ctx.fillStyle = C.lit
    ctx.fillRect(w * 0.14, h * 0.26, w * 0.46, h * 0.12)
    ctx.fillStyle = C.mid
    ctx.fillRect(w * 0.14, h * 0.52, w * 0.3, h * 0.12)
  }
  ctx.restore()
}
function springCurve(q, s0, peak) {
  const settle = 1 - (peak - 1) * 0.35
  if (q < 0.55) return lerp(s0, peak, out(q / 0.55))
  if (q < 0.8) return lerp(peak, settle, inout((q - 0.55) / 0.25))
  return lerp(settle, 1, out((q - 0.8) / 0.2))
}
KINDS.enter = {
  timing: (p) => ({ lead: 0.4, dur: p.ms / 1000, hold: 1.1 }),
  period(p) {
    const { lead, dur, hold } = this.timing(p)
    return lead + dur + hold
  },
  poster(p) {
    return this.period(p) - 0.01
  },
  draw(ctx, W, H, p, t, still) {
    const k = W / 160
    const { lead, dur } = this.timing(p)
    const q = still ? 1 : clamp((t - lead) / dur)
    ctx.fillStyle = C.lit
    ctx.fillRect(0, 0, W, H)
    const bw = W * 0.36, bh = H * 0.44, bx = (W - bw) / 2, by = (H - bh) / 2
    const ghosts = (fn, qs = [0.2, 0.45, 0.7]) => {
      if (!still) return
      qs.forEach((gq, i) => {
        ctx.save()
        ctx.globalAlpha = 0.1 + i * 0.07
        fn(gq)
        ctx.restore()
      })
    }
    switch (p.kind) {
      case 'fade': {
        const draw = (qq) => card(ctx, bx, by + p.from * k * (1 - out(qq)), bw, bh, k, out(qq) * 0.999 + 0.001)
        ghosts(draw, [0, 0.35])
        draw(q)
        break
      }
      case 'spring':
      case 'scale': {
        const s0 = p.from / 100, peak = 1 + (p.overshoot ?? 0) / 100
        card(ctx, bx, by, bw, bh, k, 0.55, 1, true)
        if (still) card(ctx, bx, by, bw, bh, k, 0.6, peak + 0.06, true)
        if (still) card(ctx, bx, by, bw, bh, k, 0.3, s0, false)
        const s = springCurve(q, s0, peak)
        card(ctx, bx, by, bw, bh, k, clamp(q * 4), s)
        break
      }
      case 'stagger': {
        const n = p.count ?? 4
        const gap = W * 0.03
        const w = Math.min(W * 0.16, (W * 0.8 - gap * (n - 1)) / n), h = H * 0.42
        const x0 = (W - (w * n + gap * (n - 1))) / 2
        const step = n > 1 ? (dur * 0.4) / (n - 1) : 0
        const d = dur * 0.6
        for (let i = 0; i < n; i++) {
          const qi = still ? 1 : clamp((t - lead - i * step) / d)
          if (still) {
            ctx.save()
            ctx.globalAlpha = 0.14
            card(ctx, x0 + i * (w + gap), by + p.from * k * 0.6, w, h, k)
            ctx.restore()
          }
          card(ctx, x0 + i * (w + gap), (H - h) / 2 + p.from * k * (1 - out(qi)), w, h, k, out(qi) * 0.999 + 0.001)
        }
        break
      }
      case 'pulse': {
        const base = p.from / 100, peak = (p.overshoot ?? 6) / 100
        const s = base * (1 + peak * (q < 0.35 ? out(q / 0.35) : 1 - inout((q - 0.35) / 0.65)))
        if (still) card(ctx, bx, by, bw, bh, k, 0.6, base * (1 + peak) + 0.04, true)
        card(ctx, bx, by, bw, bh, k, 1, still ? base : s)
        break
      }
      case 'shake': {
        const x = p.from * k * Math.sin(q * Math.PI * 8) * (1 - q)
        if (still) {
          card(ctx, bx - p.from * k, by, bw, bh, k, 0.16)
          card(ctx, bx + p.from * k, by, bw, bh, k, 0.16)
        }
        card(ctx, bx + x, by, bw, bh, k)
        break
      }
      case 'steps': {
        const steps = p.steps ?? 6
        const x0 = W * 0.14, x1 = W * 0.86, w = W * 0.07, h = H * 0.3
        const posAt = (s) => lerp(x0, x1, (p.from + ((100 - p.from) * s) / steps) / 100)
        ctx.fillStyle = C.ink
        ctx.fillRect(x0, H * 0.72, x1 - x0, Math.max(1, 1.2 * k))
        for (let s = 0; s <= steps; s++) ctx.fillRect(posAt(s) - 0.6 * k, H * 0.69, Math.max(1, 1.2 * k), H * 0.06)
        if (still) for (let s = 0; s < steps; s++) card(ctx, posAt(s) - w / 2, H * 0.36, w, h, k, 0.13)
        const cur = Math.min(steps, Math.floor(q * steps + 1e-9))
        card(ctx, posAt(cur) - w / 2, H * 0.36, w, h, k)
        break
      }
      case 'draw': {
        ctx.save()
        ctx.strokeStyle = C.ink
        ctx.lineWidth = 3 * k
        ctx.lineCap = 'round'
        const path = new Path2D()
        path.moveTo(W * 0.16, H * 0.62)
        path.bezierCurveTo(W * 0.34, H * 0.2, W * 0.5, H * 0.92, W * 0.66, H * 0.44)
        path.bezierCurveTo(W * 0.74, H * 0.24, W * 0.8, H * 0.32, W * 0.86, H * 0.38)
        const L = W * 1.2
        ctx.setLineDash([L * out(q), L])
        ctx.stroke(path)
        ctx.restore()
        break
      }
      default:
        card(ctx, bx, by, bw, bh, k)
    }
  },
}

/* motion: one card makes a named move (rotate, flip, swing, slide, bounce, wobble, shadow, ken burns and so on). */
const DIRS = { center: [0, 0], top: [0, -1], tr: [1, -1], right: [1, 0], br: [1, 1], bottom: [0, 1], bl: [-1, 1], left: [-1, 0], tl: [-1, -1] }
// moves that ease the arrival themselves (the rest are run through an ease-out going in, an ease-in going out)
const OWN_TIMING = new Set(['swing', 'bounce', 'wobble', 'jello', 'vibrate', 'flicker', 'blink', 'shadowdrop', 'shadowpop', 'shadowinset', 'squash', 'rubber', 'tada', 'hinge', 'kenburns', 'bgpan', 'colorchange', 'lightspeed', 'jackbox', 'back', 'anticipate'])
const BACKGROUND = new Set(['kenburns', 'bgpan', 'colorchange'])
function bounceOut(x) {
  const n = 7.5625, d = 2.75
  if (x < 1 / d) return n * x * x
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375
  return n * (x -= 2.625 / d) * x + 0.984375
}
function keys(p, ks) {
  // ks: [[at, value], ...] sorted by at
  if (p <= ks[0][0]) return ks[0][1]
  for (let i = 1; i < ks.length; i++) {
    if (p <= ks[i][0]) return lerp(ks[i - 1][1], ks[i][1], (p - ks[i - 1][0]) / (ks[i][0] - ks[i - 1][0]))
  }
  return ks[ks.length - 1][1]
}
// The pose of the card when the move is `p` of the way through (1 is at rest for in and out, a phase 0 to 1 for loops).
function motionPose(m, p, o, W, H, loop) {
  const bw = W * 0.36, bh = H * 0.44
  const [vx, vy] = DIRS[o.dir ?? 'center']
  const n = Math.hypot(vx, vy) || 1
  const ux = vx / n, uy = vy / n
  const a = o.amount
  const f = o.fade ? clamp(p * 1.6) : 1
  const pose = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, skx: 0, sky: 0, alpha: 1, blur: 0, px: (vx * bw) / 2, py: (vy * bh) / 2, sh: null }
  switch (m) {
    case 'scale':
      if (loop) pose.sx = pose.sy = 1 - (1 - a / 100) * Math.sin(p * Math.PI)
      else {
        pose.sx = pose.sy = lerp(a / 100, 1, p)
        pose.alpha = f
      }
      break
    case 'rotate':
      pose.rot = (1 - p) * a
      pose.alpha = f
      break
    case 'swirl': {
      pose.px = pose.py = 0
      pose.rot = (1 - p) * a
      const s = lerp(0.25, 1, p)
      pose.sx = pose.sy = s
      pose.dx = ux * (1 - p) * W * 0.22
      pose.dy = uy * (1 - p) * H * 0.22
      pose.alpha = f
      break
    }
    case 'flip': {
      const phi = ((1 - p) * a * Math.PI) / 180
      const c = Math.cos(phi)
      if (o.axis === 'y') pose.sx = c
      else if (o.axis === 'd') {
        pose.sx = c
        pose.skx = (1 - p) * 18
      } else pose.sy = c
      pose.alpha = f
      break
    }
    case 'swing':
      pose.rot = a * Math.cos(p * Math.PI * 3) * (1 - p)
      pose.alpha = f
      break
    case 'slide':
      pose.px = pose.py = 0
      pose.dx = ux * (1 - p) * W * (a / 100)
      pose.dy = uy * (1 - p) * H * (a / 100) * 1.4
      pose.alpha = f
      if (o.blur) pose.blur = (1 - p) * 7
      break
    case 'zoomz':
      pose.px = pose.py = 0
      pose.sx = pose.sy = lerp(a / 100, 1, p)
      pose.dx = ux * (1 - p) * W * 0.12
      pose.dy = uy * (1 - p) * H * 0.12
      pose.alpha = f
      break
    case 'roll':
      pose.px = pose.py = 0
      pose.dx = ux * (1 - p) * W * 0.5
      pose.dy = uy * (1 - p) * H * 0.55
      pose.rot = (1 - p) * a * (ux !== 0 ? Math.sign(ux) : Math.sign(-uy))
      pose.alpha = f
      if (o.blur) pose.blur = (1 - p) * 6
      break
    case 'elliptic':
      pose.px = pose.py = 0
      pose.dx = ux * (1 - p) * W * 0.4 - uy * Math.sin((1 - p) * Math.PI) * W * 0.16
      pose.dy = uy * (1 - p) * H * 0.5 + ux * Math.sin((1 - p) * Math.PI) * H * 0.2
      pose.alpha = f
      break
    case 'bounce': {
      const e = bounceOut(p)
      pose.px = pose.py = 0
      if (vx === 0 && vy === 0) pose.sx = pose.sy = 1 + (1 - e) * (a / 100)
      else {
        pose.dx = ux * (1 - e) * W * (a / 100)
        pose.dy = uy * (1 - e) * H * (a / 100) * 1.3
      }
      pose.alpha = clamp(p * 5)
      break
    }
    case 'tilt':
      pose.px = pose.py = 0
      pose.skx = (1 - p) * a
      pose.dx = ux * (1 - p) * W * 0.3
      pose.dy = uy * (1 - p) * H * 0.3
      pose.alpha = f
      break
    case 'slit': {
      const t1 = clamp(p * 2), t2 = clamp(p * 2 - 1)
      pose.px = pose.py = 0
      if (o.axis === 'y') {
        pose.sy = 0.03 + 0.97 * t1
        pose.sx = 0.03 + 0.97 * t2
      } else {
        pose.sx = 0.03 + 0.97 * t1
        pose.sy = 0.03 + 0.97 * t2
      }
      break
    }
    case 'puff':
      pose.px = pose.py = 0
      pose.sx = pose.sy = lerp(a / 100, 1, p)
      pose.blur = (1 - p) * 8
      pose.alpha = clamp(p * 2)
      break
    case 'back': {
      const t = clamp(p / 0.6)
      pose.px = pose.py = 0
      pose.dx = ux * (1 - t) * W * 0.6
      pose.dy = uy * (1 - t) * H * 0.9
      pose.sx = pose.sy = p < 0.6 ? 0.7 : lerp(0.7, 1, (p - 0.6) / 0.4)
      pose.alpha = lerp(0.7, 1, p)
      break
    }
    case 'lightspeed':
      pose.px = pose.py = 0
      pose.dx = ux * (1 - p) * W * 0.6
      pose.skx = a * keys(p, [[0, -1], [0.6, 0.66], [0.8, -0.17], [1, 0]])
      pose.alpha = clamp(p * 3)
      break
    case 'jackbox': {
      pose.px = 0
      pose.py = bh / 2
      pose.sx = pose.sy = lerp(0.1, 1, clamp(p / 0.5))
      pose.rot = a * keys(p, [[0, 1], [0.5, -0.33], [0.7, 0.1], [0.85, -0.1], [1, 0]])
      pose.alpha = clamp(p * 6)
      break
    }
    case 'anticipate': {
      pose.px = pose.py = 0
      const start = -W * 0.3
      pose.dx = p < 0.2 ? start - W * 0.05 * Math.sin((p / 0.2) * Math.PI * 0.5) : lerp(start - W * 0.05, 0, out((p - 0.2) / 0.8))
      break
    }
    case 'wobble':
      pose.dx = a * Math.sin(p * Math.PI * 6) * (1 - p)
      pose.rot = 0.5 * a * Math.sin(p * Math.PI * 6) * (1 - p)
      break
    case 'jello':
      pose.px = pose.py = 0
      pose.skx = a * Math.sin(p * Math.PI * 6) * (1 - p)
      pose.sky = 0.5 * pose.skx
      break
    case 'vibrate': {
      const r = rng(`v${Math.floor(p * 30)}`)
      pose.px = pose.py = 0
      pose.dx = (r() - 0.5) * 2 * a
      pose.dy = (r() - 0.5) * 1.2 * a
      break
    }
    case 'flicker': {
      const r = rng(`f${Math.floor(p * 14)}`)
      pose.alpha = r() > 0.45 ? 1 : 0.15
      if (p > 0.92) pose.alpha = 1
      break
    }
    case 'blink':
      pose.alpha = Math.floor(p * 4) % 2 === 0 || p > 0.99 ? 1 : 0.08
      break
    case 'shadowdrop':
    case 'shadowpop': {
      const k = Math.sin(p * Math.PI)
      pose.sh = { x: ux * a * k * 0.5, y: uy * a * k * 0.5 + (vx === 0 && vy === 0 ? a * k * 0.25 : 0), b: a * 1.4 * k, solid: m === 'shadowpop' }
      if (m === 'shadowpop') {
        pose.dx = -ux * a * k * 0.3
        pose.dy = -uy * a * k * 0.3
      }
      break
    }
    case 'shadowinset':
      pose.inset = { k: Math.sin(p * Math.PI), ux, uy }
      break
    case 'squash': {
      const s = Math.max(0, 1 - Math.min(p, 1 - p) / 0.15) // squashed as it lands, stretched a little in the air
      pose.px = 0
      pose.py = bh / 2
      pose.sy = 1 - 0.3 * s + 0.08 * Math.sin(p * Math.PI)
      pose.sx = 1 / pose.sy
      pose.dy = -Math.sin(p * Math.PI) * H * 0.14
      break
    }
    case 'rubber': {
      pose.sx = keys(p, [[0, 1], [0.3, 1.25], [0.4, 0.75], [0.5, 1.15], [0.65, 0.95], [0.75, 1.05], [1, 1]])
      pose.sy = keys(p, [[0, 1], [0.3, 0.75], [0.4, 1.25], [0.5, 0.85], [0.65, 1.05], [0.75, 0.95], [1, 1]])
      break
    }
    case 'tada': {
      const s = keys(p, [[0, 1], [0.1, 0.9], [0.2, 1.1], [0.9, 1.1], [1, 1]])
      pose.sx = pose.sy = s
      if (p > 0.1 && p < 0.9) pose.rot = (Math.floor((p - 0.1) / 0.1) % 2 ? -1 : 1) * 3 * (p > 0.2 ? 1 : 0.5)
      break
    }
    case 'hinge': {
      pose.px = -bw / 2
      pose.py = -bh / 2
      pose.rot = keys(p, [[0, 0], [0.2, 80], [0.4, 60], [0.6, 80], [0.8, 60], [1, 60]])
      if (p > 0.8) {
        pose.dy = ((p - 0.8) / 0.2) * H * 0.6
        pose.alpha = 1 - (p - 0.8) / 0.2
      }
      break
    }
    default:
      break
  }
  return pose
}
function motionCard(ctx, W, H, k, po) {
  const bw = W * 0.36, bh = H * 0.44
  ctx.save()
  ctx.translate(W / 2 + po.dx, H / 2 + po.dy)
  ctx.translate(po.px, po.py)
  ctx.rotate((po.rot * Math.PI) / 180)
  ctx.transform(1, Math.tan((po.sky * Math.PI) / 180), Math.tan((po.skx * Math.PI) / 180), 1, 0, 0)
  ctx.scale(po.sx, po.sy)
  ctx.translate(-po.px, -po.py)
  ctx.globalAlpha *= clamp(po.alpha, 0, 1)
  if (po.blur > 0.2) ctx.filter = `blur(${po.blur * k}px)`
  if (po.sh) {
    ctx.shadowColor = po.sh.solid ? C.ink : 'rgba(39,29,22,0.55)'
    ctx.shadowOffsetX = po.sh.x * k
    ctx.shadowOffsetY = po.sh.y * k
    ctx.shadowBlur = po.sh.solid ? 0 : po.sh.b * k
  }
  card(ctx, -bw / 2, -bh / 2, bw, bh, k)
  if (po.inset) {
    // an inner shadow that grows from the side the direction points at
    ctx.save()
    rrect(ctx, -bw / 2, -bh / 2, bw, bh, Math.min(bw, bh) * 0.08)
    ctx.clip()
    const { k: ik, ux, uy } = po.inset
    const g = ctx.createLinearGradient(0, 0, ux * bw * 0.5 || 0.001, uy * bh * 0.5 || 0.001)
    g.addColorStop(0, 'rgba(233,221,196,0)')
    g.addColorStop(1, `rgba(233,221,196,${0.55 * ik})`)
    ctx.fillStyle = g
    ctx.fillRect(-bw / 2, -bh / 2, bw, bh)
    if (!ux && !uy) {
      ctx.strokeStyle = `rgba(233,221,196,${0.5 * ik})`
      ctx.lineWidth = bw * 0.16 * ik
      ctx.strokeRect(-bw / 2, -bh / 2, bw, bh)
    }
    ctx.restore()
  }
  ctx.restore()
}
function motionBackground(ctx, W, H, p, q, still) {
  const [vx, vy] = DIRS[p.dir ?? 'center']
  if (p.move === 'kenburns') {
    const s = 1 + (p.amount / 100) * q
    const ox = W / 2 + vx * W * 0.45, oy = H / 2 + vy * H * 0.45
    scene(ctx, W, H, (_depth, fn) => {
      ctx.save()
      ctx.translate(ox, oy)
      ctx.scale(s, s)
      ctx.translate(-ox, -oy)
      fn()
      ctx.restore()
    })
    return
  }
  if (p.move === 'bgpan') {
    ctx.fillStyle = C.lit
    ctx.fillRect(0, 0, W, H)
    const step = W / 5
    const off = q * step * 2.4
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, W, H)
    ctx.clip()
    ctx.translate(-vx * off, -vy * off)
    for (let i = -14; i < 20; i++) {
      ctx.fillStyle = i % 2 ? C.ground : C.hills
      ctx.beginPath()
      ctx.moveTo(i * step, -H * 2)
      ctx.lineTo(i * step + step, -H * 2)
      ctx.lineTo(i * step + step - H * 4, H * 2)
      ctx.lineTo(i * step - H * 4, H * 2)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
    return
  }
  // colorchange: the backdrop steps through `amount` colours
  const cols = [C.sky, C.sun, C.red, C.grass, C.mid].slice(0, Math.max(2, Math.min(5, Math.round(p.amount))))
  const pos = q * (cols.length - 1)
  const i = Math.min(cols.length - 2, Math.floor(pos))
  const mix = pos - i
  ctx.fillStyle = cols[i]
  ctx.fillRect(0, 0, W, H)
  ctx.globalAlpha = mix
  ctx.fillStyle = cols[i + 1]
  ctx.fillRect(0, 0, W, H)
  ctx.globalAlpha = 1
  if (still) {
    const w = W / cols.length
    cols.forEach((c, j) => {
      ctx.fillStyle = c
      ctx.fillRect(j * w, H * 0.88, w, H * 0.12)
    })
  }
}
KINDS.motion = {
  timing(p) {
    const dur = p.ms / 1000
    if (p.mode === 'out') return { lead: 0.7, dur, hold: 0.45 }
    if (p.mode === 'loop') return { lead: 0.3, dur, hold: 0.7 }
    return { lead: 0.3, dur, hold: 1 }
  },
  period(p) {
    const { lead, dur, hold } = this.timing(p)
    return lead + dur + hold
  },
  poster(p) {
    // a moment where the card sits at rest (and for the moves that never rest, partway through)
    const { lead, dur } = this.timing(p)
    if (BACKGROUND.has(p.move)) return lead + dur * 0.6
    return p.mode === 'out' ? 0 : lead + dur + 0.01
  },
  draw(ctx, W, H, p, t, still) {
    const k = W / 160
    const { lead, dur } = this.timing(p)
    const loop = p.mode === 'loop'
    let q = clamp((t - lead) / dur)
    if (p.mode === 'out' && t > lead + dur) q = 1
    if (BACKGROUND.has(p.move)) {
      const qq = still ? 0.6 : p.move === 'kenburns' ? out(q) : q
      motionBackground(ctx, W, H, p, qq, still)
      return
    }
    ctx.fillStyle = C.lit
    ctx.fillRect(0, 0, W, H)
    // pa: how far through the arrival (1 is at rest); loops use the plain phase
    const arrive = (x) => (OWN_TIMING.has(p.move) ? x : out(x))
    const leave = (x) => (OWN_TIMING.has(p.move) ? 1 - x : 1 - EASE.in(x))
    let pa
    if (loop) pa = q
    else if (p.mode === 'out') pa = leave(q)
    else pa = arrive(q)
    if (still) {
      // the trace: faint cards along the move, then the card at rest
      const marks = loop ? [0.15, 0.3, 0.45, 0.6, 0.75] : [0.1, 0.3, 0.55]
      marks.forEach((m, i) => {
        ctx.save()
        ctx.globalAlpha = 0.1 + i * 0.03
        motionCard(ctx, W, H, k, motionPose(p.move, m, p, W, H, loop))
        ctx.restore()
      })
      pa = loop && p.move === 'hinge' ? 0 : 1
    }
    const po = motionPose(p.move, pa, p, W, H, loop)
    if (p.mode === 'out' && !still && t > lead + dur) return
    motionCard(ctx, W, H, k, po)
  },
}

/* shot: a figure in a frame at a named size, angle and composition guide */
const SHOT_SCALE = { establishing: 0.07, 'extreme-wide': 0.14, wide: 0.28, full: 0.62, 'medium-wide': 0.9, cowboy: 1.12, medium: 1.45, 'medium-close': 1.9, close: 2.8, 'extreme-close': 5.2 }
KINDS.shot = {
  period: () => 2.4,
  poster: () => 0,
  draw(ctx, W, H, p, t, still) {
    const k = W / 160
    const s = SHOT_SCALE[p.size] ?? 0.62
    const guide = p.guide ?? 'none'
    const angle = p.angle ?? 'eye'
    const drift = still ? 0 : Math.sin((t / 2.4) * Math.PI * 2) * 0.012 // the frame breathes a little so the loop is visible
    ctx.save()
    if (angle === 'dutch') {
      ctx.translate(W / 2, H / 2)
      ctx.rotate((-14 * Math.PI) / 180)
      ctx.scale(1.35, 1.35)
      ctx.translate(-W / 2, -H / 2)
    }
    // the world: sky and ground split at the horizon
    const hz = { eye: 0.58, low: 0.84, high: 0.26, dutch: 0.58, overhead: -1, ground: 0.93, shoulder: 0.58 }[angle] ?? 0.58
    ctx.fillStyle = C.lit
    ctx.fillRect(-W, -H, W * 3, H * 3)
    if (hz >= 0) {
      ctx.fillStyle = C.ground
      ctx.fillRect(-W, H * hz, W * 3, H * 2)
      ctx.fillStyle = C.hills
      ctx.beginPath()
      ctx.moveTo(-W, H * hz)
      for (let i = 0; i <= 8; i++) ctx.lineTo(-W + (i / 8) * W * 3, H * hz - (i % 2 ? H * 0.12 : H * 0.03))
      ctx.lineTo(W * 2, H * hz)
      ctx.fill()
    } else {
      // overhead: a floor of tiles
      ctx.fillStyle = C.ground
      for (let i = -2; i < 10; i++) for (let j = -2; j < 8; j++) if ((i + j) % 2 === 0) ctx.fillRect((i * W) / 6, (j * H) / 5, W / 6, H / 5)
    }
    // the figure's place in the frame
    let fx = W * 0.5 + (guide === 'thirds' ? -W * 0.17 : guide === 'space' ? -W * 0.3 : 0)
    if (angle === 'shoulder') fx = W * 0.62
    const fh = H * s * (angle === 'low' || angle === 'ground' ? 1.12 : angle === 'high' ? 0.88 : 1) * (1 + drift)
    const headY = s >= 1 ? H * 0.3 : H * (hz >= 0 ? Math.min(0.5, hz) : 0.5) - fh * 0.5
    if (angle === 'overhead') {
      ctx.fillStyle = C.ink
      ctx.beginPath()
      ctx.ellipse(fx, H * 0.5, Math.max(1, fh * 0.28), Math.max(1, fh * 0.16), 0, 0, Math.PI * 2)
      ctx.fill()
      circle(ctx, fx, H * 0.5, Math.max(1, fh * 0.1))
      ctx.fillStyle = C.skin
      ctx.fill()
    } else {
      const r = Math.max(0.8, fh * 0.075)
      const top = s >= 1 ? headY - r : headY
      ctx.fillStyle = C.ink
      circle(ctx, fx, top + r, r)
      ctx.fill()
      const bodyW = fh * (angle === 'low' ? 0.2 : 0.26)
      ctx.beginPath()
      ctx.moveTo(fx - bodyW * 0.55, top + r * 2.2)
      ctx.lineTo(fx + bodyW * 0.55, top + r * 2.2)
      ctx.lineTo(fx + bodyW * (angle === 'low' ? 0.9 : 0.6), top + fh)
      ctx.lineTo(fx - bodyW * (angle === 'low' ? 0.9 : 0.6), top + fh)
      ctx.closePath()
      ctx.fill()
    }
    if (angle === 'shoulder') {
      ctx.fillStyle = C.black
      ctx.beginPath()
      ctx.ellipse(-W * 0.02, H * 1.0, W * 0.34, H * 0.46, 0, 0, Math.PI * 2)
      ctx.fill()
      circle(ctx, W * 0.1, H * 0.52, H * 0.15)
      ctx.fill()
    }
    ctx.restore()
    // composition guides
    ctx.save()
    ctx.strokeStyle = C.ink
    ctx.globalAlpha = 0.55
    ctx.lineWidth = 1 * k
    if (guide === 'thirds') {
      ctx.setLineDash([3 * k, 3 * k])
      for (const f of [1 / 3, 2 / 3]) {
        ctx.beginPath()
        ctx.moveTo(W * f, 0)
        ctx.lineTo(W * f, H)
        ctx.moveTo(0, H * f)
        ctx.lineTo(W, H * f)
        ctx.stroke()
      }
    } else if (guide === 'center') {
      ctx.beginPath()
      ctx.moveTo(W / 2, 0)
      ctx.lineTo(W / 2, H)
      ctx.moveTo(0, H / 2)
      ctx.lineTo(W, H / 2)
      ctx.stroke()
    } else if (guide === 'symmetry') {
      ctx.setLineDash([5 * k, 3 * k])
      ctx.beginPath()
      ctx.moveTo(W / 2, 0)
      ctx.lineTo(W / 2, H)
      ctx.stroke()
    } else if (guide === 'frame') {
      ctx.globalAlpha = 0.9
      ctx.lineWidth = H * 0.1
      ctx.strokeRect(H * 0.05, H * 0.05, W - H * 0.1, H - H * 0.1)
    } else if (guide === 'lines') {
      for (const x of [0, W * 0.25, W * 0.75, W]) {
        ctx.beginPath()
        ctx.moveTo(x, H)
        ctx.lineTo(W / 2 + (x - W / 2) * 0.12, H * 0.5)
        ctx.stroke()
      }
    }
    ctx.restore()
  },
}

/* grade: a fixed picture with the grade on top */
function gradeScene(o, W, H) {
  const g = o.createLinearGradient(0, 0, 0, H * 0.66)
  g.addColorStop(0, '#4f93c4')
  g.addColorStop(1, C.sky)
  o.fillStyle = g
  o.fillRect(0, 0, W, H)
  o.fillStyle = C.sun
  circle(o, W * 0.72, H * 0.27, H * 0.13)
  o.fill()
  const gg = o.createLinearGradient(0, H * 0.64, 0, H)
  gg.addColorStop(0, C.grass)
  gg.addColorStop(1, '#1d3a20')
  o.fillStyle = gg
  o.fillRect(0, H * 0.64, W, H * 0.36)
  figure(o, W * 0.3, H * 0.86, H * 0.5, '#d49a76')
  o.fillStyle = C.skin
  rrect(o, W * 0.3 - H * 0.1, H * 0.86 - H * 0.29, H * 0.2, H * 0.29, [H * 0.08, H * 0.08, 0, 0])
  o.fill()
}
KINDS.grade = {
  period: () => 1,
  poster: () => 0,
  // only the grain moves (12 times a second); without grain the graded frame never changes
  key: (p, t) => (p.grain > 0 ? Math.floor(t * 12) % 12 : 0),
  draw(ctx, W, H, p, t, still, env) {
    const pw = Math.ceil(W * env.dpr), ph = Math.ceil(H * env.dpr)
    // the graded picture under the grain is the same every frame, so it is drawn once per look and size
    const sig = `grade:${pw}x${ph}:${p.saturation}:${p.contrast}:${p.tint ?? ''}:${p.halation}:${p.vignette}`
    const base = env.cache(sig, pw, ph, (b) => {
      const off = env.scratch(pw, ph)
      const o = off.getContext('2d')
      o.setTransform(env.dpr, 0, 0, env.dpr, 0, 0)
      gradeScene(o, W, H)
      b.setTransform(env.dpr, 0, 0, env.dpr, 0, 0)
      gradeLook(b, W, H, p, off)
    })
    ctx.drawImage(base, 0, 0, base.width, base.height, 0, 0, W, H)
    grain(ctx, W, H, p, t, still, env)
  },
}
function gradeLook(ctx, W, H, p, off) {
  ctx.save()
  ctx.filter = `saturate(${p.saturation}) contrast(${p.contrast})`
  ctx.drawImage(off, 0, 0, off.width, off.height, 0, 0, W, H)
  ctx.restore()
  if (p.tint) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighten'
    ctx.globalAlpha = 0.38
    ctx.fillStyle = p.tint
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }
  if (p.halation > 0) {
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    ctx.globalAlpha = p.halation
    ctx.filter = `blur(${(H * 0.07).toFixed(1)}px)`
    ctx.fillStyle = '#ff4a2a'
    circle(ctx, W * 0.72, H * 0.27, H * 0.19)
    ctx.fill()
    ctx.restore()
  }
  if (p.vignette > 0) {
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.56)
    v.addColorStop(0, 'rgba(10,8,6,0)')
    v.addColorStop(1, `rgba(10,8,6,${(p.vignette * 0.9).toFixed(3)})`)
    ctx.fillStyle = v
    ctx.fillRect(0, 0, W, H)
  }
}

function grain(ctx, W, H, p, t, still, env) {
  if (!(p.grain > 0)) return
  // film grain changes 12 times a second while the frame plays; the 12 grain frames are made once per size
  const seed = still ? 0 : Math.floor(t * 12) % 12
  const gw = Math.ceil(W / 1.5), gh = Math.ceil(H / 1.5)
  const n = env.cache(`grain:${gw}x${gh}:${seed}`, gw, gh, (nc) => {
    const img = nc.createImageData(gw, gh)
    const r = rng(`grain-${seed}`)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = r() * 255
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
      img.data[i + 3] = 255
    }
    nc.putImageData(img, 0, 0)
  })
  ctx.save()
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = Math.min(0.9, p.grain * 0.85)
  ctx.drawImage(n, 0, 0, gw, gh, 0, 0, W, H)
  ctx.restore()
}

/* type: one short word, laid out letter by letter so tracking and reveals work everywhere */
const FACE = {
  sans: '"Helvetica Neue", Helvetica, Arial, sans-serif',
  condensed: '"Big Shoulders Display", "Arial Narrow", sans-serif',
  serif: 'Newsreader, Georgia, serif',
  mono: '"JetBrains Mono", ui-monospace, monospace',
}
KINDS.type = {
  timing: (p) => {
    const n = [...p.text].length
    const dur = { static: 0, slide: 0.55, typeon: Math.max(0.4, n * 0.11), stagger: 0.35 + n * 0.06, blur: 0.5, scale: 0.7 }[p.reveal] ?? 0.5
    return { lead: 0.4, dur, hold: 1.3 }
  },
  period(p) {
    const { lead, dur, hold } = this.timing(p)
    return p.reveal === 'static' ? 2 : lead + dur + hold
  },
  poster(p) {
    return this.period(p) - 0.01
  },
  draw(ctx, W, H, p, t, still) {
    const face = p.mono ? FACE.mono : p.serif ? FACE.serif : p.condensed ? FACE.condensed : FACE.sans
    const dark = !!p.mono
    ctx.fillStyle = dark ? C.ink : C.lit
    ctx.fillRect(0, 0, W, H)
    const { lead, dur } = this.timing(p)
    const q = still || p.reveal === 'static' ? 1 : clamp((t - lead) / dur)
    const chars = [...p.text]
    let track = p.tracking / 1000
    if (p.reveal === 'scale') track = lerp(track + 0.5, track, out(q))
    const layout = (size) => {
      ctx.font = `${p.weight} ${size}px ${face}`
      const ws = chars.map((c) => ctx.measureText(c).width)
      const total = ws.reduce((a, b) => a + b, 0) + track * size * (chars.length - 1)
      return { ws, total }
    }
    const probe = layout(100)
    const size = Math.min(H * (p.mono ? 0.3 : 0.5), (W * 0.8 * 100) / Math.max(1, layout(100).total + (p.reveal === 'scale' ? 0 : 0)))
    void probe
    const { ws, total } = layout(size)
    let x = (W - total) / 2
    const base = H / 2 + size * 0.35
    ctx.textBaseline = 'alphabetic'
    const ink = dark ? C.lit : C.ink
    const top = base - size * 0.9, boxH = size * 1.15
    const n = chars.length
    if (p.reveal === 'blur' && q < 1) ctx.filter = `blur(${((1 - out(q)) * size * 0.12).toFixed(2)}px)`
    for (let i = 0; i < n; i++) {
      let dy = 0, alpha = 1
      if (p.reveal === 'slide') dy = (1 - out(q)) * boxH
      if (p.reveal === 'stagger') {
        const qi = clamp((q * dur - i * 0.06) / 0.35)
        dy = (1 - out(qi)) * boxH
      }
      if (p.reveal === 'typeon') alpha = i < Math.floor(q * n + 1e-9) ? 1 : 0
      if (p.reveal === 'blur' || p.reveal === 'scale') alpha = out(q)
      ctx.save()
      if (dy) {
        ctx.beginPath()
        ctx.rect(0, top, W, boxH)
        ctx.clip()
      }
      ctx.globalAlpha = alpha
      ctx.fillStyle = ink
      ctx.fillText(chars[i], x, base + dy)
      ctx.restore()
      x += ws[i] + track * size
    }
    ctx.filter = 'none'
    if (p.reveal === 'typeon') {
      const shown = Math.floor(q * n + 1e-9)
      let cx = (W - total) / 2
      for (let i = 0; i < shown; i++) cx += ws[i] + track * size
      const blink = still || Math.floor(t * 2.4) % 2 === 0
      if (blink) {
        ctx.fillStyle = ink
        ctx.globalAlpha = 0.85
        ctx.fillRect(cx + size * 0.06, top + size * 0.15, size * 0.5, size * 0.85)
        ctx.globalAlpha = 1
      }
    }
  },
}

/* sound: a voice line on top and the cue's wave under it, at its level below the voice */
function soundEnv(shape, x, cues) {
  let v = 0
  for (const c of cues) {
    const d = x - c
    let e = 0
    if (shape === 'whoosh') e = Math.exp(-((d / 0.2) ** 2))
    else if (shape === 'sting') e = d >= -0.02 ? Math.exp(-Math.max(0, d) / 0.12) * (d < 0.3 ? 1 : 0) : 0
    else if (shape === 'riser') e = d <= 0 && d > -0.9 ? (1 + d / 0.9) ** 2.2 : 0
    else if (shape === 'hit') e = d >= 0 ? Math.exp(-d / 0.16) : d > -0.02 ? 1 : 0
    else e = Math.abs(d) < 0.12 ? 0.55 : 0
    v = Math.max(v, e)
  }
  return v
}
KINDS.sound = {
  period: () => 2.4,
  poster: () => 0,
  draw(ctx, W, H, p, t, still) {
    const k = W / 160
    ctx.fillStyle = C.lit
    ctx.fillRect(0, 0, W, H)
    const x0 = W * 0.07, x1 = W * 0.93, n = 36
    const bw = ((x1 - x0) / n) * 0.62
    const head = still ? -1 : clamp((t - 0.2) / 2) * 2
    const r = rng(`snd-${p.shape}`)
    const level = clamp(1 + p.db / 48)
    // voice: a lighter line above, at full level
    const vy = H * 0.27, cy = H * 0.66
    for (let i = 0; i < n; i++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / n
      const s = (i + 0.5) / n * 2
      const vh = H * 0.15 * (0.45 + 0.55 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)))
      ctx.fillStyle = C.mid
      ctx.globalAlpha = 0.55
      ctx.fillRect(x - bw / 2, vy - vh, bw, vh * 2)
      const e = soundEnv(p.shape, s, p.cues) * (0.75 + r() * 0.25)
      const ch = Math.max(0.6 * k, H * 0.2 * e * level)
      ctx.globalAlpha = head >= 0 && s > head ? 0.3 : 1
      ctx.fillStyle = C.ink
      ctx.fillRect(x - bw / 2, cy - ch, bw, ch * 2)
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = C.ink
    for (const c of p.cues) {
      const x = x0 + ((x1 - x0) * c) / 2
      ctx.beginPath()
      ctx.moveTo(x - 3 * k, H * 0.92)
      ctx.lineTo(x + 3 * k, H * 0.92)
      ctx.lineTo(x, H * 0.86)
      ctx.closePath()
      ctx.fill()
    }
    ctx.font = `500 ${Math.round(7.5 * k)}px "JetBrains Mono", monospace`
    ctx.textBaseline = 'top'
    ctx.fillText(`${p.db} dB`, x0, H * 0.06)
    if (head >= 0 && head < 2) {
      const x = x0 + ((x1 - x0) * head) / 2
      ctx.fillStyle = C.red
      ctx.fillRect(x - 0.75 * k, H * 0.08, 1.5 * k, H * 0.76)
    }
  },
}

/* screen: a terminal window on a backdrop, with the moves and overlays used on screen recordings */
const SCR = { back: '#c3b59f', win: '#1f1b17', bar: '#34302a', txt: '#d9cdb4', dim: '#8a8068', acc: '#fcb442' }
const SCR_W = [0.5, 0.36, 0.62, 0.44, 0.3, 0.54]
const SCR_MONO = '"JetBrains Mono", ui-monospace, monospace'
const HOT = 2

function scrWin(ctx, W, H, o = {}) {
  const k = W / 160
  const m = o.margin ?? 0.14
  const x = W * m, y = H * m, w = W * (1 - 2 * m), h = H * (1 - 2 * m)
  const r = (o.radius ?? 3) * k
  const lh = h * 0.05 * (o.big ? 1.7 : 1)
  const ly = (i) => y + h * (0.27 + i * (o.big ? 0.17 : 0.115))
  const hotX = x + w * (0.07 + SCR_W[HOT] * 0.5)
  const geo = { x, y, w, h, k, lh, ly, hotX, hotY: ly(HOT) }
  if (o.dry) return geo
  ctx.save()
  if (o.shadow) {
    ctx.shadowColor = `rgba(20,14,8,${(0.6 * o.shadow).toFixed(2)})`
    ctx.shadowBlur = 12 * k * o.shadow
    ctx.shadowOffsetY = 3 * k * o.shadow
  }
  ctx.fillStyle = SCR.win
  rrect(ctx, x, y, w, h, r)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = SCR.bar
  rrect(ctx, x, y, w, h * 0.13, [r, r, 0, 0])
  ctx.fill()
  ;['#ba2c22', '#fcb442', '#417843'].forEach((c, i) => {
    ctx.fillStyle = c
    circle(ctx, x + (5 + i * 5) * k, y + h * 0.065, 1.4 * k)
    ctx.fill()
  })
  const n = o.big ? 4 : SCR_W.length
  for (let i = 0; i < n; i++) {
    const hot = i === HOT
    if (hot && o.text) {
      ctx.fillStyle = SCR.acc
      ctx.font = `600 ${(lh * 1.1).toFixed(1)}px ${SCR_MONO}`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillText('$ build ok', hotX, ly(i))
      ctx.textAlign = 'start'
      continue
    }
    ctx.fillStyle = hot && o.hot ? SCR.acc : SCR.txt
    ctx.globalAlpha = hot && o.hot ? 1 : i % 2 ? 0.45 : 0.8
    if (!(hot && o.hide)) {
      rrect(ctx, x + w * 0.07, ly(i) - lh / 2, w * SCR_W[i], lh, lh / 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
  return geo
}
function scrCursor(ctx, x, y, k, a = 1, press = 1) {
  ctx.save()
  ctx.globalAlpha = a
  ctx.translate(x, y)
  ctx.scale(k * press, k * press)
  ctx.fillStyle = C.lit
  ctx.strokeStyle = C.ink
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(0, 9)
  ctx.lineTo(2.6, 6.8)
  ctx.lineTo(4.6, 11)
  ctx.lineTo(6.2, 10.2)
  ctx.lineTo(4.3, 6.2)
  ctx.lineTo(7.4, 6.2)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}
const scrDamp = (u) => 1 - (1 + 7 * u) * Math.exp(-7 * u)
const scrExpo = (u) => (u >= 1 ? 1 : 1 - 2 ** (-10 * u))
const SCR_ZOOM = new Set(['punch', 'line', 'spring', 'soft', 'blur', 'locked'])
const SCR_LOOP = new Set(['cursor', 'idle', 'ripple', 'highlight', 'patch', 'keys', 'heading', 'caption', 'ladder', 'speedup', 'cadence', 'webcam', 'box', 'keyword', 'cutaway'])
KINDS.screen = {
  period(p) {
    const mv = p.ms / 1000
    if (SCR_ZOOM.has(p.scene)) return 1.7 + 2 * mv
    if (p.scene === 'idle') return mv + 1.4
    return 1.6 + mv
  },
  poster(p) {
    const mv = p.ms / 1000
    if (SCR_ZOOM.has(p.scene)) return 0.5 + mv + 0.3
    if (p.scene === 'idle') return 0.3
    if (SCR_LOOP.has(p.scene)) return 0.6 + mv
    return 0
  },
  draw(ctx, W, H, p, t, still) {
    const k = W / 160
    const mv = p.ms / 1000
    ctx.fillStyle = SCR.back
    ctx.fillRect(0, 0, W, H)
    const s = p.scene
    const ease = s === 'spring' ? scrDamp : s === 'soft' ? scrExpo : inout
    if (SCR_ZOOM.has(s)) {
      const hold = 0.8
      let u
      if (t < 0.5) u = 0
      else if (t < 0.5 + mv) u = ease((t - 0.5) / mv)
      else if (t < 0.5 + mv + hold) u = 1
      else if (t < 0.5 + 2 * mv + hold) u = 1 - inout((t - 0.5 - mv - hold) / mv)
      else u = 0
      const A = (p.amount ?? 200) / 100
      const z = 1 + (A - 1) * u
      const g = scrWin(ctx, W, H, { dry: true })
      ctx.save()
      const toC = s === 'line'
      ctx.translate(toC ? lerp(g.hotX, W / 2, u) : g.hotX, toC ? lerp(g.hotY, H / 2, u) : g.hotY)
      ctx.scale(z, z)
      ctx.translate(-g.hotX, -g.hotY)
      const moving = (t >= 0.5 && t < 0.5 + mv) || (t >= 0.5 + mv + hold && t < 0.5 + 2 * mv + hold)
      if (s === 'blur' && moving && !still) ctx.filter = `blur(${(Math.sin(Math.PI * u) * 2.2 * k).toFixed(2)}px)`
      scrWin(ctx, W, H, { hot: s !== 'line', text: s === 'line', radius: 3, shadow: 0.5 })
      ctx.filter = 'none'
      if (s !== 'line') scrCursor(ctx, g.hotX + 3 * k, g.hotY + 1 * k, k / z)
      ctx.restore()
      if (s === 'locked') {
        // the safe zone (inner 70 percent) and a cursor that wanders without moving the frame
        const a = (Math.min(t, 3) * 1.7)
        const cx = W / 2 + Math.sin(a) * W * 0.18, cy = H / 2 + Math.cos(a * 0.8) * H * 0.14
        if (u > 0.9) {
          ctx.save()
          ctx.strokeStyle = C.ink
          ctx.globalAlpha = 0.45
          ctx.setLineDash([3 * k, 2 * k])
          ctx.lineWidth = k
          ctx.strokeRect(W * 0.15, H * 0.15, W * 0.7, H * 0.7)
          ctx.restore()
          scrCursor(ctx, cx, cy, k)
        }
      }
      return
    }
    const loopT = still ? this.poster(p) : t
    if (s === 'frame' || s === 'shadow' || s === 'device') {
      const amount = p.amount ?? 8
      if (s === 'device') {
        const x = W * 0.12, y = H * 0.08, w = W * 0.76, h = H * 0.84
        ctx.fillStyle = C.black
        rrect(ctx, x, y, w, h, 5 * k)
        ctx.fill()
        ctx.save()
        ctx.beginPath()
        rrect(ctx, x + 3 * k, y + 3 * k, w - 6 * k, h - 6 * k, 3 * k)
        ctx.clip()
        ctx.fillStyle = SCR.back
        ctx.fillRect(0, 0, W, H)
        scrWin(ctx, W, H, { margin: 0.2, radius: 2 })
        ctx.restore()
        return
      }
      scrWin(ctx, W, H, { margin: s === 'frame' ? 0.17 : 0.14, radius: s === 'frame' ? amount : 3, shadow: s === 'shadow' ? amount / 100 : 0.5 })
      return
    }
    if (s === 'glow') {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.1, W / 2, H / 2, H * 0.62)
      g.addColorStop(0, 'rgba(252,180,66,0.55)')
      g.addColorStop(1, 'rgba(252,180,66,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
      scrWin(ctx, W, H, { margin: 0.2, radius: 3, shadow: 0.3, hot: true })
      return
    }
    if (s === 'setup') {
      scrWin(ctx, W, H, { margin: 0.08, big: true, hot: true })
      // the playback-size check: a small phone with the same window
      const px = W * 0.74, py = H * 0.5, pw = W * 0.2, ph = H * 0.42
      ctx.fillStyle = C.black
      rrect(ctx, px, py, pw, ph, 2.5 * k)
      ctx.fill()
      ctx.save()
      ctx.beginPath()
      rrect(ctx, px + k, py + 1.5 * k, pw - 2 * k, ph - 3 * k, 1.5 * k)
      ctx.clip()
      ctx.fillStyle = SCR.win
      ctx.fillRect(px, py, pw, ph)
      ctx.fillStyle = SCR.acc
      ctx.fillRect(px + 3 * k, py + ph * 0.38, pw * 0.6, ph * 0.1)
      ctx.fillStyle = SCR.txt
      ctx.fillRect(px + 3 * k, py + ph * 0.6, pw * 0.4, ph * 0.1)
      ctx.restore()
      return
    }
    if (s === 'bitrate') {
      ctx.font = `600 ${(6.5 * k).toFixed(1)}px ${SCR_MONO}`
      ctx.textBaseline = 'middle'
      const full = Math.min(1, clamp(loopT / 0.8))
      const rows = [['1080p', 0.24], ['4K', 0.8]]
      rows.forEach(([lab, len], i) => {
        const y = H * (0.34 + i * 0.3)
        ctx.fillStyle = C.ink
        ctx.fillText(lab, W * 0.08, y)
        ctx.fillStyle = i ? SCR.acc : C.mid
        rrect(ctx, W * 0.3, y - 4 * k, W * 0.62 * len * out(full), 8 * k, 2 * k)
        ctx.fill()
      })
      return
    }
    if (s === 'ladder' || s === 'speedup' || s === 'cadence') {
      ctx.font = `600 ${(5.5 * k).toFixed(1)}px ${SCR_MONO}`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      const x0 = W * 0.06, x1 = W * 0.94, y = H * 0.5, bh = H * 0.26
      let segs
      if (s === 'ladder') segs = [['1x', 0.3, SCR.win], ['3.5x', 0.2, SCR.bar], ['50x', 0.1, SCR.dim], ['250x', 0.06, SCR.acc], ['5x', 0.2, SCR.bar]]
      else if (s === 'speedup') segs = [['1x', 0.4, SCR.win], ['2x', 0.2, SCR.acc], ['1x', 0.4, SCR.win]]
      if (segs) {
        const tot = segs.reduce((a, b) => a + b[1], 0)
        let x = x0
        for (const [lab, wd, col] of segs) {
          const sw = ((x1 - x0) * wd) / tot
          ctx.fillStyle = col
          ctx.fillRect(x + 0.5 * k, y - bh / 2, sw - k, bh)
          ctx.fillStyle = col === SCR.acc ? C.ink : C.lit
          if (sw > 9 * k) ctx.fillText(lab, x + sw / 2, y)
          x += sw
        }
      } else {
        const rows = [['screen', [0.42, 0.78]], ['ad', [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]]]
        rows.forEach(([lab, cuts], i) => {
          const yy = H * (0.32 + i * 0.36)
          ctx.fillStyle = SCR.win
          ctx.fillRect(x0, yy - 5 * k, x1 - x0, 10 * k)
          ctx.fillStyle = SCR.acc
          for (const c of cuts) ctx.fillRect(x0 + (x1 - x0) * c - 0.6 * k, yy - 5 * k, 1.2 * k, 10 * k)
          ctx.fillStyle = C.ink
          ctx.textAlign = 'left'
          ctx.fillText(lab, x0, yy - 9 * k)
        })
      }
      ctx.textAlign = 'start'
      const head = clamp(loopT / (0.6 + mv))
      ctx.fillStyle = C.red
      ctx.fillRect(lerp(x0, x1, head) - 0.75 * k, H * 0.2, 1.5 * k, H * 0.6)
      return
    }
    // overlays on a still window: cursor, idle, ripple, highlight, patch, keys, heading, caption
    if (s === 'cutaway') {
      const inCut = loopT > 0.5 && loopT < 0.5 + mv
      if (inCut) {
        ctx.fillStyle = C.ink
        ctx.fillRect(0, 0, W, H)
        ctx.fillStyle = C.lit
        ctx.font = `700 ${(14 * k).toFixed(1)}px "Helvetica Neue", Arial, sans-serif`
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'center'
        ctx.fillText('Why?', W / 2, H * 0.5)
        ctx.textAlign = 'start'
        return
      }
    }
    const g = scrWin(ctx, W, H, { hot: s === 'highlight' || s === 'ripple' || s === 'box', hide: s === 'patch' && loopT > 0.3 + mv * 0.5 })
    const u = clamp((loopT - 0.3) / Math.max(0.05, mv))
    if (s === 'cursor') {
      const sx = g.x + g.w * 0.12, sy = g.y + g.h * 0.85
      const q = inout(clamp(loopT / (0.5 + mv)))
      for (let i = 6; i >= 1; i--) {
        const qq = Math.max(0, q - i * 0.045)
        const bx = lerp(sx, g.hotX, qq), by = lerp(sy, g.hotY, qq) - Math.sin(qq * Math.PI) * g.h * 0.2
        ctx.fillStyle = SCR.acc
        ctx.globalAlpha = 0.5 - i * 0.07
        circle(ctx, bx, by, 1.3 * k)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      scrCursor(ctx, lerp(sx, g.hotX, q), lerp(sy, g.hotY, q) - Math.sin(q * Math.PI) * g.h * 0.2, k)
    } else if (s === 'idle') {
      const a = loopT < mv ? 1 : 1 - clamp((loopT - mv) / 0.3)
      scrCursor(ctx, g.hotX, g.hotY, k, a)
    } else if (s === 'ripple') {
      const d = clamp((loopT - 0.4) / mv)
      scrCursor(ctx, g.hotX, g.hotY, k, 1, loopT > 0.4 && d < 0.2 ? 0.85 : 1)
      if (d > 0 && d < 1) {
        ctx.strokeStyle = SCR.acc
        ctx.globalAlpha = 1 - d
        ctx.lineWidth = 1.6 * k
        circle(ctx, g.hotX, g.hotY, 3 * k + 13 * k * out(d))
        ctx.stroke()
        ctx.globalAlpha = 1
      }
    } else if (s === 'highlight') {
      ctx.save()
      ctx.globalAlpha = 0.6 * out(u)
      ctx.fillStyle = C.black
      ctx.beginPath()
      ctx.rect(0, 0, W, H)
      rrect(ctx, g.x + g.w * 0.04, g.ly(HOT) - g.lh * 1.4, g.w * 0.8, g.lh * 2.8, 2 * k)
      ctx.fill('evenodd')
      ctx.restore()
    } else if (s === 'patch') {
      const pw = g.w * (SCR_W[HOT] + 0.06), ph = g.lh * 2
      const px = g.x + g.w * 0.04, py = g.ly(HOT) - ph / 2
      if (loopT <= 0.3 + mv * 0.5) {
        ctx.fillStyle = SCR.txt
        rrect(ctx, g.x + g.w * 0.07, g.ly(HOT) - g.lh / 2, g.w * SCR_W[HOT], g.lh, g.lh / 2)
        ctx.fill()
      } else if (p.blur) {
        ctx.save()
        ctx.filter = `blur(${(1.1 * k).toFixed(1)}px)`
        ctx.fillStyle = SCR.txt
        rrect(ctx, g.x + g.w * 0.07, g.ly(HOT) - g.lh / 2, g.w * SCR_W[HOT], g.lh, g.lh / 2)
        ctx.fill()
        ctx.restore()
      } else {
        ctx.fillStyle = SCR.win
        ctx.fillRect(px, py, pw, ph)
      }
      ctx.save()
      ctx.strokeStyle = SCR.acc
      ctx.lineWidth = 0.8 * k
      ctx.setLineDash([2 * k, 1.5 * k])
      ctx.strokeRect(px, py, pw, ph)
      ctx.restore()
    } else if (s === 'keys') {
      const a = clamp(u) * (loopT > 0.3 + mv + 0.6 ? 0 : 1)
      ctx.globalAlpha = a
      ctx.font = `600 ${(6 * k).toFixed(1)}px ${SCR_MONO}`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ;['Ctrl', 'K'].forEach((lab, i) => {
        const cx = W * (0.4 + i * 0.2), cy = H * 0.84
        ctx.fillStyle = C.paper
        rrect(ctx, cx - 9 * k, cy - 5 * k, 18 * k, 10 * k, 2 * k)
        ctx.fill()
        ctx.fillStyle = C.ink
        ctx.fillText(lab, cx, cy)
      })
      ctx.globalAlpha = 1
      ctx.textAlign = 'start'
    } else if (s === 'webcam') {
      const a = clamp(u)
      ctx.globalAlpha = a
      const bx = g.x + g.w * 0.86, by = g.y + g.h * 0.8, br = g.h * 0.17 * (0.8 + 0.2 * a)
      ctx.fillStyle = SCR.bar
      circle(ctx, bx, by, br)
      ctx.fill()
      ctx.fillStyle = SCR.dim
      circle(ctx, bx, by - br * 0.18, br * 0.32)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(bx, by + br * 0.75, br * 0.55, Math.PI, 0)
      ctx.fill()
      ctx.strokeStyle = C.paper
      ctx.lineWidth = 1.2 * k
      ctx.beginPath()
      ctx.arc(bx, by, br, 0, Math.PI * 2)
      ctx.stroke()
      ctx.globalAlpha = 1
    } else if (s === 'box') {
      const a = clamp(u)
      ctx.globalAlpha = a
      ctx.strokeStyle = SCR.acc
      ctx.lineWidth = 1.2 * k
      const bw = g.w * 0.62 * (0.9 + 0.1 * a)
      ctx.strokeRect(g.x + g.w * 0.07 - 1.5 * k, g.hotY - g.lh * 0.9, bw, g.lh * 1.8)
      ctx.globalAlpha = 1
    } else if (s === 'keyword') {
      ctx.globalAlpha = clamp(u)
      ctx.fillStyle = C.paper
      ctx.font = `800 ${(20 * k).toFixed(1)}px "Helvetica Neue", Arial, sans-serif`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.shadowColor = 'rgba(0,0,0,0.6)'
      ctx.shadowBlur = 4 * k
      ctx.fillText('FAST', W / 2, H * 0.52)
      ctx.shadowBlur = 0
      ctx.textAlign = 'start'
      ctx.globalAlpha = 1
    } else if (s === 'heading') {
      ctx.globalAlpha = clamp(u)
      ctx.fillStyle = C.paper
      rrect(ctx, W * 0.24, H * 0.36, W * 0.52, H * 0.28, 3 * k)
      ctx.fill()
      ctx.fillStyle = C.ink
      ctx.font = `700 ${(11 * k).toFixed(1)}px "Helvetica Neue", Arial, sans-serif`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillText('Build ok', W / 2, H * 0.5)
      ctx.textAlign = 'start'
      ctx.globalAlpha = 1
    } else if (s === 'caption') {
      ctx.globalAlpha = clamp(u)
      ctx.fillStyle = C.black
      rrect(ctx, W * 0.2, H * 0.74, W * 0.6, H * 0.15, 3 * k)
      ctx.fill()
      ctx.fillStyle = C.lit
      ctx.font = `700 ${(7.5 * k).toFixed(1)}px "Helvetica Neue", Arial, sans-serif`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillText('it just works', W / 2, H * 0.815)
      ctx.textAlign = 'start'
      ctx.globalAlpha = 1
    }
  },
}

export { KINDS }

/** The renderer for a preview: the live one when the component has one that fits, else the abstract kind. */
export function kindOf(preview) {
  return liveKind(preview) ?? KINDS[preview?.kind]
}

/* ---------- the runner ---------- */

/** Frame rate for the small previews (sheet and strip). The loupe draws every frame. */
export const GRID_FPS = 30
const CACHE_MAX = 96

/** Seconds at the end of each loop that dissolve into its first frame, so the restart never snaps. */
export const LOOP_FADE = 0.3
/**
 * Where a looping preview is at t seconds: the time inside the loop, and how much of the first frame to lay over it
 * (0 for most of the loop, easing up to 1 right before the restart, so the frame after the restart matches).
 */
export function loopPhase(period, t) {
  const at = t % period
  const f = Math.min(LOOP_FADE, period / 4)
  const x = (at - (period - f)) / f
  return { at, fade: x > 0 ? x * x * (3 - 2 * x) : 0 }
}

/**
 * Which previews play and which of them to draw on a given frame. Pure, so the play and pause rules are testable
 * without a browser. A preview's clock starts when it is shown, so it plays from the start each time it scrolls in.
 *   show(c, now)  start playing c (no-op if it already plays)
 *   hide(c)       stop playing c; true if it was playing
 *   frame(now)    [[c, seconds since its start], ...] to draw now; drops previews no longer in the page
 */
export function createPlayer({ gridFps = GRID_FPS, fullRate = () => false } = {}) {
  const on = new Map() // preview -> start time (ms)
  const full = new WeakMap()
  const gap = 1000 / gridFps
  let last = -Infinity
  const isFull = (c) => {
    let f = full.get(c)
    if (f === undefined) full.set(c, (f = !!fullRate(c)))
    return f
  }
  return {
    show(c, now) {
      if (!on.has(c)) on.set(c, now)
    },
    hide(c) {
      return on.delete(c)
    },
    has: (c) => on.has(c),
    get size() {
      return on.size
    },
    clear() {
      on.clear()
    },
    frame(now) {
      // a little slack, so a 60 Hz or 120 Hz display hits every second or fourth frame and not one late
      const grid = now - last >= gap - 2
      if (grid) last = now
      const out = []
      for (const [c, t0] of on) {
        if (c.isConnected === false) {
          on.delete(c)
          continue
        }
        if (grid || isFull(c)) out.push([c, Math.max(0, now - t0) / 1000])
      }
      return out
    },
  }
}

export function createPreviews({ componentOf }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const scratch = new Map()
  const cache = new Map()
  const env = {
    dpr: 1,
    scratch(w, h, key = 'main') {
      const id = `${key}`
      let c = scratch.get(id)
      if (!c) scratch.set(id, (c = document.createElement('canvas')))
      if (c.width !== w || c.height !== h) {
        c.width = w
        c.height = h
      }
      return c
    },
    /** A canvas painted once and kept for reuse (graded pictures, grain frames). Holds the last CACHE_MAX. */
    cache(key, w, h, paint) {
      let c = cache.get(key)
      if (c) {
        cache.delete(key)
        cache.set(key, c)
        return c
      }
      c = document.createElement('canvas')
      c.width = w
      c.height = h
      paint(c.getContext('2d'))
      cache.set(key, c)
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
      return c
    },
  }
  const player = createPlayer({ fullRate: (c) => !!c.closest('.lens') })
  const watched = new Set()
  let raf = 0

  function size(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return null
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr)
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw
      canvas.height = ph
    }
    return { W: w, H: h, dpr }
  }
  function draw(canvas, t, still, fade = 0) {
    const comp = componentOf(canvas.dataset.pv)
    const kind = comp && kindOf(comp.preview)
    const s = size(canvas)
    if (!kind || !s) return
    const ctx = canvas.getContext('2d')
    env.dpr = s.dpr
    ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.filter = 'none'
    ctx.clearRect(0, 0, s.W, s.H)
    try {
      kind.draw(ctx, s.W, s.H, comp.preview.params, t, still, env)
      if (fade > 0) {
        // the loop's first frame, laid over the end so the restart picks up from the same picture
        const buf = env.scratch(canvas.width, canvas.height, 'loop-start')
        const b = buf.getContext('2d')
        b.setTransform(s.dpr, 0, 0, s.dpr, 0, 0)
        b.globalAlpha = 1
        b.globalCompositeOperation = 'source-over'
        b.filter = 'none'
        b.clearRect(0, 0, s.W, s.H)
        kind.draw(b, s.W, s.H, comp.preview.params, 0, false, env)
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.globalAlpha = fade
        ctx.globalCompositeOperation = 'source-over'
        ctx.filter = 'none'
        ctx.drawImage(buf, 0, 0)
        ctx.globalAlpha = 1
      }
    } catch (e) {
      ctx.fillStyle = C.lit
      ctx.fillRect(0, 0, s.W, s.H)
      console.warn(`preview for ${comp.id}:`, e)
    }
  }
  function still(canvas) {
    const comp = componentOf(canvas.dataset.pv)
    const kind = comp && kindOf(comp.preview)
    if (!kind) return
    draw(canvas, kind.poster(comp.preview.params), true)
    canvas._pvKey = undefined
  }
  function tick(now) {
    raf = 0
    for (const [canvas, t] of player.frame(now)) {
      const comp = componentOf(canvas.dataset.pv)
      const kind = comp && kindOf(comp.preview)
      if (!kind) continue
      const p = comp.preview.params
      const { at, fade: f } = loopPhase(kind.period(p), t)
      const fade = kind.seamless ? 0 : f
      // a kind with a key says when its picture is unchanged (a hold, grain between ticks); then nothing is drawn
      let key = kind.key?.(p, at)
      if (key !== undefined && fade > 0) key = `${key}|${fade.toFixed(2)}`
      if (key !== undefined && key === canvas._pvKey) continue
      draw(canvas, at, false, fade)
      canvas._pvKey = key
    }
    if (player.size) raf = requestAnimationFrame(tick)
  }
  function wake() {
    if (player.size && !raf) raf = requestAnimationFrame(tick)
  }
  // 200 px of margin starts a preview just before it scrolls in, so it is already moving when it shows
  const io = new IntersectionObserver((entries) => {
    if (reduced.matches) return
    const now = performance.now()
    for (const e of entries) {
      if (e.isIntersecting) player.show(e.target, now)
      else player.hide(e.target)
    }
    wake()
  }, { rootMargin: '200px 0px' })
  function watch(root) {
    for (const c of watched) {
      if (!c.isConnected) {
        io.unobserve(c)
        watched.delete(c)
        player.hide(c)
      }
    }
    root.querySelectorAll('canvas[data-pv]').forEach((c) => {
      if (watched.has(c)) return
      watched.add(c)
      io.observe(c)
    })
  }
  reduced.addEventListener?.('change', () => {
    player.clear()
    watched.forEach((c) => {
      still(c)
      // observing again reports what is in view right now, which starts those previews
      io.unobserve(c)
      io.observe(c)
    })
  })
  return {
    /** Draws the still frame of every preview canvas inside root, and lets the ones in view play. */
    paint(root = document) {
      root.querySelectorAll('canvas[data-pv]').forEach(still)
      watch(root)
    },
    kinds: Object.keys(KINDS),
  }
}

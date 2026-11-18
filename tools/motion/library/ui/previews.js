// The small built previews inside each frame. Every component has preview { kind, params } (see assets/motion-library/previews.json).
// Each kind draws on a canvas from its params alone. A frame shows one still picture at rest and loops only while it is
// hovered or focused. With prefers-reduced-motion it never loops.
//
// Sizes in params ("px at preview size") are for a preview 160 px wide, so they scale with the canvas.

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

KINDS.focus = {
  period: (p) => (p.from === p.to ? 2 : 2 * (0.4 + p.seconds + 0.8)),
  poster: () => 0,
  draw(ctx, W, H, p, t) {
    const k = W / 160
    let f = p.from
    if (p.from !== p.to) {
      const half = 0.4 + p.seconds + 0.8
      const ph = t % (2 * half)
      const q = inout(clamp(((ph % half) - 0.4) / p.seconds))
      f = ph < half ? lerp(p.from, p.to, q) : lerp(p.to, p.from, q)
    }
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
    if (still) q = p.kind === 'iris' || p.kind === 'dip' ? 0.3 : 0.5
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
  draw(ctx, W, H, p, t, still, env) {
    const off = env.scratch(Math.ceil(W * env.dpr), Math.ceil(H * env.dpr))
    const o = off.getContext('2d')
    o.setTransform(env.dpr, 0, 0, env.dpr, 0, 0)
    gradeScene(o, W, H)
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
    if (p.grain > 0) {
      // film grain changes 12 times a second while the frame plays
      const seed = still ? 0 : Math.floor(t * 12)
      const gw = Math.ceil(W / 1.5), gh = Math.ceil(H / 1.5)
      const n = env.scratch(gw, gh, 'grain')
      const nc = n.getContext('2d')
      const img = nc.createImageData(gw, gh)
      const r = rng(`grain-${seed}`)
      for (let i = 0; i < img.data.length; i += 4) {
        const v = r() * 255
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v
        img.data[i + 3] = 255
      }
      nc.putImageData(img, 0, 0)
      ctx.save()
      ctx.globalCompositeOperation = 'overlay'
      ctx.globalAlpha = Math.min(0.9, p.grain * 0.85)
      ctx.drawImage(n, 0, 0, gw, gh, 0, 0, W, H)
      ctx.restore()
    }
  },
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

/* ---------- the runner ---------- */

export function createPreviews({ componentOf }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const scratch = new Map()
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
  }
  const active = new Map() // canvas -> start time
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
  function draw(canvas, t, still) {
    const comp = componentOf(canvas.dataset.pv)
    const kind = comp && KINDS[comp.preview?.kind]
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
    } catch (e) {
      ctx.fillStyle = C.lit
      ctx.fillRect(0, 0, s.W, s.H)
      console.warn(`preview for ${comp.id}:`, e)
    }
  }
  function still(canvas) {
    const comp = componentOf(canvas.dataset.pv)
    const kind = comp && KINDS[comp.preview?.kind]
    if (!kind) return
    draw(canvas, kind.poster(comp.preview.params), true)
  }
  function tick(now) {
    raf = 0
    for (const [canvas, t0] of active) {
      if (!canvas.isConnected) {
        active.delete(canvas)
        continue
      }
      const comp = componentOf(canvas.dataset.pv)
      const kind = comp && KINDS[comp.preview?.kind]
      if (!kind) continue
      const period = kind.period(comp.preview.params)
      draw(canvas, ((now - t0) / 1000) % period, false)
    }
    if (active.size) raf = requestAnimationFrame(tick)
  }
  return {
    /** Draws the still frame of every preview canvas inside root. */
    paint(root = document) {
      root.querySelectorAll('canvas[data-pv]').forEach(still)
    },
    /** Starts the loop for the previews inside el (hover or focus). Does nothing with reduced motion. */
    play(el) {
      if (reduced.matches) return
      const now = performance.now()
      el.querySelectorAll('canvas[data-pv]').forEach((c) => active.has(c) || active.set(c, now))
      if (active.size && !raf) raf = requestAnimationFrame(tick)
    },
    /** Stops the previews inside el and puts their still frame back. */
    stop(el) {
      el.querySelectorAll('canvas[data-pv]').forEach((c) => {
        if (active.delete(c)) still(c)
      })
    },
    kinds: Object.keys(KINDS),
  }
}

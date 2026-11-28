// Dot rig: mood marks (owner 2026-11-26). Ink strokes a scene lays around Dot, the way a cartoonist adds steam, a sweat
// drop or a scribble over a head. Each function takes a design-px anchor { x, y }, a start and end second and a scale,
// and returns timed strokes for a scene's props.strokes ({ d, at, until, color, width, fill, front }).
//
// They animate frame by frame: one stroke a step (12 a second, like Dot) with the shape put straight into the path,
// so the mark can move, grow and boil. Everything is a pure function of time and a fixed seed (no Math.random).
// Widths are 4-6 px at scale 1, ink colour; the line weight does not grow with scale beyond what a drawing would.

const STEP = 12
const TAU = Math.PI * 2
const PAPER = 'var(--paper-sheet)' // the look's white, like the eye whites (parts.mjs)
const r1 = n => Math.round(n * 10) / 10
const pt = (x, y) => `${r1(x)} ${r1(y)}`
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = u => u * u * (3 - 2 * u)
const rad = deg => deg * Math.PI / 180
// a pop with a little overshoot, 0 -> 1 over u in [0, 1]
const pop = u => { const x = clamp(u); return x === 0 ? 0 : 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2) }
// seeded noise in [-1, 1] from two integers (hash, no state)
function noise(a, b = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return ((h >>> 0) / 4294967295) * 2 - 1
}

// a smooth open path through points (quadratic through the midpoints)
function smooth(p) {
  if (p.length < 3) return `M${pt(p[0].x, p[0].y)} L${pt(p[p.length - 1].x, p[p.length - 1].y)}`
  let d = `M${pt(p[0].x, p[0].y)}`
  for (let i = 1; i < p.length - 1; i++) d += ` Q${pt(p[i].x, p[i].y)} ${pt((p[i].x + p[i + 1].x) / 2, (p[i].y + p[i + 1].y) / 2)}`
  const l = p[p.length - 1]
  return d + ` L${pt(l.x, l.y)}`
}
// the same, closed
function smoothClosed(p) {
  const n = p.length, m = i => ({ x: (p[i % n].x + p[(i + 1) % n].x) / 2, y: (p[i % n].y + p[(i + 1) % n].y) / 2 })
  let d = `M${pt(m(n - 1).x, m(n - 1).y)}`
  for (let i = 0; i < n; i++) d += ` Q${pt(p[i].x, p[i].y)} ${pt(m(i).x, m(i).y)}`
  return d + ' Z'
}

// one stroke per step; fn(t, k) returns [{ d, width?, fill?, color? }] for that step
function steps(at, until, fn) {
  const out = []
  for (let k = 0; at + k / STEP < until - 1e-6; k++) {
    const t = at + k / STEP
    for (const s of fn(t, k)) out.push({ color: 'var(--c-ink)', width: 5, ...s, at: t, until: Math.min(until, t + 1 / STEP), front: true })
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// steam: wavy wisps rising from the anchor (the top of the mug), swaying; each is born short at the bottom, stretches
// up, and thins away from its tail until it is gone at the top; the next follows (looping).
// spread: px the wisps stand apart at scale 1; sway: x their side-to-side swing
export function steamStrokes(anchor, at, until, scale = 1, { wisps = 3, period = 2.4, height = 190, spread: apart = 44, sway: swing = 1 } = {}) {
  const s = scale, H = height * s
  return steps(at, until, t => {
    const out = []
    for (let i = 0; i < wisps; i++) {
      const spread = wisps === 1 ? 0 : (i / (wisps - 1) - 0.5) * 2
      const life = (((t - at) / period + i / wisps) % 1 + 1) % 1
      const head = clamp(life * 1.5), tail = clamp(life * 1.5 - 0.6)
      if (head - tail < 0.04) continue
      const phase = i * 2.1, amp = (20 + 6 * (i % 3)) * s * swing
      const pts = []
      const n = 7
      for (let j = 0; j <= n; j++) {
        const v = tail + (head - tail) * j / n
        const sway = Math.sin(v * 5.2 + phase - (t - at) * 2.6) * amp * (0.35 + v)
        pts.push({ x: anchor.x + spread * apart * s + sway + noise(i, Math.floor(t * 6)) * 1.2 * s, y: anchor.y - v * H })
      }
      // thinner as it climbs
      out.push({ d: smooth(pts), width: r1(6 - 1.6 * head) })
    }
    return out
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// sweat: teardrops that pop out beside the head (anchor: the head's centre) and slide down; one on each side, taking
// turns, the second a beat behind the first (`drops: 1` for one).
export function sweatStrokes(anchor, at, until, scale = 1, { drops = 2, period = 1.3, headR = 205 } = {}) {
  const s = scale
  return steps(at, until, t => {
    const out = []
    for (let i = 0; i < drops; i++) {
      const side = i % 2 === 0 ? 1 : -1
      const local = (t - at) - i * period * 0.55
      if (local < 0) continue
      const life = (local % period) / period
      const pop0 = pop(life / 0.14)
      const slide = ease(clamp((life - 0.12) / 0.8))
      const r = 15 * s * (0.2 + 0.8 * clamp(pop0, 0, 1.15)) * (1 - 0.25 * slide)
      const x = anchor.x + side * (headR + 24) * s + side * 12 * s * slide, y = anchor.y - 120 * s + slide * 150 * s
      if (r < 1.5) continue
      out.push({
        d: `M${pt(x, y - 1.8 * r)} C${pt(x + 0.3 * r, y - 1.1 * r)} ${pt(x + r, y - 0.55 * r)} ${pt(x + r, y + 0.25 * r)} A${r1(r)} ${r1(r)} 0 0 1 ${pt(x - r, y + 0.25 * r)} C${pt(x - r, y - 0.55 * r)} ${pt(x - 0.3 * r, y - 1.1 * r)} ${pt(x, y - 1.8 * r)} Z`,
        fill: PAPER, width: 4.5,
      })
      // the glint inside, a short ink stroke
      if (r > 6) out.push({ d: `M${pt(x - 0.45 * r, y - 0.05 * r)} Q${pt(x - 0.5 * r, y + 0.4 * r)} ${pt(x - 0.15 * r, y + 0.6 * r)}`, width: 3 })
    }
    return out
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// scribble: a tangled cloud of loops (anchor: its centre, put it over the head), a different tangle a few times a
// second so it seethes. `size` is its half width at scale 1.
export function scribbleStrokes(anchor, at, until, scale = 1, { size = 125, loops = 2.5 } = {}) {
  const s = scale
  return steps(at, until, (t, k) => {
    const f = Math.floor(k / 2) // a new tangle every other step: 6 a second
    const pts = []
    const n = 22
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * loops * TAU + noise(f, 90) * 2
      // the radius wanders in and out, the centre drifts: a tangle, not a coil
      const rr = 0.45 + 0.55 * Math.abs(Math.sin(j * 1.9 + f * 0.7)) + noise(f, j) * 0.18
      pts.push({
        x: anchor.x + Math.cos(a) * size * s * rr * (1 + 0.15 * noise(f, 40 + j)) + noise(f, 200 + j) * 12 * s,
        y: anchor.y + Math.sin(a) * size * 0.62 * s * rr + noise(f, 300 + j) * 10 * s,
      })
    }
    return [{ d: smooth(pts), width: 4.5 }]
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// sparkles: little content marks (a four-point sparkle, a tick, a small bird) popping in turn around the anchor (the
// head's centre), each held a moment and shrunk away; the next pops in a beat later.
export function sparkleStrokes(anchor, at, until, scale = 1, { life = 1.1, gap = 0.4 } = {}) {
  const s = scale
  const spots = [
    { kind: 'star', x: -255, y: -150, r: 30 }, { kind: 'tick', x: 262, y: -130, r: 26 },
    { kind: 'bird', x: 270, y: 20, r: 26 }, { kind: 'star', x: -285, y: 0, r: 20 }, { kind: 'bird', x: -180, y: -250, r: 22 },
  ]
  return steps(at, until, t => {
    const out = []
    const n = Math.floor((t - at) / gap)
    // the last few marks started are still on show
    for (let m = Math.max(0, n - Math.ceil(life / gap)); m <= n; m++) {
      const local = (t - at) - m * gap
      if (local < 0 || local >= life) continue
      const sp = spots[m % spots.length], u = local / life
      const k = u < 0.2 ? pop(u / 0.2) : u > 0.75 ? 1 - ease((u - 0.75) / 0.25) : 1
      const r = sp.r * s * clamp(k, 0, 1.2), wob = noise(m, Math.floor(t * 6)) * 0.8 * s
      const x = anchor.x + sp.x * s + wob, y = anchor.y + sp.y * s - 14 * s * ease(u) + wob
      if (r < 1.5) continue
      if (sp.kind === 'star') out.push({ d: `M${pt(x, y - r)} Q${pt(x, y)} ${pt(x + r, y)} Q${pt(x, y)} ${pt(x, y + r)} Q${pt(x, y)} ${pt(x - r, y)} Q${pt(x, y)} ${pt(x, y - r)} Z`, fill: 'var(--c-ink)', width: 3 })
      else if (sp.kind === 'tick') out.push({ d: `M${pt(x - r, y + 0.05 * r)} Q${pt(x - 0.55 * r, y + 0.4 * r)} ${pt(x - 0.3 * r, y + 0.85 * r)} Q${pt(x + 0.2 * r, y - 0.2 * r)} ${pt(x + r, y - 0.95 * r)}`, width: 5 })
      else out.push({ d: `M${pt(x - r, y + 0.15 * r)} Q${pt(x - 0.5 * r, y - 0.85 * r)} ${pt(x, y + 0.1 * r)} Q${pt(x + 0.5 * r, y - 0.85 * r)} ${pt(x + r, y + 0.15 * r)}`, width: 4.5 })
    }
    return out
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// motion arcs: 2-3 short curved lines trailing a moving thing (anchor: its back edge). `dir` is the way the thing
// moves, in degrees (0 right, 90 down, 180 left, 270 up); the arcs sit behind it and bow with `bend` (1 or -1).
export function motionArcs(anchor, at, until, scale = 1, { dir = 0, lines = 3, bend = 1, length = 62 } = {}) {
  const s = scale, ux = Math.cos(rad(dir)), uy = Math.sin(rad(dir)), nx = -uy, ny = ux
  return steps(at, until, (t, k) => {
    const out = []
    const beat = Math.floor(k / 2) // they flutter 6 a second
    for (let i = 0; i < lines; i++) {
      const side = (i - (lines - 1) / 2) * 30 * s
      const len = (length * (i === 1 ? 1.15 : 0.85) + noise(beat, i) * 7) * s
      const back = (10 + 12 * Math.abs(noise(beat, 10 + i))) * s
      // from the near end (just behind the thing) to the far end (further behind); the bow is sideways
      const sx = anchor.x + nx * side - ux * back, sy = anchor.y + ny * side - uy * back
      const ex = sx - ux * len, ey = sy - uy * len
      const bow = bend * (14 + 4 * i) * s
      out.push({ d: `M${pt(sx, sy)} Q${pt((sx + ex) / 2 + nx * bow, (sy + ey) / 2 + ny * bow)} ${pt(ex, ey)}`, width: i === 1 ? 5 : 4 })
    }
    return out
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// sweep blur: a few long parallel speed lines trailing behind a sweeping hand (anchor: the hand's back edge). `dir` is
// the way it moves (degrees, as for motionArcs). The lines stretch and shrink step to step so they streak.
export function sweepBlur(anchor, at, until, scale = 1, { dir = 0, lines = 4, length = 220 } = {}) {
  const s = scale, ux = Math.cos(rad(dir)), uy = Math.sin(rad(dir)), nx = -uy, ny = ux
  return steps(at, until, (t, k) => {
    const out = []
    for (let i = 0; i < lines; i++) {
      const side = (i - (lines - 1) / 2) * 24 * s
      const phase = noise(k, i + 5)
      const len = length * s * (0.55 + 0.3 * (i % 2) + 0.2 * phase)
      const gap = (14 + 22 * Math.abs(noise(k, i + 40))) * s
      const sx = anchor.x + nx * side - ux * gap, sy = anchor.y + ny * side - uy * gap
      out.push({ d: `M${pt(sx, sy)} L${pt(sx - ux * len, sy - uy * len)}`, width: i % 2 ? 4 : 5 })
    }
    return out
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// alarm burst: short zigzag lines fanning out round a ringing clock (anchor: its centre, `r` its radius at scale 1)
// and three ink "!" up at its upper right; the whole thing shakes, the zigzags flicking in and out. No fonts.
export function alarmBurst(anchor, at, until, scale = 1, { r = 95 } = {}) {
  const s = scale
  return steps(at, until, (t, k) => {
    const out = []
    const shake = { x: (k % 2 ? 1 : -1) * (3 + 2 * Math.abs(noise(k, 1))) * s, y: noise(k, 2) * 3 * s }
    const cx = anchor.x + shake.x, cy = anchor.y + shake.y
    const flick = k % 2 ? 1 : 0.72 // the rays flick long and short
    for (let i = 0; i < 9; i++) {
      const deg = -90 + (i - 4) * 36 // a fan over the top and down the sides, nothing under the clock's base
      const a = rad(deg), ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux
      if (Math.abs(i - 4) > 3) continue
      const r0 = (r + 24) * s, len = 58 * s * flick, w = 12 * s
      const pts = [0, 1, 2, 3].map(j => ({ x: cx + ux * (r0 + len * j / 3) + nx * w * (j % 2 ? 1 : -1) * (j ? 1 : 0), y: cy + uy * (r0 + len * j / 3) + ny * w * (j % 2 ? 1 : -1) * (j ? 1 : 0) }))
      out.push({ d: `M${pts.map(p => pt(p.x, p.y)).join(' L')}`, width: 5 })
    }
    // "!!!": three exclamation marks, each a tapering bar and a dot, standing up at the upper right
    for (let i = 0; i < 3; i++) {
      const jig = noise(k, 60 + i) * 2.2 * s
      const x = cx + (r + 100 + i * 30) * s + jig, y = cy - (r + 110) * s - i * 6 * s + jig
      const h = (44 - i * 4) * s, w = (5 + (2 - i) * 0.7) * s
      out.push({ d: `M${pt(x - w, y)} L${pt(x + w, y)} L${pt(x + w * 0.45, y + h)} L${pt(x - w * 0.45, y + h)} Z`, fill: 'var(--c-ink)', width: 3 })
      const dr = 5.5 * s
      out.push({ d: `M${pt(x - dr, y + h + 13 * s)} a${r1(dr)} ${r1(dr)} 0 1 0 ${r1(dr * 2)} 0 a${r1(dr)} ${r1(dr)} 0 1 0 ${r1(-dr * 2)} 0 Z`, fill: 'var(--c-ink)', width: 3 })
    }
    return out
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// birds (the references' content mark, owner note 2026-11-26): two little gulls over the head, each two humps meeting
// in a dip, flapping (the humps rise and fall) and drifting a little; anchor: the point between them
export function birdStrokes(anchor, at, until, scale = 1, { apart = 120, size = 34, flap = 1.6 } = {}) {
  const s = scale
  return steps(at, until, t => [0, 1].map(i => {
    const u = t - at, ph = i * 1.9
    const w = size * s * (i ? 0.8 : 1), h = w * (0.35 + 0.18 * Math.sin(u * flap * TAU + ph))
    const cx = anchor.x + (i ? apart / 2 : -apart / 2) * s + Math.sin(u * 0.7 + ph) * 6 * s
    const cy = anchor.y + (i ? 26 : 0) * s + Math.sin(u * 1.1 + ph) * 5 * s
    return { d: `M${pt(cx - w, cy)} Q${pt(cx - w / 2, cy - h * 2)} ${pt(cx, cy)} Q${pt(cx + w / 2, cy - h * 2)} ${pt(cx + w, cy)}`, width: r1(4 * Math.max(0.8, s * 0.8)) }
  }))
}

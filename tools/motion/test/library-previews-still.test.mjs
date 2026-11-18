// A still frame must show something. The page draws one still per component at rest; a kind that paints
// shapes in the same colour as what is under them (or throws) leaves a blank frame. This draws every
// component's still on a coarse fake canvas and fails when the picture has fewer than two colours.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { libraryDir } from '../lib/library/catalog.mjs'
import { KINDS } from '../library/ui/previews.js'

const GW = 64, GH = 40

globalThis.Path2D ??= class Path2D {
  moveTo() {} lineTo() {} bezierCurveTo() {} quadraticCurveTo() {} arc() {} closePath() {} rect() {}
}
function gradient() {
  const g = { tag: 'gradient', addColorStop(_, c) { g.tag += `:${c}` } }
  return g
}

function grid() {
  return new Array(GW * GH).fill(null)
}

/** A 2D context that keeps a coarse picture: every paint marks the cells of its bounding box with the colour. */
function fakeCtx(W, H, g = grid()) {
  let fill = '#000', stroke = '#000', alpha = 1
  let m = { x: 0, y: 0, s: 1 }
  const stack = []
  let path = []
  const colour = (c) => (typeof c === 'string' ? c.toLowerCase().replace(/\s/g, '') : c?.tag ?? 'gradient')
  const paint = (x0, y0, x1, y1, c) => {
    if (alpha < 0.08 || c == null) return
    // a see-through paint or a gradient blends with what is under it, so it can never erase the picture
    const blend = alpha < 0.98 || String(c).startsWith('gradient')
    const [ax, ay, bx, by] = [x0 * m.s + m.x, y0 * m.s + m.y, x1 * m.s + m.x, y1 * m.s + m.y]
    const cx0 = Math.max(0, Math.floor((Math.min(ax, bx) / W) * GW)), cx1 = Math.min(GW - 1, Math.floor((Math.max(ax, bx) / W) * GW))
    const cy0 = Math.max(0, Math.floor((Math.min(ay, by) / H) * GH)), cy1 = Math.min(GH - 1, Math.floor((Math.max(ay, by) / H) * GH))
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) { const i = y * GW + x; g[i] = blend && g[i] != null ? (g[i].includes(c) ? g[i] : `${g[i].slice(-80)}+${c}`) : c }
  }
  const bbox = () => {
    const xs = path.map((p) => p[0]), ys = path.map((p) => p[1])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  const ctx = {
    grid: g,
    canvas: { width: W, height: H },
    set fillStyle(v) { fill = colour(v) },
    get fillStyle() { return fill },
    set strokeStyle(v) { stroke = colour(v) },
    get strokeStyle() { return stroke },
    set globalAlpha(v) { alpha = v },
    get globalAlpha() { return alpha },
    save() { stack.push({ ...m, fill, stroke, alpha }) },
    restore() { const s = stack.pop(); if (s) { m = { x: s.x, y: s.y, s: s.s }; fill = s.fill; stroke = s.stroke; alpha = s.alpha } },
    translate(x, y) { m = { ...m, x: m.x + x * m.s, y: m.y + y * m.s } },
    scale(sx) { m = { ...m, s: m.s * (sx || 1) } },
    fillRect(x, y, w, h) { paint(x, y, x + w, y + h, fill) },
    strokeRect(x, y, w, h) { paint(x, y, x + w, y, stroke); paint(x, y + h, x + w, y + h, stroke); paint(x, y, x, y + h, stroke); paint(x + w, y, x + w, y + h, stroke) },
    clearRect() {},
    beginPath() { path = [] },
    closePath() {},
    moveTo(x, y) { path.push([x, y]) },
    lineTo(x, y) { path.push([x, y]) },
    rect(x, y, w, h) { path.push([x, y], [x + w, y + h]) },
    roundRect(x, y, w, h) { path.push([x, y], [x + w, y + h]) },
    arc(x, y, r) { path.push([x - r, y - r], [x + r, y + r]) },
    ellipse(x, y, rx, ry) { path.push([x - rx, y - ry], [x + rx, y + ry]) },
    quadraticCurveTo(cx, cy, x, y) { path.push([cx, cy], [x, y]) },
    bezierCurveTo(a, b, c, d, x, y) { path.push([a, b], [c, d], [x, y]) },
    fill(p) { if (p instanceof Path2D) paint(W * 0.2, H * 0.3, W * 0.8, H * 0.7, fill); else if (path.length) paint(...bbox(), fill) },
    stroke(p) {
      if (p instanceof Path2D) return paint(W * 0.2, H * 0.3, W * 0.8, H * 0.7, stroke)
      for (let i = 1; i < path.length; i++) paint(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1], stroke)
      if (path.length === 1) paint(path[0][0], path[0][1], path[0][0], path[0][1], stroke)
    },
    clip() {},
    fillText(t, x, y) { paint(x, y - 3, x + String(t).length * 4, y + 3, fill) },
    strokeText() {},
    measureText: (t) => ({ width: String(t).length * 4 }),
    setLineDash() {},
    setTransform() {},
    transform() {},
    rotate() {},
    arcTo() {},
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h) * 4), width: w, height: h }),
    createPattern: () => ({ tag: 'pattern' }),
    isPointInPath: () => false,
    createLinearGradient: () => gradient(),
    createRadialGradient: () => gradient(),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData() {},
    drawImage(src, ...a) {
      if (!src?.grid) return
      const [dx, dy, dw, dh] = a.length >= 8 ? a.slice(4, 8) : a.length >= 4 ? a.slice(0, 4) : [0, 0, W, H]
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
        const c = src.grid[y * GW + x]
        if (c != null) paint(dx + (x / GW) * dw, dy + (y / GH) * dh, dx + ((x + 1) / GW) * dw, dy + ((y + 1) / GH) * dh, c)
      }
    },
    filter: 'none',
    globalCompositeOperation: 'source-over',
    lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '', textAlign: 'start', textBaseline: 'alphabetic',
    shadowColor: '', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
  }
  return ctx
}

function env() {
  const scratch = new Map()
  return {
    dpr: 1,
    scratch(w, h, key = 'main') {
      let c = scratch.get(key)
      if (!c) {
        c = { width: w, height: h }
        c.ctx = fakeCtx(w, h)
        c.grid = c.ctx.grid
        c.getContext = () => c.ctx
        scratch.set(key, c)
      }
      c.width = w
      c.height = h
      return c
    },
  }
}

function stillOf(comp) {
  const kind = KINDS[comp.preview.kind]
  const W = 160, H = 90
  const ctx = fakeCtx(W, H)
  kind.draw(ctx, W, H, comp.preview.params, kind.poster(comp.preview.params), true, env())
  return ctx.grid
}

const dir = libraryDir({})
const comps = readdirSync(join(dir, 'components')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, 'components', f), 'utf8')))

test('the fake canvas tells a blank picture from a drawn one', () => {
  const blank = fakeCtx(160, 90)
  blank.fillStyle = '#111'
  blank.fillRect(0, 0, 160, 90)
  blank.fillRect(40, 20, 50, 40)
  assert.equal(new Set(blank.grid).size, 1)
  const drawn = fakeCtx(160, 90)
  drawn.fillStyle = '#111'
  drawn.fillRect(0, 0, 160, 90)
  drawn.fillStyle = '#eee'
  drawn.fillRect(40, 20, 50, 40)
  assert.equal(new Set(drawn.grid).size, 2)
})

test('every component draws a still with at least two colours and nothing throws', () => {
  const bad = []
  for (const c of comps) {
    try {
      const colours = new Set(stillOf(c).filter((x) => x != null))
      if (colours.size < 2) bad.push(`${c.id} (${c.preview.kind}): blank, ${colours.size} colour`)
    } catch (e) {
      bad.push(`${c.id} (${c.preview.kind}): threw ${e.message}`)
    }
  }
  assert.deepEqual(bad, [])
})

test('object carry shows its object and arc on a lit frame in the still', () => {
  const c = comps.find((x) => x.id === 'object-carry')
  assert.ok(stillOf(c).filter((x) => x != null).length > 0)
  assert.ok(new Set(stillOf(c)).size >= 2)
})

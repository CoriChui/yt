// The designer's measuring script: reads every frame of a rendered shot and says in a few lines what a still sheet would miss.
// Per frame: mean brightness, ink share (pixels that differ from the frame's own backdrop), and how much the picture
// changed from the frame before. From those: blinks (a few frames that depart from a steady picture before and after),
// blank and muddy frames, a blank end. From sample frames: text height, ink close to the edge, empty areas, how much of the
// frame the hero fills. Pure luma, no OCR, no colour: it finds things to look at, it does not judge them.
import { spawn } from 'node:child_process'

import { FF_THREADS, heavyCmd } from '../../core/lib/ffthreads.mjs'

export const INK_DELTA = 28 // luma levels away from the backdrop that count as ink
export const BLANK_INK = 0.002 // under 0.2% ink is a blank frame
export const EDGE_PX = 30 // ink this close to the frame edge is reported (in the source's pixels)
export const SMALL_TEXT = 0.025 // glyph height under 2.5% of the short side is small for a phone
export const EMPTY_FLAG = 0.3 // an empty rectangle over 30% of the frame
const GRID_COLS = 32
const CELL_INK = 0.003 // a cell with less ink than this is empty
const MAX_BLINK = 4 // frames

const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
const f1 = (n) => n.toFixed(1)
const sec = (t) => t.toFixed(2)

/** The cell grid for a W x H frame: lookups from pixel column and row to cell. */
export function makeGrid(W, H) {
  const cols = GRID_COLS
  const rows = Math.max(1, Math.round((GRID_COLS * H) / W))
  const colOf = new Uint16Array(W)
  const rowOf = new Uint16Array(H)
  for (let x = 0; x < W; x++) colOf[x] = Math.min(cols - 1, Math.floor((x * cols) / W))
  for (let y = 0; y < H; y++) rowOf[y] = Math.min(rows - 1, Math.floor((y * rows) / H))
  const cellPx = new Uint32Array(cols * rows)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) cellPx[rowOf[y] * cols + colOf[x]]++
  return { cols, rows, colOf, rowOf, cellPx }
}

/** The backdrop level of a frame: the most common luma (in bins of 4). */
export function backdropOf(hist) {
  let best = -1
  let at = 0
  for (let b = 0; b < 64; b++) {
    const c = hist[4 * b] + hist[4 * b + 1] + hist[4 * b + 2] + hist[4 * b + 3]
    if (c > best) { best = c; at = b }
  }
  return 4 * at + 2
}

/**
 * Numbers for one gray frame (Uint8Array W*H): mean, backdrop, ink share, contrast (p95 - p5), change against `prev`
 * (mean absolute difference in levels), ink per grid cell, and ink share inside the edge strips (`margin` pixels wide).
 */
export function frameStats(gray, W, H, prev, grid, margin) {
  const hist = new Uint32Array(256)
  let sum = 0
  for (let i = 0; i < gray.length; i++) { hist[gray[i]]++; sum += gray[i] }
  const n = gray.length
  const mean = sum / n
  const bg = backdropOf(hist)
  const cells = new Uint32Array(grid.cols * grid.rows)
  const edge = { top: 0, bottom: 0, left: 0, right: 0 }
  let ink = 0
  let diff = 0
  for (let y = 0; y < H; y++) {
    const row = y * W
    const cy = grid.rowOf[y] * grid.cols
    for (let x = 0; x < W; x++) {
      const v = gray[row + x]
      if (prev) diff += Math.abs(v - prev[row + x])
      if (Math.abs(v - bg) > INK_DELTA) {
        ink++
        cells[cy + grid.colOf[x]]++
        if (y < margin) edge.top++
        if (y >= H - margin) edge.bottom++
        if (x < margin) edge.left++
        if (x >= W - margin) edge.right++
      }
    }
  }
  const pct = (target) => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target * n) return v } return 255 }
  const strip = { top: margin * W, bottom: margin * W, left: margin * H, right: margin * H }
  return {
    mean, bg, ink: ink / n, contrast: pct(0.95) - pct(0.05), change: prev ? diff / n : 0, cells,
    edge: Object.fromEntries(Object.keys(edge).map((k) => [k, edge[k] / Math.max(1, strip[k])])),
  }
}

/** Runs of consecutive frame indexes where `pred(i)` holds: [[from, to], ...] (inclusive). */
function runs(n, pred) {
  const out = []
  let s = null
  for (let i = 0; i < n; i++) {
    if (pred(i)) { if (s === null) s = i } else if (s !== null) { out.push([s, i - 1]); s = null }
  }
  if (s !== null) out.push([s, n - 1])
  return out
}

/**
 * Blinks: up to 4 frames whose brightness or ink departs from a steady picture that is the same before and after.
 * Returns [{ from, to, kind, level, around }] (frame indexes; kind 'brightness' or 'ink').
 */
export function findBlinks(frames) {
  const n = frames.length
  const out = []
  let i = 1
  while (i < n - 1) {
    let hit = null
    for (let k = 1; k <= MAX_BLINK && i + k < n && !hit; k++) {
      const a = frames[i - 1]
      const b = frames[i + k]
      const win = frames.slice(i, i + k)
      const avg = (key) => win.reduce((s, f) => s + f[key], 0) / k
      for (const [kind, key, floor, rel] of [['brightness', 'mean', 12, 0], ['ink', 'ink', 0.02, 0.4]]) {
        const around = (a[key] + b[key]) / 2
        const settled = Math.abs(a[key] - b[key]) <= Math.max(floor / 2, around * 0.1)
        // every frame of the window must depart from the steady picture, not only their average
        const dev = Math.min(...win.map((f) => Math.abs(f[key] - around)))
        if (settled && dev > Math.max(floor, around * rel)) { hit = { from: i, to: i + k - 1, kind, level: avg(key), around }; break }
      }
    }
    if (hit) { out.push(hit); i = hit.to + 2 } else i++
  }
  return out
}

/** Everything the per-frame numbers show, as { blinks, blank, muddy, blankEnd, blankStart, hold, jumps }. */
export function findEvents(frames, fps) {
  const n = frames.length
  const inkMed = median(frames.map((f) => f.ink))
  const contrastMed = median(frames.map((f) => f.contrast))
  const blinks = findBlinks(frames)
  const inBlink = (i) => blinks.some((b) => i >= b.from && i <= b.to)
  const isBlank = (i) => frames[i].ink < BLANK_INK
  const blankAll = inkMed >= 0.01 ? runs(n, isBlank) : []
  const blank = blankAll.filter(([a, b]) => a > 0 && b < n - 1 && !blinks.some((x) => a >= x.from && b <= x.to))
  const blankEnd = blankAll.find(([, b]) => b === n - 1) ?? null
  const blankStart = blankAll.find(([a]) => a === 0) ?? null
  const muddy = contrastMed >= 40 ? runs(n, (i) => !isBlank(i) && !inBlink(i) && frames[i].contrast < contrastMed * 0.45) : []
  const still = runs(n, (i) => i > 0 && frames[i].change < 0.05)
  const hold = still.reduce((best, [a, b]) => (b - a + 1 > (best ? best[1] - best[0] + 1 : 0) ? [a, b] : best), null)
  const jumps = frames.map((f, i) => [i, f.change]).filter(([, c]) => c > 20).sort((a, b) => b[1] - a[1]).slice(0, 8).sort((a, b) => a[0] - b[0])
  return { blinks, blank, muddy, blankEnd, blankStart, hold, jumps, inkMed, contrastMed, fps }
}

/** The largest all-empty rectangle of grid cells for one frame's cell ink: { frac, c0, r0, c1, r1 }. */
export function largestEmpty(cells, grid) {
  const { cols, rows, cellPx } = grid
  const empty = (i) => cells[i] / cellPx[i] < CELL_INK
  const heights = new Array(cols).fill(0)
  let best = { frac: 0, c0: 0, r0: 0, c1: -1, r1: -1 }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) heights[c] = empty(r * cols + c) ? heights[c] + 1 : 0
    for (let c = 0; c < cols; c++) {
      let h = heights[c]
      for (let c2 = c; c2 < cols && h > 0; c2++) {
        h = Math.min(h, heights[c2])
        const area = h * (c2 - c + 1)
        if (area > best.frac) best = { frac: area, c0: c, r0: r - h + 1, c1: c2, r1: r }
      }
    }
  }
  return { ...best, frac: best.frac / (cols * rows) }
}

/** Where a rectangle sits, in words. */
export function whereIs(rect, grid) {
  const { cols, rows } = grid
  const cx = (rect.c0 + rect.c1 + 1) / 2 / cols
  const cy = (rect.r0 + rect.r1 + 1) / 2 / rows
  const wide = (rect.c1 - rect.c0 + 1) / cols
  const tall = (rect.r1 - rect.r0 + 1) / rows
  if (wide > 0.85 && cy < 0.35) return 'a band at the top'
  if (wide > 0.85 && cy > 0.65) return 'a band at the bottom'
  if (tall > 0.85 && cx < 0.35) return 'a band at the left'
  if (tall > 0.85 && cx > 0.65) return 'a band at the right'
  return `${cy < 0.4 ? 'upper' : cy > 0.6 ? 'lower' : 'middle'} ${cx < 0.4 ? 'left' : cx > 0.6 ? 'right' : 'centre'}`
}

/** The biggest cluster of ink cells (gaps of one cell joined): how much of the frame its box fills. */
export function heroFill(cells, grid) {
  const { cols, rows, cellPx } = grid
  const on = new Uint8Array(cols * rows)
  for (let i = 0; i < on.length; i++) on[i] = cells[i] / cellPx[i] >= 0.05 ? 1 : 0
  const seen = new Uint8Array(cols * rows)
  let best = null
  let total = null
  for (let i = 0; i < on.length; i++) {
    if (on[i]) {
      const r = Math.floor(i / cols); const c = i % cols
      total = total ? { c0: Math.min(total.c0, c), c1: Math.max(total.c1, c), r0: Math.min(total.r0, r), r1: Math.max(total.r1, r) } : { c0: c, c1: c, r0: r, r1: r }
    }
  }
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue
    const stack = [i]
    seen[i] = 1
    const box = { c0: cols, c1: -1, r0: rows, r1: -1, ink: 0 }
    while (stack.length) {
      const j = stack.pop()
      const r = Math.floor(j / cols); const c = j % cols
      box.c0 = Math.min(box.c0, c); box.c1 = Math.max(box.c1, c); box.r0 = Math.min(box.r0, r); box.r1 = Math.max(box.r1, r); box.ink += cells[j]
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const rr = r + dr; const cc = c + dc
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue
          const k = rr * cols + cc
          if (on[k] && !seen[k]) { seen[k] = 1; stack.push(k) }
        }
      }
    }
    if (!best || box.ink > best.ink) best = box
  }
  const area = (b) => (b ? ((b.c1 - b.c0 + 1) * (b.r1 - b.r0 + 1)) / (cols * rows) : 0)
  return { hero: best ? { frac: area(best), w: (best.c1 - best.c0 + 1) / cols, h: (best.r1 - best.r0 + 1) / rows } : null, content: total ? { frac: area(total) } : null }
}

/**
 * Text lines in one gray frame: connected ink shapes that are letter-sized and letter-shaped, grouped by baseline.
 * Returns [{ y, glyph, count }] with `glyph` the median glyph height in px (cap height for capitals), tallest first.
 */
export function textLines(gray, W, H, bg) {
  const mask = new Uint8Array(W * H)
  for (let i = 0; i < mask.length; i++) mask[i] = Math.abs(gray[i] - bg) > INK_DELTA ? 1 : 0
  const parent = new Int32Array(W * H).fill(-1)
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a] } return a }
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent[rb] = ra }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!mask[i]) continue
      parent[i] = i
      if (x > 0 && mask[i - 1]) union(i, i - 1)
      if (y > 0 && mask[i - W]) union(i, i - W)
    }
  }
  const boxes = new Map()
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!mask[i]) continue
      const r = find(i)
      const b = boxes.get(r)
      if (b) { if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; b.px++ } else boxes.set(r, { x0: x, x1: x, y0: y, y1: y, px: 1 })
    }
  }
  const glyphs = []
  for (const b of boxes.values()) {
    const w = b.x1 - b.x0 + 1; const h = b.y1 - b.y0 + 1
    const fill = b.px / (w * h)
    if (h >= H * 0.008 && h <= H * 0.2 && w / h >= 0.15 && w / h <= 2.2 && fill >= 0.15 && fill <= 0.85) glyphs.push({ h, base: b.y1, x: b.x0 })
  }
  glyphs.sort((a, b) => a.base - b.base)
  const lines = []
  for (const g of glyphs) {
    const line = lines.find((l) => Math.abs(l.base - g.base) <= Math.max(2, g.h * 0.25) && Math.abs(l.h - g.h) <= g.h * 0.3)
    if (line) { line.hs.push(g.h); line.n++; line.base = (line.base * (line.n - 1) + g.base) / line.n; line.h = median(line.hs) } else lines.push({ base: g.base, h: g.h, hs: [g.h], n: 1 })
  }
  return lines.filter((l) => l.n >= 3).map((l) => ({ y: Math.round(l.base), glyph: Math.round(l.h), count: l.n })).sort((a, b) => b.glyph - a.glyph)
}

/** Reads raw gray frames from ffmpeg and hands each to `onFrame(Uint8Array, index)`. Resolves when it ends. */
function readFrames(file, W, H, onFrame, { spawnFn = spawn } = {}) {
  const [cmd, args] = heavyCmd('ffmpeg', ['-v', 'error', '-threads', String(FF_THREADS), '-i', file, '-an', '-fps_mode', 'passthrough', '-vf', `scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'])
  return new Promise((resolve, reject) => {
    const p = spawnFn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const size = W * H
    let buf = Buffer.alloc(0)
    let idx = 0
    let err = ''
    p.stderr.on('data', (d) => { err += d })
    p.stdout.on('data', (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d
      while (buf.length >= size) {
        onFrame(new Uint8Array(buf.subarray(0, size)), idx++)
        buf = buf.subarray(size)
      }
    })
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve(idx) : reject(new Error(`ffmpeg could not read ${file}: ${err.trim().split('\n').slice(0, 3).join(' ')}`))))
  })
}

/** Width, height, fps and frame count of a video (ffprobe). */
export function probeVideo(file, { run } = {}) {
  return new Promise((resolve, reject) => {
    const p = (run ?? spawn)('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames:format=duration', '-of', 'json', file], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => { out += d })
    p.on('error', reject)
    p.on('close', (code) => {
      try {
        if (code !== 0) throw new Error('ffprobe failed')
        const j = JSON.parse(out)
        const s = j.streams?.[0]
        const [a, b] = String(s.r_frame_rate).split('/').map(Number)
        resolve({ width: s.width, height: s.height, fps: a / (b || 1), seconds: Number(j.format?.duration) })
      } catch { reject(new Error(`cannot read ${file} as a video`)) }
    })
  })
}

/**
 * Measures a rendered shot. Returns the report object: { file, width, height, fps, frames, seconds, scale, series,
 * events, samples: [{ i, t, lines, empty, hero }], edges }. `width` is the analysis width (a bigger video is shrunk).
 */
export async function measureVideo(file, { width = 1280 } = {}) {
  const info = await probeVideo(file)
  const W = Math.min(width, info.width) - (Math.min(width, info.width) % 2)
  const H = Math.round((info.height * W) / info.width / 2) * 2
  const scale = W / info.width
  const grid = makeGrid(W, H)
  const margin = Math.max(1, Math.round(EDGE_PX * scale))
  const frames = []
  let prev = null
  // frames worth a closer look are kept: the fullest, the one 90% in (usually the settled end state), and the middle one
  let fullest = null
  let late = null
  const expect = Math.round(info.seconds * info.fps)
  const lateAt = Math.min(expect - 1, Math.floor(expect * 0.9))
  let middle = null
  await readFrames(file, W, H, (g, i) => {
    const st = frameStats(g, W, H, prev, grid, margin)
    frames.push({ mean: st.mean, bg: st.bg, ink: st.ink, contrast: st.contrast, change: st.change, edge: st.edge, cells: st.cells })
    if (!fullest || st.ink > fullest.ink) fullest = { i, ink: st.ink, gray: g, bg: st.bg }
    if (i === lateAt) late = { i, gray: g, bg: st.bg }
    if (i === Math.floor(expect / 2)) middle = { i, gray: g, bg: st.bg }
    prev = g
  })
  if (!frames.length) throw new Error(`no frames in ${file}`)
  const events = findEvents(frames, info.fps)
  const picks = new Map()
  for (const p of [fullest, late, middle]) if (p && !picks.has(p.i)) picks.set(p.i, p)
  const samples = [...picks.values()].sort((a, b) => a.i - b.i).map((p) => ({
    i: p.i, t: p.i / info.fps,
    lines: textLines(p.gray, W, H, p.bg).slice(0, 8).map((l) => ({ ...l, y: Math.round(l.y / scale), glyph: Math.round(l.glyph / scale) })),
    empty: { ...largestEmpty(frames[p.i].cells, grid) },
    hero: heroFill(frames[p.i].cells, grid),
  }))
  return {
    file, width: info.width, height: info.height, fps: info.fps, frames: frames.length, seconds: frames.length / info.fps, analysedWidth: W, scale,
    series: frames.map((f) => ({ mean: f.mean, ink: f.ink, change: f.change, contrast: f.contrast })),
    events, samples, grid, fullest: fullest.i,
    edges: edgeRuns(frames, info.fps),
  }
}

/** Per edge: the stretches of time with ink inside the 30 px strip: { edge, from, to, max } (ink share of the strip over 0.5%). */
export function edgeRuns(frames, fps) {
  const out = []
  for (const edge of ['top', 'bottom', 'left', 'right']) {
    for (const [a, b] of runs(frames.length, (i) => frames[i].edge[edge] > 0.005)) {
      out.push({ edge, from: a / fps, to: (b + 1) / fps, max: Math.max(...frames.slice(a, b + 1).map((f) => f.edge[edge])) })
    }
  }
  return out
}

/** The report as short lines. Lines that need a look start with FLAG. */
export function formatReport(r, { perFrame = false } = {}) {
  const { series, events: ev, fps } = r
  const t = (i) => sec(i / fps)
  const span = ([a, b]) => (a === b ? `${t(a)} s` : `${t(a)} to ${sec((b + 1) / fps)} s`)
  const lines = []
  const flags = []
  lines.push(`measure ${r.file}: ${r.frames} frames, ${sec(r.seconds)} s, ${r.width}x${r.height}, ${f1(fps)} fps${r.scale < 1 ? ` (read at ${r.analysedWidth} wide, px below are the source's)` : ''}`)
  const means = series.map((s) => s.mean)
  const lo = means.indexOf(Math.min(...means)); const hi = means.indexOf(Math.max(...means))
  const inks = series.map((s) => s.ink)
  const inkHi = inks.indexOf(Math.max(...inks))
  lines.push(`brightness  mean ${Math.round(median(means))}, lowest ${Math.round(means[lo])} at ${t(lo)} s, highest ${Math.round(means[hi])} at ${t(hi)} s`)
  lines.push(`ink         median ${f1(ev.inkMed * 100)}%, most ${f1(inks[inkHi] * 100)}% at ${t(inkHi)} s`)
  const ch = series.map((s) => s.change)
  const chHi = ch.indexOf(Math.max(...ch))
  lines.push(`change      median ${f1(median(ch.slice(1)))}, biggest ${f1(ch[chHi])} at ${t(chHi)} s${ev.hold && ev.hold[1] - ev.hold[0] + 1 >= 3 ? `; longest still hold ${span(ev.hold)}` : ''}`)
  if (ev.jumps.length) lines.push(`jumps       ${ev.jumps.map(([i, c]) => `${t(i)} s (${Math.round(c)})`).join(', ')}`)
  for (const b of ev.blinks) flags.push(`blink       ${span([b.from, b.to])} (${b.to - b.from + 1} frame${b.to > b.from ? 's' : ''}): ${b.kind === 'brightness' ? `brightness ${Math.round(b.level)} against ${Math.round(b.around)} around it` : `ink ${f1(b.level * 100)}% against ${f1(b.around * 100)}% around it`}`)
  for (const run of ev.blank) flags.push(`blank       ${span(run)} (${run[1] - run[0] + 1} frames with no ink, mid-shot)`)
  if (ev.blankEnd) flags.push(`blank end   ${span(ev.blankEnd)} (${ev.blankEnd[1] - ev.blankEnd[0] + 1} frame${ev.blankEnd[1] > ev.blankEnd[0] ? 's' : ''} at the end with no ink)`)
  if (ev.blankStart && ev.blankStart[1] - ev.blankStart[0] + 1 >= 3) lines.push(`blank start ${span(ev.blankStart)} (${ev.blankStart[1] - ev.blankStart[0] + 1} frames with no ink at the start; fine if the build begins from empty)`)
  for (const run of ev.muddy) flags.push(`muddy       ${span(run)} (contrast under half of the shot's usual ${Math.round(ev.contrastMed)})`)
  for (const s of r.samples) {
    const shown = s.lines.length ? s.lines.map((l) => `${l.glyph}`).join(', ') : 'none found'
    const small = s.lines.filter((l) => l.glyph < SMALL_TEXT * Math.min(r.width, r.height))
    lines.push(`text        at ${t(s.i)} s: ${s.lines.length} line${s.lines.length === 1 ? '' : 's'}, glyph height px ${shown}`)
    if (small.length) flags.push(`small text  at ${t(s.i)} s: ${small.map((l) => `${l.glyph} px at y ${l.y}`).join(', ')} (under ${f1(SMALL_TEXT * 100)}% of the short side, ${Math.round(SMALL_TEXT * Math.min(r.width, r.height))} px here)`)
  }
  if (r.edges.length) {
    const m = Math.round(EDGE_PX)
    for (const e of r.edges) flags.push(`edge        ink within ${m} px of the ${e.edge} edge ${sec(e.from)} to ${sec(e.to)} s (up to ${f1(e.max * 100)}% of the strip)`)
  } else lines.push(`edges       nothing within ${EDGE_PX} px of the frame edge`)
  for (const s of r.samples) {
    const e = s.empty
    const rect = e.c1 >= 0 ? whereIs(e, r.grid) : 'none'
    lines.push(`empty       at ${t(s.i)} s: largest empty area ${Math.round(e.frac * 100)}% of the frame (${rect})`)
    if (e.frac > EMPTY_FLAG && (s.i === r.fullest || s.i === r.samples.at(-1).i)) flags.push(`empty area  at ${t(s.i)} s: ${Math.round(e.frac * 100)}% of the frame is empty (${rect})`)
    if (s.hero.hero) lines.push(`hero        at ${t(s.i)} s: biggest cluster fills ${Math.round(s.hero.hero.frac * 100)}% of the frame (${Math.round(s.hero.hero.w * 100)}% wide, ${Math.round(s.hero.hero.h * 100)}% tall); all content ${Math.round((s.hero.content?.frac ?? 0) * 100)}%`)
  }
  if (perFrame) {
    lines.push('frame   t      mean  ink%   change')
    series.forEach((s, i) => lines.push(`${String(i).padStart(4)}  ${t(i).padStart(6)}  ${String(Math.round(s.mean)).padStart(4)}  ${f1(s.ink * 100).padStart(5)}  ${f1(s.change).padStart(5)}`))
  }
  const out = [lines[0], ...flags.map((f) => `FLAG ${f}`), ...lines.slice(1)]
  out.push(flags.length ? `${flags.length} flag${flags.length === 1 ? '' : 's'}` : 'no flags')
  return out
}

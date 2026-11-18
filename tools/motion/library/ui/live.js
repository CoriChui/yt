// Live previews: a component's own move played on a real-looking subject (an app window, a code editor, a terminal,
// a dusk frame, a small game scene, a desk with a toast in front of a window). A component opts in with
// preview.live = { subject, text?, palette? } next to its usual { kind, params }. The live renderer for the kind reads
// the same params the abstract preview reads (seconds, ease, amount, frames, ms, from, the grade numbers, grid and
// colours), so turning on a live preview for another component is data, not hand animation. When the kind has no live
// renderer, or the params ask for something it does not draw yet, the page falls back to the abstract preview.
//
// Subjects are drawn once into an offscreen canvas at 960 x 540 and moved, cropped, blurred or graded from there.
// Everything is made up and drawn here: no recordings, no faces, no names, nothing fetched.

export const BW = 960
export const BH = 540

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const lerp = (a, b, t) => a + (b - a) * t

/** A CSS cubic-bezier as a function of progress. */
export function bezier(x1, y1, x2, y2) {
  const cx = (t) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3
  const cy = (t) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3
  return (x) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let lo = 0, hi = 1, t = x
    for (let i = 0; i < 24; i++) {
      const v = cx(t)
      if (Math.abs(v - x) < 1e-5) break
      if (v < x) lo = t
      else hi = t
      t = (lo + hi) / 2
    }
    return cy(t)
  }
}
const E = {
  ui: bezier(0.23, 1, 0.32, 1), // UI enters: fast out, soft settle
  std: bezier(0.4, 0, 0.2, 1), // Material standard, the container transform's own curve
  cam: bezier(0.65, 0, 0.35, 1), // a camera move that starts and lands softly
  outCubic: (t) => 1 - (1 - t) ** 3,
}
const CAM_EASE = { linear: (t) => t, in: (t) => t * t * t, out: E.outCubic, inout: E.cam }

const UI = 'system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif'
const MONO = '"JetBrains Mono", ui-monospace, Menlo, monospace'

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h)
}
function txt(ctx, s, x, y, font, color, align = 'left', base = 'middle') {
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = base
  ctx.fillText(s, x, y)
}
function runs(ctx, parts, x, y, font) {
  ctx.font = font
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  for (const [s, c] of parts) {
    ctx.fillStyle = c
    ctx.fillText(s, x, y)
    x += ctx.measureText(s).width
  }
  return x
}
/** A steady noise value in 0..1 for a pixel, the same every frame. */
function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/* ---------- shared pieces of the subjects ---------- */

function wallpaper(ctx) {
  const g = ctx.createLinearGradient(0, 0, BW, BH)
  g.addColorStop(0, '#3a332e')
  g.addColorStop(1, '#14110e')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, BW, BH)
  const r = ctx.createRadialGradient(BW * 0.82, BH * 0.06, 0, BW * 0.82, BH * 0.06, BW * 0.75)
  r.addColorStop(0, 'rgba(222,168,112,0.30)')
  r.addColorStop(1, 'rgba(222,168,112,0)')
  ctx.fillStyle = r
  ctx.fillRect(0, 0, BW, BH)
}

/** A desktop window: shadow, body, title bar with the three lights. Returns the content top. */
function chrome(ctx, w, { bg, bar, line = 'rgba(255,255,255,0.06)', title = '', titleColor = '#76787e' }) {
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.55)'
  ctx.shadowBlur = 48
  ctx.shadowOffsetY = 22
  ctx.fillStyle = bg
  rr(ctx, w.x, w.y, w.w, w.h, 14)
  ctx.fill()
  ctx.restore()
  ctx.save()
  rr(ctx, w.x, w.y, w.w, w.h, 14)
  ctx.clip()
  ctx.fillStyle = bar
  ctx.fillRect(w.x, w.y, w.w, 40)
  ctx.fillStyle = line
  ctx.fillRect(w.x, w.y + 40, w.w, 1)
  ;['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.arc(w.x + 22 + i * 20, w.y + 20, 6, 0, Math.PI * 2)
    ctx.fill()
  })
  if (title) txt(ctx, title, w.x + w.w / 2, w.y + 21, `500 14px ${UI}`, titleColor, 'center')
  ctx.restore()
  ctx.strokeStyle = 'rgba(255,255,255,0.09)'
  ctx.lineWidth = 1
  rr(ctx, w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1, 14)
  ctx.stroke()
  return w.y + 41
}

/* ---------- app: a build dashboard ---------- */

const APP = { x: 64, y: 44, w: 832, h: 452, side: 184 }
const APP_PANE = { x: APP.x + APP.side, y: APP.y + 41, w: APP.w - APP.side, h: APP.h - 41 }
const APP_BTN = { x: APP.x + APP.w - 36 - 124, y: APP.y + 41 + 30, w: 124, h: 44 }
const APP_ROW0 = APP.y + 41 + 112
const APP_ROW_H = 68
const APP_ROWS = [
  ['#3ecf8e', 'Cache build output', 'main  9e2c4d1', '1m 42s'],
  ['#f5a524', 'Add retry to fetch step', 'main  7c1e0b4', 'running'],
  ['#3ecf8e', 'Fix tokenizer on empty input', 'main  4b8a2f0', '2m 05s'],
  ['#f05252', 'Bump test timeout', 'try-cache  1d93e7a', '0m 58s'],
]
const appRow = (i) => ({ x: APP_PANE.x + 20, y: APP_ROW0 + i * APP_ROW_H, w: APP_PANE.w - 40, h: APP_ROW_H })

function appShell(ctx) {
  wallpaper(ctx)
  chrome(ctx, APP, { bg: '#18191c', bar: '#1d1e21', title: 'Pipelines' })
  ctx.save()
  rr(ctx, APP.x, APP.y, APP.w, APP.h, 14)
  ctx.clip()
  ctx.fillStyle = '#141518'
  ctx.fillRect(APP.x, APP.y + 41, APP.side, APP.h - 41)
  ctx.fillStyle = 'rgba(255,255,255,0.06)'
  ctx.fillRect(APP.x + APP.side, APP.y + 41, 1, APP.h - 41)
  ctx.fillStyle = '#e5a46b'
  rr(ctx, APP.x + 20, APP.y + 62, 22, 22, 6)
  ctx.fill()
  txt(ctx, 'tokenizer', APP.x + 52, APP.y + 74, `600 17px ${UI}`, '#e9e9eb')
  ;['Overview', 'Runs', 'Deploys', 'Settings'].forEach((s, i) => {
    const y = APP.y + 108 + i * 42
    if (i === 1) {
      ctx.fillStyle = '#232428'
      rr(ctx, APP.x + 12, y, APP.side - 24, 34, 8)
      ctx.fill()
    }
    ctx.strokeStyle = i === 1 ? '#c9cacd' : '#5d6066'
    ctx.lineWidth = 1.6
    rr(ctx, APP.x + 26, y + 10, 14, 14, 3.5)
    ctx.stroke()
    txt(ctx, s, APP.x + 52, y + 18, `500 16px ${UI}`, i === 1 ? '#ececee' : '#8b8d93')
  })
  ctx.restore()
}

function appBase(ctx) {
  appShell(ctx)
  const p = APP_PANE
  txt(ctx, 'Runs', p.x + 36, p.y + 52, `650 32px ${UI}`, '#ededef')
  ctx.fillStyle = '#f1f1f2'
  rr(ctx, APP_BTN.x, APP_BTN.y, APP_BTN.w, APP_BTN.h, 10)
  ctx.fill()
  txt(ctx, 'Deploy', APP_BTN.x + APP_BTN.w / 2, APP_BTN.y + APP_BTN.h / 2 + 1, `600 18px ${UI}`, '#111214', 'center')
  APP_ROWS.forEach((row, i) => appRowDraw(ctx, appRow(i), row, i > 0))
}
function appRowDraw(ctx, r, [dot, title, sub, dur], sep = true) {
  if (sep) {
    ctx.fillStyle = '#26272b'
    ctx.fillRect(r.x, r.y, r.w, 1)
  }
  const cy = r.y + r.h / 2
  if (dur === 'running') {
    ctx.strokeStyle = 'rgba(245,165,36,0.35)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(r.x + 24, cy, 10, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.fillStyle = dot
  ctx.beginPath()
  ctx.arc(r.x + 24, cy, 6, 0, Math.PI * 2)
  ctx.fill()
  txt(ctx, title, r.x + 50, cy - 10, `500 19px ${UI}`, '#e6e6e8')
  txt(ctx, sub, r.x + 50, cy + 15, `400 14px ${MONO}`, '#74777e')
  txt(ctx, dur, r.x + r.w - 16, cy, `400 15px ${MONO}`, dur === 'running' ? '#f5a524' : '#9a9ca2', 'right')
}

function appDetail(ctx) {
  appShell(ctx)
  const p = APP_PANE
  ctx.fillStyle = '#18191c'
  ctx.fillRect(p.x + 1, p.y, p.w - 1, p.h)
  ctx.strokeStyle = '#8b8d93'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(p.x + 44, p.y + 36)
  ctx.lineTo(p.x + 36, p.y + 44)
  ctx.lineTo(p.x + 44, p.y + 52)
  ctx.stroke()
  txt(ctx, 'Add retry to fetch step', p.x + 62, p.y + 45, `650 26px ${UI}`, '#ededef')
  ctx.fillStyle = 'rgba(245,165,36,0.14)'
  rr(ctx, p.x + 36, p.y + 74, 98, 28, 14)
  ctx.fill()
  ctx.fillStyle = '#f5a524'
  ctx.beginPath()
  ctx.arc(p.x + 52, p.y + 88, 4.5, 0, Math.PI * 2)
  ctx.fill()
  txt(ctx, 'Running', p.x + 64, p.y + 89, `600 14px ${UI}`, '#f5a524')
  txt(ctx, 'main  7c1e0b4', p.x + 150, p.y + 89, `400 14px ${MONO}`, '#74777e')
  const L = { x: p.x + 36, y: p.y + 124, w: p.w - 72, h: p.h - 152 }
  ctx.fillStyle = '#0f1012'
  rr(ctx, L.x, L.y, L.w, L.h, 10)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.06)'
  ctx.stroke()
  const steps = [
    ['✓', '#3ecf8e', 'install', '12s'],
    ['✓', '#3ecf8e', 'build', '48s'],
    ['●', '#f5a524', 'test', 'running'],
    [' ', '#5d6066', 'deploy', ''],
  ]
  steps.forEach(([m, c, name, d], i) => {
    const y = L.y + 36 + i * 44
    txt(ctx, m, L.x + 26, y, `600 17px ${MONO}`, c)
    txt(ctx, name, L.x + 58, y, `400 17px ${MONO}`, i === 3 ? '#5d6066' : '#d4d4d8')
    txt(ctx, d, L.x + L.w - 24, y, `400 15px ${MONO}`, d === 'running' ? '#f5a524' : '#74777e', 'right')
  })
  ctx.fillStyle = '#26272b'
  ctx.fillRect(L.x + 58, L.y + 36 + 2 * 44 + 18, L.w - 82, 4)
  ctx.fillStyle = '#f5a524'
  ctx.fillRect(L.x + 58, L.y + 36 + 2 * 44 + 18, (L.w - 82) * 0.72, 4)
}

/* ---------- editor: a code editor with one file open, and a save dialog ---------- */

const ED = { x: 72, y: 40, w: 816, h: 460 }
const ED_LH = 30
const ED_TOP = ED.y + 41 + 34 + 26
const K = { kw: '#e5a46b', fn: '#8fb8ff', str: '#a6d189', num: '#f0c674', ty: '#7fd1c7', p: '#d4d4d8', cm: '#6b6e76' }
const ED_CODE = [
  [['export function ', K.kw], ['tokenize', K.fn], ['(src', K.p], [': ', K.p], ['string', K.ty], [') {', K.p]],
  [['  const ', K.kw], ['out', K.p], [': ', K.p], ['Token', K.ty], ['[] = []', K.p]],
  [['  let ', K.kw], ['i = ', K.p], ['0', K.num]],
  [['  while ', K.kw], ['(i < src.length) {', K.p]],
  [['    const ', K.kw], ['ch = src[i]', K.p]],
  [['    if ', K.kw], ['(ch === ', K.p], ["' '", K.str], [') { i++; ', K.p], ['continue', K.kw], [' }', K.p]],
  [['    // numbers keep their own line', K.cm]],
  [['    if ', K.kw], ['(', K.p], ['isDigit', K.fn], ['(ch)) {', K.p]],
  [['      out.', K.p], ['push', K.fn], ['(', K.p], ['readNumber', K.fn], ['(src, i))', K.p]],
  [['      i = out.', K.p], ['at', K.fn], ['(-', K.p], ['1', K.num], [')!.end', K.p]],
  [['    }', K.p]],
  [['  }', K.p]],
]
function editorBase(ctx) {
  wallpaper(ctx)
  chrome(ctx, ED, { bg: '#1b1c1f', bar: '#202124' })
  ctx.save()
  rr(ctx, ED.x, ED.y, ED.w, ED.h, 14)
  ctx.clip()
  const tabY = ED.y + 41
  ctx.fillStyle = '#17181a'
  ctx.fillRect(ED.x, tabY, ED.w, 34)
  ctx.fillStyle = '#1b1c1f'
  ctx.fillRect(ED.x + 12, tabY, 132, 34)
  ctx.fillStyle = '#e5a46b'
  ctx.fillRect(ED.x + 12, tabY, 132, 2)
  txt(ctx, 'parser.ts', ED.x + 30, tabY + 18, `500 15px ${UI}`, '#e2e2e4')
  ctx.fillStyle = '#d4d4d8'
  ctx.beginPath()
  ctx.arc(ED.x + 128, tabY + 18, 4, 0, Math.PI * 2)
  ctx.fill()
  txt(ctx, 'lexer.ts', ED.x + 166, tabY + 18, `500 15px ${UI}`, '#6f7178')
  ctx.fillStyle = 'rgba(255,255,255,0.035)'
  ctx.fillRect(ED.x, ED_TOP + 7 * ED_LH - ED_LH / 2, ED.w, ED_LH)
  ED_CODE.forEach((parts, i) => {
    const y = ED_TOP + i * ED_LH
    txt(ctx, String(i + 1), ED.x + 52, y, `400 15px ${MONO}`, i === 7 ? '#a3a5ab' : '#4d5057', 'right')
    const end = runs(ctx, parts, ED.x + 78, y, `400 18px ${MONO}`)
    if (i === 7) {
      ctx.fillStyle = '#e5a46b'
      ctx.fillRect(end + 2, y - 11, 2, 22)
    }
  })
  ctx.restore()
}
const DLG = { x: 270, y: 168, w: 420, h: 204 }
function editorDialog(ctx) {
  const d = DLG
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.6)'
  ctx.shadowBlur = 50
  ctx.shadowOffsetY = 24
  ctx.fillStyle = '#26272b'
  rr(ctx, d.x, d.y, d.w, d.h, 14)
  ctx.fill()
  ctx.restore()
  ctx.strokeStyle = 'rgba(255,255,255,0.1)'
  ctx.lineWidth = 1
  rr(ctx, d.x + 0.5, d.y + 0.5, d.w - 1, d.h - 1, 14)
  ctx.stroke()
  txt(ctx, 'Save changes?', d.x + 30, d.y + 50, `650 25px ${UI}`, '#f0f0f2')
  txt(ctx, 'parser.ts has edits that are not saved.', d.x + 30, d.y + 88, `400 16px ${UI}`, '#9a9ca2')
  const by = d.y + d.h - 64
  ctx.fillStyle = '#34353b'
  rr(ctx, d.x + d.w - 30 - 96 - 12 - 104, by, 104, 40, 9)
  ctx.fill()
  txt(ctx, 'Discard', d.x + d.w - 30 - 96 - 12 - 52, by + 21, `600 16px ${UI}`, '#d4d4d8', 'center')
  ctx.fillStyle = '#e5a46b'
  rr(ctx, d.x + d.w - 30 - 96, by, 96, 40, 9)
  ctx.fill()
  txt(ctx, 'Save', d.x + d.w - 30 - 48, by + 21, `650 16px ${UI}`, '#1c140d', 'center')
}

/* ---------- terminal: a test run ---------- */

const TERM = { x: 92, y: 40, w: 776, h: 460 }
const T_LH = 34
const T_TOP = TERM.y + 41 + 38
const T_FONT = `400 20px ${MONO}`
const T_CH = 12 // JetBrains Mono advance is 0.6 em
const TC = { p: '#d6d6d8', dim: '#6b6e76', ok: '#4fd18b', path: '#7fd1c7' }
const T_RESULT_LINE = 8
const T_RESULT = 'tests 24  pass 24  fail 0'
function termLines(full) {
  const L = [
    [['~/tokenizer', TC.path], [' $ ', TC.dim], ['npm test', TC.p]],
    [],
    [['▶ tokenizer', TC.dim]],
    [['  ✓ ', TC.ok], ['reads numbers', TC.p], ['  4ms', TC.dim]],
    [['  ✓ ', TC.ok], ['skips spaces', TC.p], ['  1ms', TC.dim]],
    [['  ✓ ', TC.ok], ['handles empty input', TC.p], ['  1ms', TC.dim]],
    [['  ✓ ', TC.ok], ['keeps line numbers', TC.p], ['  2ms', TC.dim]],
    [],
  ]
  if (full) L.push([['tests 24  ', TC.p], ['pass 24', TC.ok], ['  fail 0', TC.dim]], [], [['~/tokenizer', TC.path], [' $ ', TC.dim]])
  return L
}
function terminal(ctx, full) {
  wallpaper(ctx)
  chrome(ctx, TERM, { bg: '#0f1011', bar: '#18191b', title: 'zsh' })
  termLines(full).forEach((parts, i) => {
    const end = runs(ctx, parts, TERM.x + 32, T_TOP + i * T_LH, T_FONT)
    if (full && i === T_RESULT_LINE + 2) {
      ctx.fillStyle = '#d6d6d8'
      ctx.fillRect(end + 2, T_TOP + i * T_LH - 12, 11, 24)
    }
  })
}

/* ---------- dusk: a plain film frame for grades and type ---------- */

function dusk(ctx) {
  const sky = ctx.createLinearGradient(0, 0, 0, 360)
  sky.addColorStop(0, '#56607a')
  sky.addColorStop(0.55, '#a88a7c')
  sky.addColorStop(1, '#dcbf9c')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, BW, 362)
  const sun = ctx.createRadialGradient(612, 318, 0, 612, 318, 260)
  sun.addColorStop(0, 'rgba(255,236,200,0.75)')
  sun.addColorStop(0.25, 'rgba(255,214,160,0.25)')
  sun.addColorStop(1, 'rgba(255,214,160,0)')
  ctx.fillStyle = sun
  ctx.fillRect(0, 0, BW, 362)
  ctx.fillStyle = '#fff2d8'
  ctx.beginPath()
  ctx.arc(612, 318, 30, 0, Math.PI * 2)
  ctx.fill()
  const ridge = (pts, color, base) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, base)
    for (const [x, y] of pts) ctx.lineTo(x, y)
    ctx.lineTo(BW, base)
    ctx.closePath()
    ctx.fill()
  }
  ridge([[0, 262], [120, 226], [230, 250], [360, 198], [470, 240], [560, 222], [700, 268], [820, 216], [960, 246]], '#7c6a72', 362)
  ridge([[0, 318], [140, 286], [260, 322], [420, 300], [520, 336], [660, 330], [780, 296], [960, 324]], '#4a3e48', 362)
  const lake = ctx.createLinearGradient(0, 362, 0, 470)
  lake.addColorStop(0, '#c49a7c')
  lake.addColorStop(1, '#3d3640')
  ctx.fillStyle = lake
  ctx.fillRect(0, 362, BW, 120)
  ctx.fillStyle = 'rgba(255,236,200,0.55)'
  for (let i = 0; i < 9; i++) {
    const w = 70 - i * 6
    ctx.fillRect(612 - w / 2 + ((i * 37) % 11) - 5, 368 + i * 10, w, 3)
  }
  ctx.fillStyle = '#1e1a20'
  ctx.beginPath()
  ctx.moveTo(0, 452)
  ctx.lineTo(180, 430)
  ctx.lineTo(330, 446)
  ctx.lineTo(420, 438)
  ctx.lineTo(560, 470)
  ctx.lineTo(BW, 462)
  ctx.lineTo(BW, BH)
  ctx.lineTo(0, BH)
  ctx.closePath()
  ctx.fill()
  // a walker on the shore, seen from behind, a dark shape against the light
  ctx.fillStyle = '#151216'
  ctx.beginPath()
  ctx.arc(318, 368, 9, 0, Math.PI * 2)
  ctx.fill()
  rr(ctx, 307, 378, 22, 40, [9, 9, 3, 3])
  ctx.fill()
  ctx.fillRect(309, 414, 7, 30)
  ctx.fillRect(320, 414, 7, 30)
  ctx.fillStyle = 'rgba(255,190,130,0.55)'
  ctx.fillRect(327, 380, 2, 34)
}

/* ---------- desk: a toast in front, the dashboard behind ---------- */

function deskFar(ctx) {
  ctx.save()
  wallpaper(ctx)
  ctx.translate(250, 70)
  ctx.scale(0.72, 0.72)
  ctx.translate(-APP.x, -APP.y)
  // the dashboard without its own wallpaper
  chrome(ctx, APP, { bg: '#18191c', bar: '#1d1e21', title: 'Pipelines' })
  ctx.restore()
  ctx.save()
  ctx.translate(250, 70)
  ctx.scale(0.72, 0.72)
  ctx.translate(-APP.x, -APP.y)
  ctx.beginPath()
  ctx.rect(APP.x, APP.y + 41, APP.w, APP.h - 41)
  ctx.clip()
  appInner(ctx)
  ctx.restore()
}
function appInner(ctx) {
  ctx.save()
  rr(ctx, APP.x, APP.y, APP.w, APP.h, 14)
  ctx.clip()
  ctx.fillStyle = '#141518'
  ctx.fillRect(APP.x, APP.y + 41, APP.side, APP.h - 41)
  ctx.fillStyle = '#e5a46b'
  rr(ctx, APP.x + 20, APP.y + 62, 22, 22, 6)
  ctx.fill()
  txt(ctx, 'tokenizer', APP.x + 52, APP.y + 74, `600 17px ${UI}`, '#e9e9eb')
  ctx.restore()
  const p = APP_PANE
  txt(ctx, 'Runs', p.x + 36, p.y + 52, `650 32px ${UI}`, '#ededef')
  ctx.fillStyle = '#f1f1f2'
  rr(ctx, APP_BTN.x, APP_BTN.y, APP_BTN.w, APP_BTN.h, 10)
  ctx.fill()
  txt(ctx, 'Deploy', APP_BTN.x + APP_BTN.w / 2, APP_BTN.y + APP_BTN.h / 2 + 1, `600 18px ${UI}`, '#111214', 'center')
  APP_ROWS.forEach((row, i) => appRowDraw(ctx, appRow(i), row, i > 0))
}
const TOAST = { x: 64, y: 318, w: 400, h: 124 }
function deskNear(ctx) {
  const t = TOAST
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.55)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 18
  ctx.fillStyle = '#25262a'
  rr(ctx, t.x, t.y, t.w, t.h, 18)
  ctx.fill()
  ctx.restore()
  ctx.strokeStyle = 'rgba(255,255,255,0.1)'
  ctx.lineWidth = 1
  rr(ctx, t.x + 0.5, t.y + 0.5, t.w - 1, t.h - 1, 18)
  ctx.stroke()
  ctx.fillStyle = '#3ecf8e'
  ctx.beginPath()
  ctx.arc(t.x + 56, t.y + t.h / 2, 24, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#0d2a1c'
  ctx.lineWidth = 4.5
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(t.x + 45, t.y + t.h / 2 + 1)
  ctx.lineTo(t.x + 53, t.y + t.h / 2 + 9)
  ctx.lineTo(t.x + 68, t.y + t.h / 2 - 8)
  ctx.stroke()
  txt(ctx, 'Build passed', t.x + 100, t.y + 50, `650 26px ${UI}`, '#f2f2f3')
  txt(ctx, 'main  1m 42s', t.x + 100, t.y + 84, `400 16px ${MONO}`, '#8b8d93')
}

/* ---------- game: a small side-scroller, drawn straight at low resolution ---------- */

/** Draws the game scene at w x h (h about 72) for time t; poses step at fps, the world scrolls in whole pixels. */
export function gameScene(ctx, w, h, t, fps) {
  const u = h / 72
  const L = 4 // seconds per loop
  const span = Math.round(w) // the world repeats every screen width
  const scroll = Math.floor(((t % L) / L) * span)
  const sky = ctx.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, '#bfe6ff')
  sky.addColorStop(1, '#eef8ff')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#fff6d6'
  ctx.beginPath()
  ctx.arc(w * 0.8, 15 * u, 7 * u, 0, Math.PI * 2)
  ctx.fill()
  const band = (speed, color, base, amp, freq, seed) => {
    const off = Math.floor(scroll * speed)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, h)
    for (let x = 0; x <= w; x += 2) {
      const X = x + off
      const y = base - amp * (0.6 + 0.4 * Math.sin((X / span) * Math.PI * 2 * freq + seed)) * (0.7 + 0.3 * Math.sin((X / span) * Math.PI * 2 * (freq * 2 + 1) + seed * 2))
      ctx.lineTo(x, Math.round(y))
    }
    ctx.lineTo(w, h)
    ctx.closePath()
    ctx.fill()
  }
  const cloud = (x, y, s) => {
    ctx.fillStyle = '#ffffff'
    rr(ctx, Math.round(x), Math.round(y), Math.round(16 * s * u), Math.round(5 * s * u), 3 * u)
    ctx.fill()
    rr(ctx, Math.round(x + 4 * s * u), Math.round(y - 3 * s * u), Math.round(8 * s * u), Math.round(5 * s * u), 3 * u)
    ctx.fill()
  }
  const coff = Math.floor(scroll * 0.25)
  ;[[0.15, 12, 1], [0.55, 20, 0.8], [0.9, 9, 1.1]].forEach(([fx, y, s]) => cloud(((fx * span - coff) % span + span) % span - 10 * u, y * u, s))
  band(0.25, '#86b9a0', 46 * u, 16 * u, 2, 0.4)
  band(0.5, '#4f8f6a', 54 * u, 10 * u, 3, 1.7)
  const ground = Math.round(58 * u)
  const tile = Math.round(8 * u)
  ctx.fillStyle = '#7a5236'
  ctx.fillRect(0, ground, w, h - ground)
  ctx.fillStyle = '#5c3b26'
  for (let x = -((scroll) % tile); x < w; x += tile) {
    ctx.fillRect(Math.round(x), ground + Math.round(3 * u), 1, h)
    ctx.fillRect(Math.round(x + tile / 2), ground + Math.round(8 * u), 1, h)
  }
  ctx.fillRect(0, ground + Math.round(8 * u), w, 1)
  ctx.fillStyle = '#58c25a'
  ctx.fillRect(0, ground, w, Math.round(3 * u))
  // a floating ledge with a crystal, and a crate on the ground to hop over
  const wx = (x) => ((x - scroll) % span + span) % span
  const lx = wx(span * 0.15)
  ctx.fillStyle = '#5c3b26'
  ctx.fillRect(Math.round(lx), Math.round(36 * u), tile * 3, Math.round(4 * u))
  ctx.fillStyle = '#58c25a'
  ctx.fillRect(Math.round(lx), Math.round(36 * u), tile * 3, Math.round(1.5 * u))
  const bob = Math.floor(t * fps) % 2
  ctx.fillStyle = '#3a8fd8'
  const gx = Math.round(lx + tile * 1.5), gy = Math.round((30 - bob) * u)
  ctx.beginPath()
  ctx.moveTo(gx, gy - 4 * u)
  ctx.lineTo(gx + 3 * u, gy)
  ctx.lineTo(gx, gy + 4 * u)
  ctx.lineTo(gx - 3 * u, gy)
  ctx.closePath()
  ctx.fill()
  const rx = Math.round(30 * u)
  const cx = wx(span * 0.72 + rx)
  // a light crate with dark edges, so it stays apart from the hills even at 2 to 4 shades
  ctx.fillStyle = '#e2c49a'
  ctx.fillRect(Math.round(cx), ground - tile, tile, tile)
  ctx.fillStyle = '#5c3b26'
  ctx.fillRect(Math.round(cx), ground - tile + Math.round(tile / 2), tile, 1)
  ctx.fillStyle = '#5c3b26'
  ctx.fillRect(Math.round(cx), ground - tile, tile, 1)
  ctx.fillRect(Math.round(cx), ground - tile, 1, tile)
  ctx.fillRect(Math.round(cx + tile - 1), ground - tile, 1, tile)
  ctx.fillRect(Math.round(cx), ground - 1, tile, 1)
  // the robot hops when the crate comes close
  const dist = cx - rx
  const jumpLen = 22 * u
  const jq = clamp((jumpLen - dist + 2 * u) / (jumpLen + tile), 0, 1)
  const air = dist < jumpLen && dist > -tile - 2 * u ? Math.sin(jq * Math.PI) : 0
  const jy = Math.round(air * 13 * u)
  const step = Math.floor(t * fps) % 2
  const by = ground - Math.round(14 * u) - jy
  ctx.fillStyle = '#2b2d42'
  ctx.fillRect(rx + Math.round(2 * u), by - Math.round(3 * u), Math.round(1 * u) || 1, Math.round(3 * u))
  ctx.fillRect(rx + Math.round(1.5 * u), by - Math.round(4 * u), Math.round(2 * u), Math.round(1.5 * u))
  ctx.fillRect(rx, by, Math.round(10 * u), Math.round(6 * u))
  ctx.fillStyle = '#e8f4ff'
  ctx.fillRect(rx + Math.round(4 * u), by + Math.round(2 * u), Math.round(5 * u), Math.round(2 * u))
  ctx.fillStyle = '#2b2d42'
  ctx.fillRect(rx + Math.round(1 * u), by + Math.round(6 * u), Math.round(8 * u), Math.round(5 * u))
  const legA = air ? 0 : step ? 1 : 0
  ctx.fillRect(rx + Math.round((2 + legA) * u), by + Math.round(11 * u), Math.round(2 * u), Math.round(3 * u))
  ctx.fillRect(rx + Math.round((6 - legA) * u), by + Math.round(11 * u), Math.round(2 * u), Math.round(3 * u))
}

/* ---------- the subjects ---------- */

// layers: name -> draw(ctx) at BW x BH. target: the rect a move points at. b: the layer a transition cuts to.
// piece and pieceRect: a layer that arrives over the base. depth: layers at a depth for focus pulls (0 near, 1 far).
// pre: the base before its last line appears. game: drawn per frame at low resolution instead of from a layer.
export const SUBJECTS = {
  app: {
    layers: { base: appBase, detail: appDetail },
    target: APP_BTN,
    b: 'detail',
    from: appRow(1),
    pane: APP_PANE,
  },
  editor: {
    layers: { base: editorBase, dialog: editorDialog },
    target: { x: ED.x + 70, y: ED_TOP + 7 * ED_LH - ED_LH / 2, w: 300, h: ED_LH },
    piece: 'dialog',
    pieceRect: DLG,
  },
  terminal: {
    layers: { base: (ctx) => terminal(ctx, true), pre: (ctx) => terminal(ctx, false) },
    target: { x: TERM.x + 32, y: T_TOP + T_RESULT_LINE * T_LH - T_LH / 2, w: T_RESULT.length * T_CH, h: T_LH },
    pre: 'pre',
  },
  dusk: {
    layers: { base: dusk },
    target: { x: 290, y: 350, w: 60, h: 100 },
  },
  desk: {
    layers: { base: (ctx) => { deskFar(ctx); deskNear(ctx) }, far: deskFar, near: deskNear },
    target: TOAST,
    depth: [['far', 0.9], ['near', 0.1]],
  },
  game: {
    layers: { base: (ctx) => {
      ctx.save()
      ctx.scale(BW / 128, BW / 128)
      gameScene(ctx, 128, 72, 0, 8)
      ctx.restore()
    } },
    target: { x: 225, y: 330, w: 80, h: 110 }, // the robot
    game: true,
  },
}

const fontsState = () => (typeof document !== 'undefined' && document.fonts ? document.fonts.status : 'none')

/** The subject's layer, drawn once into an offscreen canvas and reused until the fonts change. */
function pic(env, name, layer = 'base') {
  const c = env.scratch(BW, BH, `live:${name}:${layer}`)
  const sig = `${name}:${layer}:${fontsState()}`
  if (c._sig !== sig) {
    const x = c.getContext('2d')
    x.setTransform(1, 0, 0, 1, 0, 0)
    x.clearRect(0, 0, BW, BH)
    x.globalAlpha = 1
    x.filter = 'none'
    SUBJECTS[name].layers[layer](x)
    c._sig = sig
  }
  return c
}
const full = (ctx, c, W, H) => ctx.drawImage(c, 0, 0, W, H)
/** A rect from subject space to the preview's space. */
const toView = (r, W, H) => ({ x: (r.x / BW) * W, y: (r.y / BH) * H, w: (r.w / BW) * W, h: (r.h / BH) * H })

/* ---------- the live renderers, one per preview kind ---------- */

export const LIVE = {}

LIVE.camera = {
  moves: new Set(['static', 'push', 'pull', 'crashzoom', 'pan', 'tilt', 'shake', 'handheld']),
  supports(p) {
    return this.moves.has(p.move)
  },
  timing(p) {
    if (p.move === 'static') return { lead: 0, total: 2 }
    if (p.move === 'handheld') return { lead: 0, total: Math.max(p.seconds, 3) }
    return { lead: 0.6, total: 0.6 + p.seconds + 1 }
  },
  period(p) {
    return this.timing(p).total
  },
  poster(p) {
    return p.move === 'pull' ? 0.6 : this.timing(p).total - 0.01
  },
  draw(ctx, W, H, p, live, t, still, env) {
    const S = SUBJECTS[live.subject]
    const c = pic(env, live.subject)
    const k = W / 160
    const { lead } = this.timing(p)
    const e = CAM_EASE[p.ease](clamp((t - lead) / p.seconds))
    const tg = toView(S.target, W, H)
    const fx = tg.x + tg.w / 2, fy = tg.y + tg.h / 2
    const a = p.amount / 100
    let s = 1, dx = 0, dy = 0, ax = fx, ay = fy
    switch (p.move) {
      case 'push': s = 1 + a * e; break
      case 'pull': s = 1 + a * (1 - e); break
      case 'crashzoom': s = 1 / (1 - Math.min(0.8, a) * e); break
      case 'pan': s = 1 + a; ax = 0; ay = H / 2; dx = -a * W * e; break
      case 'tilt': s = 1 + a; ax = W / 2; ay = 0; dy = -a * H * e; break
      case 'shake':
      case 'handheld': {
        const amp = p.amount * k
        const f = p.move === 'shake' ? 22 : 1.3
        const fall = p.move === 'shake' ? (1 - e) : 1
        const tt = p.move === 'shake' ? t - lead : t
        dx = amp * fall * Math.sin(tt * f * 1.7 + 0.3) * (tt >= 0 ? 1 : 0)
        dy = amp * fall * Math.sin(tt * f * 1.3 + 1.1) * 0.7 * (tt >= 0 ? 1 : 0)
        s = 1 + (2.2 * amp) / W
        ax = W / 2
        ay = H / 2
        break
      }
    }
    ctx.save()
    ctx.translate(dx, dy)
    ctx.translate(ax, ay)
    ctx.scale(s, s)
    ctx.translate(-ax, -ay)
    full(ctx, c, W, H)
    ctx.restore()
  },
}

LIVE.transition = {
  kinds: new Set(['cut', 'dissolve', 'dip', 'wipe', 'push', 'morph', 'zoom', 'flash']),
  supports(p, S) {
    return this.kinds.has(p.kind) && !!S.b && (p.kind !== 'morph' || !!S.from)
  },
  timing(p) {
    const d = Math.max(1, p.frames) / 24
    return { hA: 1, d, hB: 1.2 }
  },
  period(p) {
    const { hA, d, hB } = this.timing(p)
    return hA + d + hB + d
  },
  poster(p) {
    const { hA, d } = this.timing(p)
    // a cut has no middle to show; anything else rests half way, where the move explains itself
    return p.kind === 'cut' || p.kind === 'flash' ? hA + d + 0.1 : hA + d * 0.42
  },
  draw(ctx, W, H, p, live, t, still, env) {
    const S = SUBJECTS[live.subject]
    const A = pic(env, live.subject), B = pic(env, live.subject, S.b)
    const { hA, d, hB } = this.timing(p)
    let q
    if (t < hA) q = 0
    else if (t < hA + d) q = (t - hA) / d
    else if (t < hA + d + hB) q = 1
    else q = 1 - clamp((t - hA - d - hB) / d)
    if (q <= 0) return full(ctx, A, W, H)
    if (q >= 1) return full(ctx, B, W, H)
    const e = (p.kind === 'morph' ? E.std : E.cam)(q)
    switch (p.kind) {
      case 'cut': return full(ctx, q < 0.5 ? A : B, W, H)
      case 'flash': {
        full(ctx, q < 0.5 ? A : B, W, H)
        ctx.fillStyle = '#fffaf0'
        ctx.globalAlpha = 1 - Math.abs(q - 0.5) * 2
        ctx.fillRect(0, 0, W, H)
        ctx.globalAlpha = 1
        return
      }
      case 'dissolve':
        full(ctx, A, W, H)
        ctx.globalAlpha = e
        full(ctx, B, W, H)
        ctx.globalAlpha = 1
        return
      case 'dip':
        full(ctx, q < 0.5 ? A : B, W, H)
        ctx.fillStyle = '#000'
        ctx.globalAlpha = 1 - Math.abs(q - 0.5) * 2
        ctx.fillRect(0, 0, W, H)
        ctx.globalAlpha = 1
        return
      case 'wipe':
        full(ctx, A, W, H)
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, 0, W * e, H)
        ctx.clip()
        full(ctx, B, W, H)
        ctx.restore()
        return
      case 'push':
        ctx.save()
        ctx.translate(-W * e, 0)
        full(ctx, A, W, H)
        ctx.translate(W, 0)
        full(ctx, B, W, H)
        ctx.restore()
        return
      case 'zoom':
        ctx.save()
        ctx.translate(W / 2, H / 2)
        ctx.scale(1 + e * 0.6, 1 + e * 0.6)
        ctx.translate(-W / 2, -H / 2)
        ctx.globalAlpha = 1 - e
        full(ctx, A, W, H)
        ctx.restore()
        ctx.save()
        ctx.globalAlpha = e
        ctx.translate(W / 2, H / 2)
        ctx.scale(0.85 + 0.15 * e, 0.85 + 0.15 * e)
        ctx.translate(-W / 2, -H / 2)
        full(ctx, B, W, H)
        ctx.restore()
        return
      case 'morph': return morph(ctx, W, H, S, A, B, e)
    }
  },
}

/** Container transform: the row grows into the page it opens; its old content fades out, the new one fades in. */
function morph(ctx, W, H, S, A, B, e) {
  const fr = S.from, to = S.pane
  const r = { x: lerp(fr.x, to.x, e), y: lerp(fr.y, to.y, e), w: lerp(fr.w, to.w, e), h: lerp(fr.h, to.h, e) }
  const sx = W / BW, sy = H / BH
  full(ctx, A, W, H)
  ctx.fillStyle = '#000'
  ctx.globalAlpha = 0.32 * e
  ctx.fillRect(0, 0, W, H)
  ctx.globalAlpha = 1
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = 24 * sx * e
  ctx.shadowOffsetY = 8 * sx * e
  ctx.fillStyle = '#1d1e22'
  rr(ctx, r.x * sx, r.y * sy, r.w * sx, r.h * sy, lerp(10, 0, e) * sx)
  ctx.fill()
  ctx.restore()
  ctx.save()
  rr(ctx, r.x * sx, r.y * sy, r.w * sx, r.h * sy, lerp(10, 0, e) * sx)
  ctx.clip()
  // the incoming page, scaled to the container's width and pinned to its top
  const kIn = r.w / to.w
  const inA = clamp((e - 0.3) / 0.7)
  if (inA > 0) {
    ctx.globalAlpha = inA
    ctx.drawImage(B, to.x, to.y, to.w, to.h, r.x * sx, r.y * sy, to.w * kIn * sx, to.h * kIn * sy)
  }
  const outA = 1 - clamp(e / 0.3)
  if (outA > 0) {
    const kOut = r.w / fr.w
    ctx.globalAlpha = outA
    ctx.drawImage(A, fr.x, fr.y, fr.w, fr.h, r.x * sx, r.y * sy, fr.w * kOut * sx, fr.h * kOut * sy)
  }
  ctx.restore()
  ctx.globalAlpha = 1
}

LIVE.enter = {
  kinds: new Set(['scale', 'spring', 'fade']),
  supports(p, S) {
    return this.kinds.has(p.kind) && !!S.piece
  },
  timing(p) {
    return { lead: 0.7, dur: p.ms / 1000, hold: 1.6, out: 0.12, gap: 0.3 }
  },
  period(p) {
    const T = this.timing(p)
    return T.lead + T.dur + T.hold + T.out + T.gap
  },
  poster(p) {
    const T = this.timing(p)
    return T.lead + T.dur + T.hold * 0.5
  },
  draw(ctx, W, H, p, live, t, still, env) {
    const S = SUBJECTS[live.subject]
    full(ctx, pic(env, live.subject), W, H)
    const T = this.timing(p)
    const q = clamp((t - T.lead) / T.dur)
    const leave = clamp((t - T.lead - T.dur - T.hold) / T.out)
    if (q <= 0 || leave >= 1) return
    const k = W / 160
    let s = 1, dy = 0
    if (p.kind === 'scale') s = lerp(p.from / 100, 1, E.ui(q))
    if (p.kind === 'spring') {
      const s0 = p.from / 100, peak = 1 + (p.overshoot ?? 0) / 100
      s = q < 0.6 ? lerp(s0, peak, E.outCubic(q / 0.6)) : lerp(peak, 1, E.cam((q - 0.6) / 0.4))
    }
    if (p.kind === 'fade') dy = p.from * k * (1 - E.ui(q))
    s *= 1 - 0.02 * leave
    const alpha = clamp(q / 0.6) * (1 - leave)
    ctx.fillStyle = '#000'
    ctx.globalAlpha = 0.45 * alpha
    ctx.fillRect(0, 0, W, H)
    const pr = toView(S.pieceRect, W, H)
    const cx = pr.x + pr.w / 2, cy = pr.y + pr.h / 2
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(cx, cy + dy)
    ctx.scale(s, s)
    ctx.translate(-cx, -cy)
    full(ctx, pic(env, live.subject, S.piece), W, H)
    ctx.restore()
    ctx.globalAlpha = 1
  },
}

const FACE = {
  sans: '"Helvetica Neue", Helvetica, Arial, sans-serif',
  condensed: '"Big Shoulders Display", "Arial Narrow", sans-serif',
  serif: 'Newsreader, Georgia, serif',
  mono: MONO,
}
LIVE.type = {
  supports: () => true,
  timing(p, text) {
    const n = [...text].length
    const dur = { static: 0, slide: 0.55, typeon: Math.max(0.4, n * 0.08), stagger: 0.35 + n * 0.045, blur: 0.5, scale: 0.7 }[p.reveal] ?? 0.5
    return { lead: 0.5, dur, hold: 1.5 }
  },
  period(p, live) {
    const T = this.timing(p, live.text ?? p.text)
    return p.reveal === 'static' ? 2 : T.lead + T.dur + T.hold
  },
  poster(p, live) {
    return this.period(p, live) - 0.01
  },
  draw(ctx, W, H, p, live, t, still, env) {
    const text = live.text ?? p.text
    // the blurred, darkened backdrop never changes, so it is blurred once per size and reused every frame
    const back = (b) => {
      b.save()
      b.filter = `blur(${(W / 160 * 1.6).toFixed(2)}px)`
      b.translate(W / 2, H / 2)
      b.scale(1.04, 1.04)
      b.translate(-W / 2, -H / 2)
      full(b, pic(env, live.subject), W, H)
      b.restore()
      b.filter = 'none'
      b.fillStyle = '#0c0a0c'
      b.globalAlpha = 0.5
      b.fillRect(0, 0, W, H)
      b.globalAlpha = 1
    }
    if (env.cache) {
      const pw = Math.ceil(W * env.dpr), ph = Math.ceil(H * env.dpr)
      const c = env.cache(`live:type-back:${live.subject}:${pw}x${ph}:${fontsState()}`, pw, ph, (b) => {
        b.setTransform(env.dpr, 0, 0, env.dpr, 0, 0)
        back(b)
      })
      ctx.drawImage(c, 0, 0, c.width, c.height, 0, 0, W, H)
    } else back(ctx)
    const face = p.mono ? FACE.mono : p.serif ? FACE.serif : p.condensed ? FACE.condensed : FACE.sans
    const T = this.timing(p, text)
    const q = p.reveal === 'static' ? 1 : clamp((t - T.lead) / Math.max(T.dur, 0.01))
    const chars = [...text]
    let track = p.tracking / 1000
    // tracking in: letter spacing from half an em wider to its own value, opacity 0, 0.6 at 40 percent, then 1
    if (p.reveal === 'scale') track = lerp(track + 0.5, track, E.outCubic(q))
    const lay = (size) => {
      ctx.font = `${p.weight} ${size}px ${face}`
      const ws = chars.map((c) => ctx.measureText(c).width)
      return { ws, total: ws.reduce((a, b) => a + b, 0) + (p.tracking / 1000) * size * (chars.length - 1) }
    }
    const size = Math.min(H * 0.24, (W * 0.7 * 100) / Math.max(1, lay(100).total))
    const { ws } = lay(size)
    const total = ws.reduce((a, b) => a + b, 0) + track * size * (chars.length - 1)
    let x = (W - total) / 2
    const base = H / 2 + size * 0.36
    const top = base - size * 0.95, boxH = size * 1.2
    const n = chars.length
    let alphaAll = 1
    if (p.reveal === 'scale') alphaAll = q < 0.4 ? lerp(0, 0.6, q / 0.4) : lerp(0.6, 1, (q - 0.4) / 0.6)
    if (p.reveal === 'blur') {
      alphaAll = E.outCubic(q)
      if (q < 1) ctx.filter = `blur(${((1 - E.outCubic(q)) * size * 0.12).toFixed(2)}px)`
    }
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'
    ctx.shadowColor = 'rgba(0,0,0,0.35)'
    ctx.shadowBlur = size * 0.2
    for (let i = 0; i < n; i++) {
      let dy = 0, alpha = alphaAll
      if (p.reveal === 'slide') dy = (1 - E.ui(q)) * boxH
      if (p.reveal === 'stagger') dy = (1 - E.ui(clamp((q * T.dur - i * 0.045) / 0.35))) * boxH
      if (p.reveal === 'typeon') alpha = i < Math.floor(q * n + 1e-9) ? 1 : 0
      ctx.save()
      if (dy) {
        ctx.beginPath()
        ctx.rect(0, top, W, boxH)
        ctx.clip()
      }
      ctx.globalAlpha = alpha
      ctx.fillStyle = '#f4efe6'
      ctx.fillText(chars[i], x, base + dy)
      ctx.restore()
      x += ws[i] + track * size
    }
    ctx.filter = 'none'
    ctx.shadowBlur = 0
    ctx.globalAlpha = 1
  },
}

LIVE.grade = {
  supports: () => true,
  timing: () => ({ lead: 0.5, wipe: 0.9, hold: 1.4 }),
  period() {
    const T = this.timing()
    return 2 * (T.lead + T.wipe + T.hold)
  },
  poster() {
    const T = this.timing()
    return T.lead + T.wipe * 0.5
  },
  draw(ctx, W, H, p, live, t, still, env) {
    const raw = pic(env, live.subject)
    const graded = gradedPic(env, live.subject, p, W, H)
    const T = this.timing()
    const half = T.lead + T.wipe + T.hold
    const ph = t % (2 * half)
    const q = E.cam(clamp(((ph % half) - T.lead) / T.wipe))
    const edge = (ph < half ? q : 1 - q) * W
    full(ctx, raw, W, H)
    if (edge <= 0) return
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, edge, H)
    ctx.clip()
    ctx.drawImage(graded, 0, 0, W, H)
    ctx.restore()
    if (edge < W - 0.5) {
      ctx.fillStyle = 'rgba(255,248,236,0.85)'
      ctx.fillRect(Math.round(edge) - 0.5, 0, 1, H)
    }
  },
}

/** The subject with the grade applied, at the preview's pixel size, cached per grade and size. */
function gradedPic(env, name, p, W, H) {
  const dpr = env.dpr || 1
  const pw = Math.max(16, Math.round(W * dpr)), ph = Math.max(9, Math.round(H * dpr))
  const c = env.scratch(pw, ph, `live:grade:${name}:${pw}x${ph}`)
  const sig = `${JSON.stringify(p)}:${fontsState()}`
  if (c._sig === sig) return c
  const x = c.getContext('2d', { willReadFrequently: true })
  x.setTransform(1, 0, 0, 1, 0, 0)
  x.globalAlpha = 1
  x.globalCompositeOperation = 'source-over'
  x.filter = 'none'
  x.clearRect(0, 0, pw, ph)
  x.drawImage(pic(env, name), 0, 0, pw, ph)
  const img = x.getImageData(0, 0, pw, ph)
  const d = img.data
  const tint = p.tint ? [1, 3, 5].map((i) => parseInt(p.tint.slice(i, i + 2), 16) / 255) : null
  for (let y = 0; y < ph; y++) {
    for (let xx = 0; xx < pw; xx++) {
      const i = (y * pw + xx) * 4
      let r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255
      r = (r - 0.5) * p.contrast + 0.5
      g = (g - 0.5) * p.contrast + 0.5
      b = (b - 0.5) * p.contrast + 0.5
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
      r = l + (r - l) * p.saturation
      g = l + (g - l) * p.saturation
      b = l + (b - l) * p.saturation
      if (tint) {
        const w = clamp(1 - l) ** 1.5 * 0.8
        r = lerp(r, tint[0] * (0.3 + l), w)
        g = lerp(g, tint[1] * (0.3 + l), w)
        b = lerp(b, tint[2] * (0.3 + l), w)
      }
      if (p.vignette) {
        const dx = xx / pw - 0.5, dy = (y / ph - 0.5) * 0.75
        const dd = Math.sqrt(dx * dx + dy * dy) / 0.62
        const v = 1 - p.vignette * clamp((dd - 0.35) / 0.65) ** 1.6
        r *= v
        g *= v
        b *= v
      }
      if (p.grain) {
        const n = (hash2(xx, y) - 0.5) * p.grain * 0.6
        r += n
        g += n
        b += n
      }
      d[i] = clamp(r) * 255
      d[i + 1] = clamp(g) * 255
      d[i + 2] = clamp(b) * 255
    }
  }
  x.putImageData(img, 0, 0)
  if (p.halation > 0) {
    x.save()
    x.globalCompositeOperation = 'screen'
    x.globalAlpha = p.halation * 0.5
    x.filter = `blur(${Math.round(pw / 90)}px) sepia(1) saturate(4) hue-rotate(-30deg)`
    x.drawImage(c, 0, 0)
    x.restore()
  }
  c._sig = sig
  return c
}

LIVE.focus = {
  supports: (p, S) => !!S.depth,
  half: (p) => 0.5 + p.seconds + 0.9,
  period(p) {
    return p.from === p.to ? 2 : 2 * this.half(p)
  },
  poster: () => 0,
  at(p, t) {
    if (p.from === p.to) return p.from
    const half = this.half(p)
    const ph = t % (2 * half)
    const q = E.cam(clamp(((ph % half) - 0.5) / p.seconds))
    return ph < half ? lerp(p.from, p.to, q) : lerp(p.to, p.from, q)
  },
  // the picture only changes while focus moves
  key(p, live, t) {
    return this.at(p, t).toFixed(3)
  },
  draw(ctx, W, H, p, live, t, still, env) {
    const S = SUBJECTS[live.subject]
    const k = W / 160
    const f = this.at(p, t)
    for (const [layer, depth] of S.depth) {
      const b = p.blurPx * k * Math.abs(depth - f)
      ctx.save()
      if (b > 0.25) ctx.filter = `blur(${b.toFixed(2)}px)`
      full(ctx, pic(env, live.subject, layer), W, H)
      ctx.restore()
    }
    ctx.filter = 'none'
  },
}

const PIXEL_DEFAULT = ['#1b1a1f', '#4b4453', '#8a7f8f', '#c9bfb4', '#f2ebe0']
LIVE.pixels = {
  supports: (p, S) => !!S.game,
  period: () => 4,
  poster: () => 1.55,
  draw(ctx, W, H, p, live, t, still, env) {
    // the sprite is `grid` pixels tall and fills about a fifth of the frame, so the frame is grid * 4.5 pixels high
    const lh = Math.max(36, Math.round(p.grid * 4.5))
    const lw = Math.round((lh * 16) / 9)
    const c = env.scratch(lw, lh, `live:pixels:${lw}x${lh}`)
    const x = c.getContext('2d', { willReadFrequently: true })
    x.setTransform(1, 0, 0, 1, 0, 0)
    x.globalAlpha = 1
    x.imageSmoothingEnabled = false
    gameScene(x, lw, lh, t, p.fps)
    const pal = (live.palette ?? PIXEL_DEFAULT).slice()
    const rgb = pal.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))
    const lum = (v) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
    rgb.sort((a, b) => lum(a) - lum(b))
    const n = Math.min(p.colors, rgb.length)
    const ramp = n === rgb.length ? rgb : Array.from({ length: n }, (_, i) => rgb[Math.round((i * (rgb.length - 1)) / Math.max(1, n - 1))])
    const img = x.getImageData(0, 0, lw, lh)
    const d = img.data
    for (let i = 0; i < d.length; i += 4) {
      const l = lum([d[i], d[i + 1], d[i + 2]]) / 255
      const v = ramp[Math.min(n - 1, Math.floor(l * n))]
      d[i] = v[0]
      d[i + 1] = v[1]
      d[i + 2] = v[2]
      d[i + 3] = 255
    }
    x.putImageData(img, 0, 0)
    const smooth = ctx.imageSmoothingEnabled
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(c, 0, 0, W, H)
    ctx.imageSmoothingEnabled = smooth
  },
}

LIVE.screen = {
  supports: (p, S) => p.scene === 'box' && !!S.target,
  timing: (p) => ({ print: 0.35, lead: 0.75, fade: p.ms / 1000, hold: 1.8, out: 0.15, gap: 0.35 }),
  period(p) {
    const T = this.timing(p)
    return T.lead + T.fade + T.hold + T.out + T.gap
  },
  poster(p) {
    const T = this.timing(p)
    return T.lead + T.fade + 0.5
  },
  draw(ctx, W, H, p, live, t, still, env) {
    const S = SUBJECTS[live.subject]
    const T = this.timing(p)
    full(ctx, pic(env, live.subject, S.pre && t < T.print ? S.pre : 'base'), W, H)
    const q = clamp((t - T.lead) / T.fade)
    const leave = clamp((t - T.lead - T.fade - T.hold) / T.out)
    const a = E.ui(q) * (1 - leave)
    if (a <= 0) return
    // the box from the component's numbers: #FF7800, a core about 1.1 percent of the height, a small glow, padding about 1 percent
    const r = toView(S.target, W, H)
    const pad = Math.max(2, H * 0.016)
    const s = lerp(1.04, 1, E.ui(q))
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2
    const bw = (r.w + pad * 2) * s, bh = (r.h + pad * 2) * s
    ctx.save()
    ctx.globalAlpha = a
    ctx.strokeStyle = '#ff7800'
    ctx.lineWidth = Math.max(1.5, H * 0.011)
    ctx.shadowColor = 'rgba(255,120,0,0.7)'
    ctx.shadowBlur = Math.max(2, H * 0.02)
    rr(ctx, cx - bw / 2, cy - bh / 2, bw, bh, Math.max(1.5, H * 0.01))
    ctx.stroke()
    ctx.restore()
  },
}

const cache = new WeakMap()
/** The live renderer for a preview, shaped like an abstract kind ({ period, poster, draw }), or null when it has none. */
export function liveKind(preview) {
  if (!preview?.live) return null
  if (cache.has(preview)) return cache.get(preview)
  const R = LIVE[preview.kind]
  const S = SUBJECTS[preview.live.subject]
  let out = null
  if (R && S && R.supports(preview.params ?? {}, S)) {
    const live = preview.live
    out = {
      live: true,
      period: (p) => R.period(p, live),
      poster: (p) => R.poster(p, live),
      draw: (ctx, W, H, p, t, still, env) => R.draw(ctx, W, H, p, live, t, still, env),
    }
    if (R.key) out.key = (p, t) => R.key(p, live, t)
  }
  cache.set(preview, out)
  return out
}

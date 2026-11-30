// The MinuteGrid on HyperFrames: a "how long each tool took" card. A small heading, then one row per tool in the order the
// props give: a real film frame, the tool's name, the minutes as the big figure, a muted line (tokens), an optional dim note,
// and under them the pack row: one thick bar on one shared scale for the whole card (the slowest row's bar ends where its
// "+N min" label still fits). The bar is ink up to the fastest row's minutes and the accent colour past it, with "+N min" at its
// end (N = this row's rounded minutes less the fastest row's); the fastest row has no label. A thin notch cuts every bar at
// each hour, the fastest row's finish line crosses every row, and a small axis (0, 60, ...) sits under the last row.
// The race: every bar grows together behind one shared front, so they move at one speed. The front eases onto the fastest
// row's finish line (the winner stops, its figure lands), then runs on in the accent colour; each bar stops at its own end,
// where its figure lands and its "+N min" comes in. Both legs use the kit's one ease ('reveal') and the longest of the
// video's motionStyle durations; the label uses the shortest. Everything lands END_HOLD before the shot ends, then it holds still.
// Every colour is a look variable; the pictures come from the shot's own media (`frame:` or `file:` values).
import { contentArea } from '../../lib/heading.mjs'
import { cubicBezier } from '../../lib/kit/ease.mjs'
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { enterAttrs, headingHtml, kitFiles, kitPage, surfaceHtml } from '../_shared/kit.mjs'
import { lookOf, ratioOf } from '../_shared/look.mjs'
import { esc } from '../_shared/stage.mjs'

export const MAX_ROWS = 5
export const HOUR = 60 // a notch on every bar and a mark on the axis, once an hour
export const MAX_MINUTES = 180
const FIRST_AT = 0.25 // the first row starts here; the rows after follow one sibling stagger apart
const RACE_LEAD = 0.15 // the race starts this long after the last row's picture and name come in
const WIN_PAUSE = 0.2 // the front rests on the finish line this long before it runs on
const HEADING_AT = 0.1
export const END_HOLD = 0.6 // everything has landed this long before the shot ends (QA's late-element wants 0.5)
const LEG_SEC = 0.6 // each leg of the race, when the video sets no motionStyle
const LABEL_SEC = 0.45 // the "+N min" label's own move, when the video sets no motionStyle
const LABEL_DX = -14 // the label comes in from this far left of its place
// the reveal curve the page plays (hf/_shared/kit-browser.mjs EASES.reveal), to know when the front passes a bar's end
const REVEAL = cubicBezier(0.16, 1, 0.3, 1)
// the layout, in design units
const X0 = 120
const RIGHT = 1800
const THUMB_W = 280
const THUMB_H = 157
const THUMB_MIN_H = 90
const THUMB_GAP = 40
const LINE_H = 80 // the line of name, figure and notes
const BAR_Y = 128 // the bar's centre under the row's top
const BAR_H = 16
const NOTCH = 4 // the cut in a bar at each hour
const TICK_H = 40 // the thin hour mark behind the bars
const FINISH_H = 52 // the fastest row's finish line, across each row's bar
const AXIS_GAP = 30 // from the last bar's centre to the top of the axis numbers
const GAP_MIN = 32
const GAP_MAX = 45
export const TEXT_PX = Object.freeze({ name: 40, figure: 72, unit: 36, tokens: 36, note: 32, plus: 36, plusUnit: 30, axis: 30 })
const FIGURE_GAP = 28 // before the figure; the note follows the tokens line by half of one
const SUB_GAP = 44 // before the tokens line (or the note, with no tokens)
const LABEL_GAP = 18 // between a bar's end and its "+N min"
const AXIS_H = Math.round(TEXT_PX.axis * 1.2)
const attr = v => JSON.stringify(v).replace(/"/g, '&quot;')
const r3 = v => Math.round(v * 1000) / 1000

/** The figure's text ("34"), the tokens line ("8.1M tokens", or ""), as the row draws them. */
export const figureOf = row => String(Math.round(row.minutes))
export const tokensText = row => (Number.isFinite(row.tokens) ? `${Number(row.tokens).toFixed(1)}M tokens` : '')

/** The fastest row's minutes (the finish line), and each row's "+N" (its rounded minutes less the fastest row's), null for none. */
export const fastestOf = rows => Math.min(...rows.map(r => r.minutes))
export function plusOf(rows) {
  const best = Math.round(fastestOf(rows))
  return rows.map(r => (Math.round(r.minutes) - best > 0 ? Math.round(r.minutes) - best : null))
}
const plusText = n => `+${n} min`

/** The hours that cut a bar of `minutes` (60, 120, ... under it). */
export const hoursUnder = minutes => Array.from({ length: Math.max(0, Math.ceil(minutes / HOUR) - 1) }, (_, k) => (k + 1) * HOUR)

const rowAt = (rows, i, sibling) => rows[i]?.at ?? r3(FIRST_AT + i * sibling)

/** When each row starts (its own `at`, else one sibling stagger after the row before); one per row. */
export function itemTimes(props, tokens) {
  const sibling = mergeTokens(tokens).stagger.sibling
  const rows = props.rows ?? []
  return rows.map((_, i) => rowAt(rows, i, sibling))
}

const durations = props => (Array.isArray(props.motionStyle?.durations) && props.motionStyle.durations.length ? props.motionStyle.durations : null)
/** Each leg of the race: the longest of the video's motionStyle durations, else LEG_SEC. */
export const legSec = props => (durations(props) ? Math.max(...durations(props)) : LEG_SEC)
/** The "+N min" label's move: the shortest of the video's motionStyle durations, else LABEL_SEC. */
export const labelSec = props => (durations(props) ? Math.min(...durations(props)) : LABEL_SEC)

/** The share of a reveal tween's time at which it has covered `share` of its way (the curve is monotone, so halve). */
export function revealTimeAt(share) {
  if (share <= 0) return 0
  if (share >= 1) return 1
  let lo = 0
  let hi = 1
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2
    if (REVEAL(mid) < share) lo = mid
    else hi = mid
  }
  return hi
}

/**
 * Where everything goes, in design units: { area, textX, textW, barX, px, thumbH, gap, axis, fits, rows: [{ y, h, barY, len, winLen }] }.
 * `px` is one shared scale for the card: the largest that keeps every bar and its "+N min" inside the right margin, so the
 * slowest row's bar ends just before its label. Every row is one bar on one line at any minutes. The picture is the biggest up
 * to 280 x 157 that lets every row and the axis fit under the heading; the rows sit one gap apart, the block centred.
 * `look` gives the face's width ratio for the labels.
 */
export function minuteGridLayout(props, look) {
  const rows = props.rows ?? []
  const area = contentArea(props.heading)
  const textX = X0 + THUMB_W + THUMB_GAP
  const textW = RIGHT - textX
  const barX = textX
  const ratio = ratioOf(look, 'font')
  const plus = rows.length ? plusOf(rows) : []
  const labelW = n => (n == null ? 0 : LABEL_GAP + [...`+${n}`].length * TEXT_PX.plus * ratio + 6 + 3 * TEXT_PX.plusUnit * ratio)
  const room = rows.map((r, i) => (RIGHT - barX - labelW(plus[i])) / Math.max(0.5, r.minutes))
  const px = rows.length ? Math.floor(Math.min(...room) * 1000) / 1000 : 0
  const best = rows.length ? fastestOf(rows) : 0
  const axis = rows.length > 0 && rows.some(r => r.minutes > HOUR)
  const axisRoom = axis ? BAR_Y + AXIS_GAP + AXIS_H : 0
  const rowH = h => Math.max(h, BAR_Y + BAR_H / 2)
  const total = h => rows.length * rowH(h) + GAP_MIN * Math.max(0, rows.length - 1) + (axis ? Math.max(0, axisRoom - rowH(h)) : 0)
  let thumbH = THUMB_H
  while (thumbH > THUMB_MIN_H && total(thumbH) > area.h) thumbH--
  const h = rowH(thumbH)
  const below = axis ? Math.max(0, axisRoom - h) : 0
  const gap = rows.length > 1 ? Math.max(GAP_MIN, Math.min(GAP_MAX, (area.h - rows.length * h - below) / (rows.length - 1))) : 0
  const block = rows.length * h + gap * Math.max(0, rows.length - 1) + below
  let y = area.y0 + (area.h - block) / 2
  return {
    area, textX, textW, barX, px, thumbH, gap, block, axis, fits: total(thumbH) <= area.h,
    rows: rows.map(r => {
      const out = { y: Math.round(y * 10) / 10, h, barY: Math.round((y + BAR_Y) * 10) / 10, len: r3(r.minutes * px), winLen: r3(Math.min(r.minutes, best) * px) }
      y += h + gap
      return out
    }),
  }
}

/**
 * The race: { leg, label, raceAt, winAt, runAt, rows: [{ start, end, labelEnd }] }. One shared front: the first leg takes
 * every bar from 0 to the finish line by `winAt`; after a short rest the second leg takes it from there to the slowest bar's
 * end. A row's `end` is when the front reaches its bar's end (its figure lands then, its label starts), `labelEnd` when its
 * label is in (the end, for the fastest row).
 */
export function racePlan(props, tokens) {
  const rows = props.rows ?? []
  const starts = itemTimes(props, tokens)
  const leg = legSec(props)
  const label = labelSec(props)
  const raceAt = r3((rows.length ? Math.max(...starts) : 0) + RACE_LEAD)
  const winAt = r3(raceAt + leg)
  const runAt = r3(winAt + WIN_PAUSE)
  const best = rows.length ? fastestOf(rows) : 0
  const worst = rows.length ? Math.max(...rows.map(r => r.minutes)) : 0
  const plus = rows.length ? plusOf(rows) : []
  return {
    leg, label, raceAt, winAt, runAt,
    rows: rows.map((r, i) => {
      const end = r.minutes <= best || worst <= best ? winAt : r3(runAt + leg * revealTimeAt((r.minutes - best) / (worst - best)))
      return { start: starts[i], end, labelEnd: plus[i] == null ? end : r3(end + label) }
    }),
  }
}

/** Each figure's, tokens line's and "+N min" label's own times, for QA: { text, at, group }, the instant they land, one group a row. */
export function deviceItems(props, tokens) {
  const rows = props.rows ?? []
  if (!rows.length) return []
  const plan = racePlan(props, tokens)
  const plus = plusOf(rows)
  return plan.rows.flatMap((p, i) => [
    { text: `${figureOf(rows[i] ?? {})} min`, at: p.end, group: `rows[${i}]` },
    ...(tokensText(rows[i] ?? {}) ? [{ text: tokensText(rows[i]), at: p.end, group: `rows[${i}]` }] : []),
    ...(plus[i] != null ? [{ text: plusText(plus[i]), at: p.end, group: `rows[${i}]` }] : []),
  ])
}

/** The widest a row's line of text can be at the look's face: name, figure, unit, tokens line and note, with the gaps between. */
function lineWidth(row, ratio) {
  const w = (text, px) => [...String(text)].length * px * ratio
  const sub = tokensText(row)
  return w(row.label, TEXT_PX.name) + FIGURE_GAP + w(figureOf(row), TEXT_PX.figure) + 8 + w(' min', TEXT_PX.unit)
    + (sub ? SUB_GAP + w(sub, TEXT_PX.tokens) : 0) + (row.note ? (sub ? FIGURE_GAP / 2 : SUB_GAP) + w(row.note, TEXT_PX.note) : 0)
}

/** What would not fit, as sentences (empty when everything does): a row's text line, the rows' height, the race's time. `look` gives the face's width ratio. */
export function minuteGridFitProblems(props, look) {
  const out = []
  const rows = (props.rows ?? []).filter(r => r && typeof r === 'object')
  if (!rows.length) return out
  const L = minuteGridLayout({ ...props, rows }, look)
  const ratio = ratioOf(look, 'font')
  rows.forEach((r, i) => {
    const wide = Math.ceil(lineWidth(r, ratio))
    if (wide > L.textW) out.push(`rows[${i}] needs ${wide} px for its name, figure and notes and has ${L.textW}: shorten the label or the note, or drop the tokens`)
  })
  if (!L.fits) out.push(`the rows need more height than is under the heading (${Math.round(L.area.h)} px): use fewer rows`)
  if (Number.isFinite(props.seconds)) {
    const need = Math.max(...racePlan({ ...props, rows }, props.tokens).rows.map(p => p.labelEnd)) + END_HOLD
    if (need > props.seconds) out.push(`seconds is ${props.seconds} and the race needs ${r3(need)}: lengthen the shot, or use fewer rows`)
  }
  return out
}

/** One row's bar as pieces: ink up to the finish line, the accent past it, a notch at each hour, round ends. */
function barPieces(len, winLen, px, minutes) {
  const cuts = hoursUnder(minutes).map(h => r3(h * px))
  const points = [...new Set([0, ...(winLen < len ? [winLen] : []), ...cuts, len])].sort((a, b) => a - b)
  const pieces = []
  for (let k = 0; k < points.length - 1; k++) {
    const [a, b] = [points[k], points[k + 1]]
    const x0 = cuts.includes(a) ? a + NOTCH / 2 : a
    const x1 = cuts.includes(b) ? b - NOTCH / 2 : b
    if (x1 - x0 <= 0.5) continue
    const round = [a === 0, b === len]
    const radius = `${round[0] ? BAR_H / 2 : 0}px ${round[1] ? BAR_H / 2 : 0}px ${round[1] ? BAR_H / 2 : 0}px ${round[0] ? BAR_H / 2 : 0}px`
    pieces.push({ x: r3(x0), w: r3(x1 - x0), colour: a < winLen ? 'var(--c-ink)' : 'var(--c-accent)', radius })
  }
  return pieces
}

export async function build(props, ctx) {
  const { heading, rows } = props
  lookOf(ctx.look)
  const fit = minuteGridFitProblems({ ...props, seconds: ctx.seconds }, ctx.look)
  if (fit.length) throw new Error(`MinuteGrid: ${fit.join('; ')}`)
  for (const [i, r] of rows.entries()) if (!ctx.media?.[r.frame]) throw new Error(`MinuteGrid: rows[${i}].frame "${r.frame}" is not a picture the shot carries (frame: "frame:~/film.mp4@12.5" or file: "file:~/path.png")`)
  const L = minuteGridLayout(props, ctx.look)
  const plan = racePlan({ ...props, seconds: ctx.seconds }, props.tokens)
  const plus = plusOf(rows)
  const best = fastestOf(rows)
  const winLen = r3(best * L.px)
  const worstLen = Math.max(...L.rows.map(g => g.len))
  const span = (css, inner, extra = '') => `<span style="${css}"${extra}>${inner}</span>`
  const top = L.rows[0].barY - FINISH_H / 2
  const bottom = L.rows[L.rows.length - 1].barY + FINISH_H / 2
  // the bars, drawn whole, inside two windows that open behind the one front: up to the finish line, then past it
  const bars = (from, to) => L.rows.map((g, i) => barPieces(g.len, g.winLen, L.px, rows[i].minutes)
    .filter(p => p.x < to && p.x + p.w > from)
    .map(p => `<div style="position:absolute;left:${r3(p.x - from)}px;top:${r3(g.barY - top - BAR_H / 2)}px;width:${p.w}px;height:${BAR_H}px;border-radius:${p.radius};background:${p.colour}"></div>`).join('')).join('')
  const windowAt = (from, to, at) => `<div data-tween="${attr([{ at, dur: plan.leg, ease: 'reveal', from: { width: 0 }, to: { width: r3(to - from) } }])}" style="position:absolute;left:${r3(L.barX + from)}px;top:${r3(top)}px;width:0px;height:${r3(bottom - top)}px;overflow:hidden">${bars(from, to)}</div>`
  const ticks = L.rows.flatMap((g, i) => hoursUnder(Math.max(...rows.map(r => r.minutes)) + 0.001).map(h => `<div style="position:absolute;left:${r3(L.barX + h * L.px - 1)}px;top:${r3(g.barY - TICK_H / 2)}px;width:2px;height:${TICK_H}px;background:var(--c-line)" data-fade-at="${plan.rows[i].start}"></div>`))
  const finish = L.rows.map(g => `<div style="position:absolute;left:${r3(L.barX + winLen - 1)}px;top:${r3(g.barY - FINISH_H / 2)}px;width:2px;height:${FINISH_H}px" data-fade-at="${plan.winAt}"><div style="width:100%;height:100%;background:var(--c-ink);opacity:0.55"></div></div>`)
  const last = L.rows[L.rows.length - 1]
  const axis = L.axis ? [0, ...hoursUnder(Math.max(...rows.map(r => r.minutes)) + 0.001)].map(m => `<div class="mono" style="position:absolute;left:${r3(L.barX + m * L.px)}px;top:${r3(last.barY + AXIS_GAP)}px;transform:translateX(-50%);font-size:${TEXT_PX.axis}px;line-height:${AXIS_H}px;color:var(--c-dim)" data-fade-at="${plan.rows[rows.length - 1].start}">${m}</div>`) : []
  const body = [
    headingHtml(heading, { at: HEADING_AT, look: ctx.look }),
    ...ticks,
    ...rows.flatMap((r, i) => {
      const g = L.rows[i]
      const p = plan.rows[i]
      const sub = tokensText(r)
      const landed = ` data-fade-at="${p.end}"`
      const line = [
        span(`font-size:${TEXT_PX.name}px;font-weight:600;letter-spacing:-0.015em;color:var(--c-ink)`, esc(r.label)),
        span(`margin-left:${FIGURE_GAP}px;font-size:${TEXT_PX.figure}px;font-weight:700;letter-spacing:-0.03em;font-variant-numeric:tabular-nums;color:var(--c-ink)`, `${figureOf(r)}${span(`margin-left:8px;font-size:${TEXT_PX.unit}px;font-weight:500;letter-spacing:0;color:var(--c-muted)`, 'min')}`, landed),
        sub ? span(`margin-left:${SUB_GAP}px;font-size:${TEXT_PX.tokens}px;font-weight:500;color:var(--c-muted)`, esc(sub), landed) : '',
        r.note ? span(`margin-left:${sub ? FIGURE_GAP / 2 : SUB_GAP}px;font-size:${TEXT_PX.note}px;font-weight:500;color:var(--c-dim)`, esc(r.note), landed) : '',
      ].join('')
      const label = plus[i] == null ? '' : `<div data-tween="${attr([{ at: p.end, dur: plan.label, ease: 'reveal', from: { opacity: 0, x: LABEL_DX }, to: { opacity: 1, x: 0 } }])}" style="position:absolute;left:${r3(L.barX + g.len + LABEL_GAP)}px;top:${r3(g.barY - TEXT_PX.plus * 0.6)}px;opacity:0;white-space:nowrap;line-height:${Math.round(TEXT_PX.plus * 1.2)}px;font-size:${TEXT_PX.plus}px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--c-accent)">+${plus[i]}${span(`margin-left:6px;font-size:${TEXT_PX.plusUnit}px;font-weight:500`, 'min')}</div>`
      return [
        surfaceHtml({ x: X0, y: g.y, w: Math.round((L.thumbH * THUMB_W) / THUMB_H), h: L.thumbH }, {
          level: 1, radius: 14, look: ctx.look, overflow: 'hidden', enter: { kind: 'card', at: p.start, dy: 16, scale: 0.97 },
          inner: `<img src="./${esc(r.frame)}" style="display:block;width:100%;height:100%;object-fit:cover">`,
        }),
        `<div style="position:absolute;left:${L.textX}px;top:${g.y}px;display:flex;align-items:baseline;white-space:nowrap;height:${LINE_H}px" ${enterAttrs({ kind: 'label', at: p.start, dy: 10 })}>${line}</div>`,
        label,
      ]
    }),
    windowAt(0, winLen, plan.raceAt),
    ...(worstLen > winLen ? [windowAt(winLen, worstLen, plan.runAt)] : []),
    ...finish,
    ...axis,
  ].join('')
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body }), ...(await kitFiles()) } }
}

// The Bars on HyperFrames: one card of rows, each a label and one or two horizontal bars (a column each, for example
// minutes and dollars) in the row's tool colour. Every column has one shared scale, `columns[i].max`, so cards of the
// same series (round 1 to round 4) can be drawn on the same scale by giving them the same max. Bars grow from 0 on the
// kit's ease-out, a row at a time one sibling stagger apart, and each value appears as its bar lands. Then it holds
// still. Colours are theme colours by name (a row's `tone`, a look variable), never a literal: a video that needs one
// colour per tool adds them to its theme's colors. Positions come from contentArea and the face's width ratio.
import { contentArea } from '../../lib/heading.mjs'
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { enterAttrs, headingHtml, kitFiles, kitPage, surfaceHtml } from '../_shared/kit.mjs'
import { lookOf, ratioOf } from '../_shared/look.mjs'
import { esc } from '../_shared/stage.mjs'

export const MAX_ROWS = 6
export const MAX_COLUMNS = 2
const FIRST_AT = 0.25 // the first row starts here; the rows after follow one sibling stagger apart
const BAR_SEC = 0.6 // a bar's grow: the kit's ease-out ('reveal')
const HEADING_AT = 0.1
const SAFE = 64
const CARD = { x: 160, w: 1600 }
const PAD_X = 64
const PAD_Y = 56
const GAP = 40 // between the label column and the first bar column, and between bar columns
const VALUE_GAP = 20 // between a bar's end and its value
const MAX_FONT = 40
const MAX_BAR_H = 66
const MIN_BAR = 120 // a bar column narrower than this (after its value's room) is refused
const SECOND_BAR_OPACITY = 0.55 // the second column's bars are the row's colour, dimmed: one colour, two measures
const attr = v => JSON.stringify(v).replace(/"/g, '&quot;')

/** The colour names a row's tone may take: the theme's colours (each is a look variable --c-<name>). */
export const tonesOf = theme => Object.keys(theme?.colors ?? {}).filter(k => /^[a-z][\w-]*$/i.test(k))

/** The text a value is shown as: its column's prefix, the number at `digits` decimals, then the unit after a space. */
export function valueText(value, column) {
  return `${column.prefix ?? ''}${Number(value).toFixed(column.digits ?? 0)}${column.unit ? ` ${column.unit}` : ''}`
}

const rowAt = (rows, i, sibling) => rows[i]?.at ?? Math.round((FIRST_AT + i * sibling) * 1000) / 1000

/** When each row starts (its own `at`, else one sibling stagger after the row before); one per row. */
export function itemTimes(props, tokens) {
  const sibling = mergeTokens(tokens).stagger.sibling
  const rows = props.rows ?? []
  return rows.map((_, i) => rowAt(rows, i, sibling))
}

/** Each bar's own times, for QA: { text, at, group } for every value, the instant its bar lands, one group a row. */
export function deviceItems(props, tokens) {
  const rows = props.rows ?? []
  const columns = props.columns ?? []
  return itemTimes(props, tokens).flatMap((at, i) => columns.map((c, k) => ({ text: valueText(rows[i]?.values?.[k], c), at: Math.round((at + BAR_SEC) * 1000) / 1000, group: `rows[${i}].values` })))
}

/**
 * Where everything goes, in design units: { card, size, barH, rowH, labelW, cols: [{ x, barMax, room }], rows: [{ y }] }.
 * The text size is the largest up to 40 px that the row height allows. `look` gives the face's width ratio.
 */
export function barsLayout(props, look) {
  const { heading, rows, columns } = props
  const area = contentArea(heading)
  const y0 = Math.max(area.y0, SAFE)
  const card = { x: CARD.x, y: y0, w: CARD.w, h: Math.min(area.y1, 1080 - SAFE) - y0 }
  const innerW = card.w - 2 * PAD_X
  const innerH = card.h - 2 * PAD_Y
  const rowH = innerH / rows.length
  const size = Math.min(MAX_FONT, Math.floor(rowH * 0.42))
  const ratio = ratioOf(look, 'font')
  const em = chars => Math.ceil(chars * size * ratio)
  const labelW = em(Math.max(...rows.map(r => [...String(r.label)].length)))
  // the columns share what the label leaves; after each one's value room the bars get the same length, so the scales read alike
  const rooms = columns.map((c, k) => em(Math.max(...rows.map(r => [...valueText(r.values?.[k], c)].length))) + VALUE_GAP)
  const barMax = Math.floor((innerW - labelW - GAP - GAP * (columns.length - 1) - rooms.reduce((a, b) => a + b, 0)) / columns.length)
  let x = card.x + PAD_X + labelW + GAP
  const cols = rooms.map(room => {
    const c = { x, barMax, room }
    x += barMax + room + GAP
    return c
  })
  return { card, size, barH: Math.min(MAX_BAR_H, Math.round(rowH * 0.34)), rowH, labelW, cols, rows: rows.map((_, i) => ({ y: card.y + PAD_Y + i * rowH })) }
}

/** The columns whose bars would be narrower than the smallest allowed, as sentences (empty when every column fits). */
export function barsFitProblems(props, look) {
  const { cols } = barsLayout(props, look)
  return cols.flatMap((c, k) => (c.barMax < MIN_BAR ? [`columns[${k}] has room for a bar of ${c.barMax} px at most, under the ${MIN_BAR} px a bar needs: shorten the labels or the values, or use fewer columns`] : []))
}

export async function build(props, ctx) {
  const { heading, rows, columns } = props
  const tones = tonesOf(ctx.look)
  for (const [i, r] of rows.entries()) if (r.tone !== undefined && !tones.includes(r.tone)) throw new Error(`Bars: rows[${i}].tone "${r.tone}" is one of ${tones.join(', ')}`)
  const fit = barsFitProblems(props, ctx.look)
  if (fit.length) throw new Error(`Bars: ${fit.join('; ')}`)
  lookOf(ctx.look)
  const L = barsLayout(props, ctx.look)
  const starts = itemTimes(props, props.tokens)
  const text = (css, inner, extra = '') => `<div style="position:absolute;${css};white-space:nowrap;font-size:${L.size}px;font-weight:600;line-height:${L.rowH}px;height:${L.rowH}px"${extra}>${inner}</div>`
  const body = [
    headingHtml(heading, { at: HEADING_AT, look: ctx.look }),
    surfaceHtml(L.card, { level: 2, radius: 28, hero: true, look: ctx.look, enter: { kind: 'card', at: 0.05, dy: 24, scale: 0.97 } }),
    ...rows.flatMap((r, i) => {
      const y = L.rows[i].y
      const at = starts[i]
      const colour = `var(--c-${r.tone ?? 'accent'})`
      return [
        text(`left:${L.card.x + PAD_X}px;top:${y}px;color:var(--c-ink)`, esc(r.label), ` ${enterAttrs({ kind: 'label', at, dy: 10 })}`),
        ...columns.flatMap((c, k) => {
          const len = Math.max(1, Math.round((r.values[k] / c.max) * L.cols[k].barMax))
          const barTop = y + (L.rowH - L.barH) / 2
          const grow = attr([{ at, dur: BAR_SEC, ease: 'reveal', from: { width: 0 }, to: { width: len } }])
          return [
            `<div class="bar" data-tween="${grow}" style="position:absolute;left:${L.cols[k].x}px;top:${barTop}px;width:0px;height:${L.barH}px;border-radius:10px;background:${colour}${k ? `;opacity:${SECOND_BAR_OPACITY}` : ''}"></div>`,
            text(`left:${L.cols[k].x + len + VALUE_GAP}px;top:${y}px;color:var(--c-ink)`, esc(valueText(r.values[k], c)), ` data-fade-at="${Math.round((at + BAR_SEC) * 1000) / 1000}"`),
          ]
        }),
      ]
    }),
  ].join('')
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body }), ...(await kitFiles()) } }
}

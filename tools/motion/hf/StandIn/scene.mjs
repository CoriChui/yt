// The StandIn on HyperFrames, one to one with src/StandIn.tsx: a simple drawn picture for footage that is not recorded yet.
// Its heading always reads "STAND-IN, illustration: <what>" (standin.mjs). One to six panes (a row of up to three, or two rows),
// each coming in on its own beat with its caption typed in word by word, a light that sweeps each pane again and again, and an
// optional closing line. Nothing here is footage. Pane boxes, times and sweeps come from the same helpers and numbers as the
// Remotion StandIn; pane entrances, bars and light match it frame by frame (test/hf-standin.test.mjs). The captions are in the
// look's face at weight 500; a caption or line that cannot fit is refused with a sentence. The light sweep is a loop (a hold
// that is not still): copied for parity, and noted for the owner.
import { HEADING, contentArea } from '../../lib/heading.mjs'
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { rowsOf } from '../../lib/layout.mjs'
import { MAX_PANES, paneBoxes, standInHeading } from '../../lib/standin.mjs'
import { enterAttrs, headingHtml, kitFiles, kitPage, surfaceHtml, wordsHtml } from '../_shared/kit.mjs'
import { lookOf, ratioOf } from '../_shared/look.mjs'
import { wordsOf } from './words.mjs'

const HEADING_AT = 0.1
const HEADING_STEP = 0.05
const LINE_H = 96
const SWEEP = 2.8 // seconds for one pass of the light across a pane
const WORD_STEP = 0.06
const attr = v => JSON.stringify(v).replace(/"/g, '&quot;')

const paneAt = i => 0.3 + i * 0.35
const lineAt = n => 0.3 + n * 0.35 + 0.3
const sizeOf = panes => (panes > 3 ? 44 : 56)

/** Every word's start in page order: the heading's, each pane caption's, then the closing line's. */
export function revealPlan(props, tokens) {
  const { panes, captions = [], forWhat, line } = props
  const n = paneBoxes(panes, standInHeading(forWhat), line ? LINE_H + 24 : 0).length
  const words = [...wordsOf(standInHeading(forWhat), HEADING_AT, HEADING_STEP)]
  for (let i = 0; i < n; i++) words.push(...wordsOf(captions[i] ?? '', paneAt(i) + 0.25, WORD_STEP))
  if (line) words.push(...wordsOf(line, lineAt(n), WORD_STEP))
  return { words, marks: Array.from({ length: n }, (_, i) => ({ what: 'pane', at: paneAt(i) })) }
}

/**
 * What cannot fit at the look's face, as sentences with the prop path: a heading made longer than one row, a caption taller than
 * the room between a pane's bars and its bottom, a closing line of more than two rows. Remotion draws them past their boxes.
 */
export function standInFitProblems(props, look) {
  const { panes, captions, forWhat, line } = props
  const ratio = ratioOf(look, 'font')
  const out = []
  const heading = standInHeading(forWhat)
  const most = Math.floor(1600 / (HEADING.size * (ratio + 0.08)))
  const count = [...heading].length
  if (count > most) out.push(`heading is ${count} characters and a heading fits one row at ${most} at most (${HEADING.size} px capitals across 1600 px); shorten it (the heading is "STAND-IN, illustration: <forWhat>")`)
  if (Number.isInteger(panes) && panes >= 1 && panes <= MAX_PANES && Array.isArray(captions)) {
    const boxes = paneBoxes(panes, heading, typeof line === 'string' && line ? LINE_H + 24 : 0)
    const size = sizeOf(panes)
    boxes.forEach((b, i) => {
      if (typeof captions[i] !== 'string') return
      const rows = rowsOf(captions[i], size, b.w - 5 - 72, ratio)
      const px = Math.round(rows * size * 1.2)
      const room = Math.round(b.h - 5 - 2 * 96) // the caption is centred and keeps below the two bars (80 px) and 16 px more
      if (px > room) out.push(`captions[${i}] is too long for its pane: it takes ${rows} rows (${px} px) and the pane has room for ${room} px; shorten it`)
    })
  }
  if (typeof line === 'string' && line) {
    const rows = rowsOf(line, 40, 1600, ratio)
    if (rows > 2) out.push(`line is too long: it takes ${rows} rows at 40 px and 2 fit; shorten it`)
  }
  return out
}

/** The light's tweens: it crosses the pane left to right every SWEEP seconds, from where its phase puts it at time 0. */
function sweeps(phase, dist, seconds) {
  const u0 = (((-phase / SWEEP) % 1) + 1) % 1
  const list = [{ at: 0, dur: (1 - u0) * SWEEP, ease: 'linear', from: { x: u0 * dist }, to: { x: dist } }]
  for (let t = (1 - u0) * SWEEP; t < seconds; t += SWEEP) list.push({ at: t, dur: SWEEP, ease: 'linear', from: { x: 0 }, to: { x: dist } })
  return list
}

export async function build(props, ctx) {
  const { panes, captions, forWhat, line } = props
  lookOf(ctx.look)
  const long = standInFitProblems(props, ctx.look)
  if (long.length) throw new Error(`StandIn: ${long.join('; ')}`)
  const heading = standInHeading(forWhat)
  const boxes = paneBoxes(panes, heading, line ? LINE_H + 24 : 0)
  const tint = (v, a) => `rgb(from var(${v}) r g b / ${a})`
  const out = boxes.map((b, i) => {
    const at = paneAt(i)
    const sw = b.w * 0.22
    const bar = (id, top, a, from, to) => `<div id="${id}" data-tween="${attr([{ at: at + 0.2, dur: 0.5, ease: 'out', from: { scaleX: from }, to: { scaleX: to } }])}" style="position:absolute;left:36px;right:36px;top:${top}px;height:14px;border-radius:7px;background:${tint('--c-ink', a)};transform-origin:left center"></div>`
    const inner = [
      `<div id="sweep${i}" data-tween="${attr(sweeps(at + i * 0.2, b.w * 1.44, ctx.seconds))}" style="position:absolute;top:0;bottom:0;width:${sw}px;left:${-sw}px;background:linear-gradient(90deg, ${tint('--c-accent', 0)}, ${tint('--c-accent', 0.16)}, ${tint('--c-accent', 0)})"></div>`,
      bar(`bar${i}a`, 36, 0.12, 0.35, 0.75),
      bar(`bar${i}b`, 66, 0.08, 0.2, 0.5),
      `<div class="caption" style="position:absolute;left:36px;right:36px;top:50%;transform:translateY(-50%);text-align:center;color:var(--c-ink);font-size:${sizeOf(panes)}px;line-height:1.2;font-weight:500">${wordsHtml(captions[i] ?? '', { at: at + 0.25, step: WORD_STEP })}</div>`,
    ].join('')
    return surfaceHtml(b, { level: 2, radius: 24, look: ctx.look, dashed: true, overflow: 'hidden', enter: { kind: 'card', at, dy: 26, scale: 0.97 }, attrs: `id="pane${i}"`, inner })
  }).join('')
  const closing = line ? `<div style="position:absolute;left:160px;width:1600px;bottom:43px;height:${LINE_H}px;display:flex;align-items:center;justify-content:center;color:var(--c-muted);font-size:40px;font-weight:500"><span>${wordsHtml(line, { at: lineAt(boxes.length), step: WORD_STEP })}</span></div>` : ''
  const body = headingHtml(heading, { at: HEADING_AT, look: ctx.look }) + out + closing
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body }), ...(await kitFiles()) } }
}

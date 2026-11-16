// The Card on HyperFrames: an optional heading and one or more lines, each coming in at its
// own time (timed to the voice with `at`, or one `step` apart), centred on one shaded card that spans what the heading band
// leaves. Positions come from contentArea and stack; the font ratio is the embedded
// face's. Every word reveals on the frames pinned from the old scene (test/hf-card.test.mjs). An `ownerMark` puts the
// owner's block cursor after one line (default the last), on from that line's last word.
import { contentArea } from '../../lib/heading.mjs'
import { stack } from '../../lib/layout.mjs'
import { OWNER_ROOM, ownerMarkHtml, ownerMarkOf } from '../_shared/devices.mjs'
import { headingHtml, kitFiles, kitPage, surfaceHtml, wordsHtml } from '../_shared/kit.mjs'
import { lookOf, ratioOf } from '../_shared/look.mjs'

/** the line colours a Card takes, each a look colour */
export const TONES = Object.freeze(['ink', 'dim', 'match', 'fail', 'accent'])
const STEP = 0.8 // seconds between lines without their own `at`
const HEADING_AT = 0.1
const HEADING_STEP = 0.05
const WORD_STEP = 0.06
const PAD = 80
const SAFE = 64

const lineAt = (l, i, step) => l.at ?? 0.25 + i * step

/**
 * When each word of the Card starts, in page order: the heading's words, then each line's words. The text is split on
 * single spaces, so a double space keeps its empty word. `tokens` is part of the scene contract
 * the ported scenes share; the Card's times do not depend on them.
 */
export function revealPlan(props, tokens) {
  const { heading, lines = [], step = STEP } = props
  const words = (text, at, gap) => String(text).split(' ').map((w, i) => ({ text: w, at: at + i * gap }))
  return {
    words: [
      ...(heading && String(heading).trim() ? words(heading, HEADING_AT, HEADING_STEP) : []),
      ...lines.flatMap((l, i) => words(l.text, lineAt(l, i, step), WORD_STEP)),
    ],
  }
}

/** When each line starts: its own `at`, else one step after the line before. One start per line, as the scene schedules it. */
export function itemTimes(props, tokens) {
  const { lines = [], step = STEP } = props
  return lines.map((l, i) => lineAt(l, i, step))
}

/** The 06 devices' own times, for QA: the owner's cursor, on with its line's last word ([] without one). */
export function deviceItems(props, tokens) {
  const { lines = [], step = STEP } = props
  const mark = ownerMarkOf(props.ownerMark, lines.length)
  const l = mark ? lines[mark.line] : null
  return l ? [{ text: 'owner mark', at: lastAt(l, mark.line, step) }] : []
}
/** When a line's last word starts */
const lastAt = (l, i, step) => lineAt(l, i, step) + (String(l.text).split(' ').length - 1) * WORD_STEP

export async function build(props, ctx) {
  const { heading, lines, step = STEP } = props
  const serif = Boolean(lookOf(ctx.look).serifFace) // the blue stage's accent face, when the look has one
  for (const [i, l] of lines.entries()) if (l.tone !== undefined && !TONES.includes(l.tone)) throw new Error(`Card: lines[${i}].tone "${l.tone}" is one of ${TONES.join(', ')}`)
  // the card takes everything the heading band leaves; the lines are stacked inside it
  // on the blue stage the card is white, so it keeps SAFE px off the top and bottom of the frame (the area itself runs to 43 px)
  const area = contentArea(heading)
  const y0 = Math.max(area.y0, SAFE)
  const card = { x: 160, y: y0, w: 1600, h: Math.min(area.y1, 1080 - SAFE) - y0 }
  const mark = ownerMarkOf(props.ownerMark, lines.length)
  const boxes = stack(lines.map((l, i) => (mark?.line === i ? l.text + OWNER_ROOM : l.text)), { w: card.w - 2 * PAD, h: card.h - 2 * PAD, margin: 0, grow: true, ratio: ratioOf(ctx.look, 'font') })
  const body = [
    headingHtml(heading, { at: HEADING_AT, look: ctx.look }),
    surfaceHtml(card, { level: 2, radius: 28, hero: true, look: ctx.look, enter: { kind: 'card', at: 0.05, dy: 24, scale: 0.97 } }),
    ...lines.map((l, i) => {
      // a dim line is the muted colour (a secondary line stays readable; muted is dim in a look without one);
      // with the look's serif an accent line takes it, its weight and the accent colour from the .accent class; else as part A
      const accent = l.tone === 'accent' && serif
      const style = [
        'position:absolute', `left:${card.x + PAD}px`, `width:${card.w - 2 * PAD}px`, `top:${boxes[i].y + card.y + PAD}px`, 'text-align:center',
        ...(accent ? [] : [`color:var(--c-${l.tone === 'dim' ? 'muted' : l.tone ?? 'ink'})`]), `font-size:${boxes[i].size}px`, 'line-height:1.25', ...(accent ? [] : ['font-weight:500']),
      ]
      const cursor = mark?.line === i ? ownerMarkHtml({ at: lastAt(l, i, step), blink: mark.blink, seconds: ctx.seconds }) : ''
      return `<div class="line${accent ? ' accent' : ''}" style="${style.join(';')}">${wordsHtml(l.text, { at: lineAt(l, i, step), step: WORD_STEP })}${cursor}</div>`
    }),
  ].join('')
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body }), ...(await kitFiles()) } }
}

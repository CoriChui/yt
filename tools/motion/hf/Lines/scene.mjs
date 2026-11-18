// The Lines on HyperFrames: an optional heading and one to six lines that stack one at a time,
// left aligned, each at its own moment. A line starts at its own `at`, else on the first of its words the voice says (the
// `times` prop, less the voice lead), else one `step` after the line before. Its words land on their own voice times when
// the line has no `at` and every word was heard, else they follow the line's start 0.06 s apart. Positions come from
// contentArea and stack; the font ratio is the embedded face's. Every word reveals on
// the frame pinned from the old scene (test/hf-lines.test.mjs).
//
// The 06 devices (hf/_shared/devices.mjs): a line with a `value` is a dot leader (its words, dots that race right, the
// value snapping in, in the `valueTone` colour); a line `{ fails: n }` is an F row of n fail marks, from the line's start
// 0.08 s apart, with no text and no voice words. Both are one row. An `ownerMark` puts the owner's block cursor after one
// line (default the last), on when the last thing of that line shows.
import { contentArea } from '../../lib/heading.mjs'
import { uniformStack } from '../../lib/portrait.mjs'
import { onVoice, startsFor } from '../../lib/kit/timing.mjs'
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { stack } from '../../lib/layout.mjs'
import { FAIL_ROW, FAIL_STEP, LEADER_ROW, OWNER_ROOM, failRowHtml, leaderHtml, leaderTimes, ownerMarkHtml, ownerMarkOf } from '../_shared/devices.mjs'
import { headingHtml, kitFiles, kitPage, surfaceHtml, wordsHtml } from '../_shared/kit.mjs'
import { lookOf, ratioOf } from '../_shared/look.mjs'

/** the line colours a Lines shot takes, each a look colour */
export const TONES = Object.freeze(['ink', 'dim', 'match', 'fail', 'accent'])
const STEP = 0.8 // seconds between lines without their own `at` or a heard word
const HEADING_AT = 0.1
const HEADING_STEP = 0.05
const WORD_STEP = 0.06
const LEFT = 200
const WIDTH = 1520
const PAD = 64 // the card's padding round the lines
/** whether a line is an F row ({ fails: n }) */
const isFails = l => l?.fails !== undefined
/** whether a line is a dot leader (it has a value) */
const isLeader = l => l?.value !== undefined && !isFails(l)
const SAFE = 64 // the white card keeps this far off the frame's top and bottom

/**
 * Each line's start and its words' own starts, as the scene works them out: one pass through `times` for all lines
 * in order (a line with its own `at` still uses up the voice words it matches). `starts` is undefined when the words follow
 * the line's start; else it is indexed like startsFor's words (the text split on runs of spaces), and laid on the words split
 * on single spaces.
 */
function lineTimes(props, tokens) {
  const { lines, step = STEP, times } = props
  const lead = mergeTokens(tokens).stagger.voiceLead
  let from = 0
  const out = []
  lines.forEach((l, i) => {
    // an F row says nothing: it takes no voice words and starts at its own at, else one step on, and never before one step
    // after the line above it (which may be late on the voice)
    if (isFails(l)) {
      out.push({ at: l.at ?? Math.max(0.25 + i * step, i ? out[i - 1].at + step : 0), starts: undefined })
      return
    }
    const found = startsFor(l.text, times, from)
    from = found.next
    const voice = found.starts.find(s => s !== undefined)
    const at = l.at ?? (voice !== undefined ? onVoice(voice, lead) : 0.25 + i * step)
    // a leader's label snaps in whole at its start, so only a plain line lays its words on the voice
    const starts = !isLeader(l) && l.at === undefined && found.starts.every(s => s !== undefined) ? found.starts.map(s => onVoice(s, lead)) : undefined
    out.push({ at, starts })
  })
  return out
}

/**
 * When each word of the Lines starts, in page order: the heading's words, then each line's words. The text is split on single
 * spaces, so a double space keeps its empty word. `tokens` gives the voice lead.
 */
export function revealPlan(props, tokens) {
  const { heading, lines = [] } = props
  const words = (text, at, gap, starts) => String(text).split(' ').map((w, i) => ({ text: w, at: starts?.[i] ?? at + i * gap }))
  const plan = lineTimes({ ...props, lines }, tokens)
  return {
    words: [
      ...(heading && String(heading).trim() ? words(heading, HEADING_AT, HEADING_STEP) : []),
      // an F row has no words, and a leader's label snaps in whole (deviceItems lists both)
      ...lines.flatMap((l, i) => (isFails(l) || isLeader(l) ? [] : words(l.text, plan[i].at, WORD_STEP, plan[i].starts))),
    ],
  }
}

/** When each line starts (its own `at`, else the voice, else one step on), one start per line, as the scene schedules it. */
export function itemTimes(props, tokens) {
  return lineTimes({ ...props, lines: props.lines ?? [] }, tokens).map(p => p.at)
}

/**
 * The 06 devices' own times, for QA (late-element, one-stagger): each F mark (its row's marks share a `group`), each leader
 * value snap, and the owner's cursor, as { text, at }, in page order.
 */
export function deviceItems(props, tokens) {
  const lines = props.lines ?? []
  const plan = lineTimes({ ...props, lines }, tokens)
  const mark = ownerMarkOf(props.ownerMark, lines.length)
  return lines.flatMap((l, i) => [
    ...(isFails(l) ? Array.from({ length: l.fails }, (_, k) => ({ text: 'F', at: r3(plan[i].at + k * FAIL_STEP), group: `lines[${i}].fails` })) : []),
    ...(isLeader(l) ? [{ text: String(l.value), at: leaderTimes(plan[i].at).value }] : []),
    ...(mark?.line === i ? [{ text: 'owner mark', at: shownAt(l, plan[i]) }] : []),
  ])
}
const r3 = v => Math.round(v * 1000) / 1000

/**
 * The words the scene places on the voice's own times (a line with no `at` whose every word was heard), as { text, at }, so a
 * word the voice says late counts as late (a line's first word is its start and is left out). Other words follow their line's start and are covered by `itemTimes`.
 */
export function voiceWords(props, tokens) {
  const lines = props.lines ?? []
  const plan = lineTimes({ ...props, lines }, tokens)
  // the first word starts with its line, which `itemTimes` already reports
  return lines.flatMap((l, i) => (!isFails(l) && plan[i].starts ? String(l.text).split(' ').map((w, j) => ({ text: w, at: plan[i].starts[j] ?? plan[i].at })).slice(1) : []))
}

/**
 * The text a line is laid out as: its own text; a leader's label, four dots and value as one piece that never breaks; an
 * F row's marks with a space between.
 */
const layoutText = l => (isFails(l) ? Array.from({ length: l.fails }, () => 'F').join(' ') : isLeader(l) ? `${l.text} .... ${l.value}`.replace(/\s+/g, '_') : l.text)

/**
 * Where the card and each line go: the blue stage's card SAFE px off the frame, and the stack that fills it less PAD all
 * round, set bigger when the list is short. `look` gives the face's width ratio.
 */
export function linesLayout(props, look) {
  const { heading, lines } = props
  const area = contentArea(heading)
  const y0 = Math.max(area.y0, SAFE)
  const card = { x: LEFT - PAD, y: y0, w: WIDTH + 2 * PAD, h: Math.min(area.y1, 1080 - SAFE) - y0 }
  const mark = ownerMarkOf(props.ownerMark, lines.length)
  // a line with the owner's cursor leaves room for it (on a leader, as part of its one unbreakable piece)
  const boxes = stack(lines.map((l, i) => layoutText(l) + (mark?.line === i ? (isLeader(l) ? OWNER_ROOM.replace(' ', '_') : OWNER_ROOM) : '')), { w: WIDTH, h: card.h - 2 * PAD, margin: 0, grow: true, ratio: ratioOf(look, 'font') })
  return { card, boxes }
}

/** The leader and F-row lines that would take more than one row, as sentences (empty when every one fits). */
export function oneRowProblems(props, look) {
  const { boxes } = linesLayout(props, look)
  return props.lines.flatMap((l, i) => ((isLeader(l) || isFails(l)) && boxes[i].rows > 1
    ? [`lines[${i}] has ${isFails(l) ? 'fails' : 'a value'}, so it is one row, and it does not fit one row at its size: ${isFails(l) ? 'use fewer marks' : 'shorten the label or the value'}`]
    : []))
}

/**
 * Portrait Lines (a Short), in the 1080 x 1920 design box: the card is the phone safe box; the lines (0 to 3 words, no
 * heading, no devices) are left aligned from its left edge plus portrait.look.card.padX to its right edge less the same,
 * stacked at one size capped at portrait.look.lines.maxFontPx, look.lines.gap apart, vertically centred in it.
 * Returns { card, lines: [{ x, y, w, size }] }; every number comes from `portrait` (config shorts).
 */
export function portraitLinesLayout(props, portrait, ratio) {
  const sb = portrait.safeBox
  const { card: c, lines: lk } = portrait.look
  const card = { x: sb.x0, y: sb.y0, w: sb.x1 - sb.x0, h: sb.y1 - sb.y0 }
  const x = sb.x0 + c.padX
  const w = sb.x1 - c.padX - x
  const st = uniformStack((props.lines ?? []).map((l) => String(l.text)), { w, h: card.h - 2 * c.padY, ratio, maxSize: lk.maxFontPx, gap: lk.gap })
  return { card, lines: st.items.map((it) => ({ x, y: card.y + c.padY + it.y, w, size: st.size })) }
}

export async function build(props, ctx) {
  const { heading, lines } = props
  const serif = Boolean(lookOf(ctx.look).serifFace) // the blue stage's accent face, when the look has one
  for (const [i, l] of lines.entries()) if (l.tone !== undefined && !TONES.includes(l.tone)) throw new Error(`Lines: lines[${i}].tone "${l.tone}" is one of ${TONES.join(', ')}`)
  if (props.portrait) return portraitBuild(props, ctx, serif)
  const wide = oneRowProblems(props, ctx.look)
  if (wide.length) throw new Error(`Lines: ${wide.join('; ')}`)
  // the card is a sibling before the lines, so no word fades with it
  const { card, boxes } = linesLayout(props, ctx.look)
  const plan = lineTimes(props, props.tokens)
  const mark = ownerMarkOf(props.ownerMark, lines.length)
  const cursorAfter = i => (mark?.line === i ? ownerMarkHtml({ at: shownAt(lines[i], plan[i]), blink: mark.blink, seconds: ctx.seconds }) : '')
  const body = [
    headingHtml(heading, { at: HEADING_AT, look: ctx.look }),
    surfaceHtml(card, { level: 2, radius: 28, hero: true, look: ctx.look, enter: { kind: 'card', at: 0.05, dy: 24, scale: 0.97 } }),
    ...lines.map((l, i) => {
      // with the look's serif an accent line takes it, its weight and the accent colour from the .accent class; else as part A
      const accent = l.tone === 'accent' && serif
      const style = [
        'position:absolute', `left:${LEFT}px`, `width:${WIDTH}px`, `top:${boxes[i].y + card.y + PAD}px`,
        ...(accent ? [] : [`color:var(--c-${l.tone ?? 'ink'})`]), `font-size:${boxes[i].size}px`, 'line-height:1.25', ...(accent ? [] : ['font-weight:500']),
        ...(isLeader(l) ? LEADER_ROW : isFails(l) ? FAIL_ROW : []),
      ]
      return `<div class="line${accent ? ' accent' : ''}" style="${style.join(';')}">${lineHtml(l, plan[i], cursorAfter(i))}</div>`
    }),
  ].join('')
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body }), ...(await kitFiles()) } }
}

/** When a line's last word starts, from its plan (the voice's times, else its start plus one word step a word). */
const lastWordAt = (l, p) => {
  const n = String(l.text).split(' ').length
  return p.starts?.[n - 1] ?? p.at + (n - 1) * WORD_STEP
}

/** When the last thing of a line shows: an F row's last mark, a leader's value, else its last word. */
const shownAt = (l, p) => (isFails(l) ? r3(p.at + (l.fails - 1) * FAIL_STEP) : isLeader(l) ? leaderTimes(p.at).value : lastWordAt(l, p))

/** The inside of one line: its words; a leader's label, dots and value; or an F row's marks. `after` goes at its end. */
function lineHtml(l, p, after = '') {
  if (isFails(l)) return failRowHtml(l.fails, p.at) + after
  if (isLeader(l)) return leaderHtml({ label: l.text, value: l.value, tone: l.valueTone ?? 'number', at: p.at, after })
  return wordsHtml(l.text, { at: p.at, starts: p.starts, step: WORD_STEP }) + after
}

// the portrait branch: the flat card at the safe box, the lines left aligned in it at one size, on the voice's times
async function portraitBuild(props, ctx, serif) {
  const { lines } = props
  const { card, lines: at } = portraitLinesLayout(props, props.portrait, ratioOf(ctx.look, 'font'))
  const plan = lineTimes(props, props.tokens)
  const body = [
    surfaceHtml(card, { level: 2, radius: props.portrait.look.card.radius, hero: true, look: ctx.look, enter: { kind: 'card', at: 0.05, dy: 24, scale: 0.97 } }),
    ...lines.map((l, i) => {
      const accent = l.tone === 'accent' && serif
      const style = [
        'position:absolute', `left:${at[i].x}px`, `width:${at[i].w}px`, `top:${at[i].y}px`,
        ...(accent ? [] : [`color:var(--c-${l.tone ?? 'ink'})`]), `font-size:${at[i].size}px`, 'line-height:1.25', ...(accent ? [] : ['font-weight:500']),
      ]
      return `<div class="line${accent ? ' accent' : ''}" style="${style.join(';')}">${lineHtml(l, plan[i])}</div>`
    }),
  ].join('')
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body }), ...(await kitFiles()) } }
}

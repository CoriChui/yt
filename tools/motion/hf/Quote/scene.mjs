// The Quote on HyperFrames: who said it (and when) over the words, which come in a few at a time
// and never faster than the voice could say them. After the last word the chosen phrases light up and the rest steps back
// (dim-and-mark, a designed text hold). `source` is checked, never drawn. The text is split on any run of whitespace with
// nothing empty kept. A word starts on its voice time (the `times` prop, less the voice lead)
// when it was heard, else at 0.4 + i / wps. The size comes from fitSize with the embedded face's ratio. Every word reveals,
// and every phrase lights, on the frames pinned from the old scene (test/hf-quote.test.mjs). An `ownerMark` puts the
// owner's block cursor after the closing mark, on with the last word.
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { fitSize, rowsOf } from '../../lib/layout.mjs'
import { markedRuns, markedWords, paceOf, timesOk } from '../../lib/quoteMarks.mjs'
import { OWNER_ROOM, ownerMarkHtml, ownerMarkOf } from '../_shared/devices.mjs'
import { enterAttrs, kitFiles, kitPage, surfaceHtml } from '../_shared/kit.mjs'
import { lookOf, ratioOf } from '../_shared/look.mjs'
import { esc } from '../_shared/stage.mjs'

const LIT_AFTER = 0.3
const LEFT = 200
const WIDTH = 1520
const TEXT_W = 1500
// the words' height budget: 760 before, less 32 so the card (who, gap, words, PAD all round) keeps 64 px off the frame
const TEXT_H = 728
const WHO_H = 48 // the who row: 40 px text at its normal line height
const GAP = 48 // between the who row and the words (the column's gap)
const PAD = 64
const NAME = /^[a-z][\w-]*$/i

/**
 * When each word of the Quote starts, in page order, and when its phrases light: the slower of the wps pace and the last word,
 * plus 0.3 s. paceOf holds the Quote's sums, so a wps it takes (a number in text too) gives the same times.
 * `tokens` gives the voice lead.
 */
export function revealPlan(props, tokens) {
  const { words, starts, done } = paceOf(props, mergeTokens(tokens).stagger.voiceLead)
  return { words: words.map((w, i) => ({ text: w, at: starts[i] })), litAt: done + LIT_AFTER }
}

/** When each word of the quote reveals, one start per word in page order, as the scene schedules it (the voice's times when it has them). */
export function itemTimes(props, tokens) {
  return revealPlan(props, tokens).words.map(w => w.at)
}

/**
 * The text as the layout counts it: each marked phrase is one unbreakable piece (its spaces are written `_`, which is not
 * whitespace), since the page keeps a phrase on one row. `phrases` are the pieces with their real spaces.
 */
function layoutOf(text, highlight, owner = false) {
  const words = text.split(/\s+/).filter(Boolean)
  const phrases = []
  const out = []
  let at = 0
  const runs = Array.isArray(highlight) && highlight.every(h => typeof h === 'string') ? markedRuns(words, highlight) : []
  for (const [a, b] of runs) {
    out.push(...words.slice(at, a), words.slice(a, b).join('_'))
    phrases.push(words.slice(a, b).join(' '))
    at = b
  }
  out.push(...words.slice(at))
  // the owner's cursor after the closing mark takes room on the last row
  return { layout: out.join(' ') + (owner ? OWNER_ROOM : ''), phrases }
}

/**
 * Why a quote is too long for the card, as a sentence, or null: at the 40 px floor its rows must fit TEXT_H, or the card
 * would run into the frame's 64 px margin (such a quote would overflow its frame). `look` is the shot's
 * theme: the rows are counted at its face's width (ratioOf), so Martian Mono wraps sooner than Inter. `owner`: the quote
 * carries the owner's cursor, which the layout leaves room for.
 */
export function quoteTooLong(text, mono = false, look, highlight = [], owner = false) {
  const ratio = ratioOf(look, mono ? 'mono' : 'font')
  const { layout, phrases } = layoutOf(String(text), highlight, owner)
  const wide = phrases.find(p => rowsOf(p, 40, TEXT_W, ratio) > 1)
  if (wide) return `the marked phrase "${wide}" is too long for one row at the smallest size (40 px): a marked phrase never splits across rows, so shorten it`
  const rows = rowsOf(layout, 40, TEXT_W, ratio)
  const most = Math.floor(TEXT_H / (40 * 1.35))
  return rows > most ? `text is too long for the Quote card: at the smallest size (40 px) it takes ${rows} rows and ${most} fit; shorten it or split it across two beats` : null
}

/** The 06 devices' own times, for QA: the owner's cursor, on with the last word ([] without one). */
export function deviceItems(props, tokens) {
  if (!ownerMarkOf(props.ownerMark)) return []
  return [{ text: 'owner mark', at: revealPlan(props, tokens).words.at(-1).at }]
}

export async function build(props, ctx) {
  const { text, who, time, highlight = [], tone, face, tokens } = props
  const serif = Boolean(lookOf(ctx.look).serifFace) // the blue stage's accent face, when the look has one
  const mark = ownerMarkOf(props.ownerMark)
  const long = quoteTooLong(text, face === 'mono', ctx.look, highlight, Boolean(mark))
  if (long) throw new Error(`Quote: ${long}`)
  // the tone only colours marked words, so it is checked only when there are some
  const marking = highlight.length > 0
  const colors = ctx.look?.colors ?? {}
  if (marking && tone && !(typeof tone === 'string' && NAME.test(tone) && Object.hasOwn(colors, tone))) throw new Error(`Quote: tone "${tone}" is one of ${Object.keys(colors).join(', ')}`)
  if (face && face !== 'sans' && face !== 'mono') throw new Error(`Quote: face "${face}" is "sans" or "mono"`)
  if (!timesOk(props.times)) throw new Error('Quote: times is a list of { word, at }')
  const { words, litAt } = revealPlan(props, tokens)
  if (!words.every(w => Number.isFinite(w.at)) || !Number.isFinite(litAt)) throw new Error(`Quote: wps "${props.wps}" gives a word no time: words a second, a number above 0`)
  const mono = face === 'mono'
  const marks = markedWords(words.map(w => w.text), highlight)
  const lit = tone ? `--c-${tone}` : '--h-quote'
  const ratio = ratioOf(ctx.look, mono ? 'mono' : 'font')
  // a marked phrase stays on one row: the layout counts it as one piece, and the size shrinks until the longest one fits a row
  const { layout, phrases } = layoutOf(String(text), highlight, Boolean(mark))
  let size = fitSize(layout, { w: TEXT_W, h: TEXT_H, max: 132, min: 40, lh: 1.35, ratio })
  while (size > 40 && phrases.some(p => rowsOf(p, size, TEXT_W, ratio) > 1)) size -= 2
  // the blue stage: one white card behind the column (who, gap, the words), PAD all round, centred on the frame. It is a
  // sibling before the column, so no word fades with it.
  const tall = WHO_H + GAP + rowsOf(layout, size, TEXT_W, ratio) * size * 1.35 + 2 * PAD
  const card = { x: LEFT - PAD, y: Math.round(540 - tall / 2), w: WIDTH + 2 * PAD, h: Math.round(tall) }
  const word = (w, i) => {
    // a marked word is in the italic serif from its first frame; at the lit time only its colour changes, so no row reflows
    const span = `<span class="w${marks.has(i) && serif ? ' serif' : ''}" data-at="${w.at}"${marks.has(i) ? ` data-lit-at="${litAt}" data-lit="${lit}"` : ''}>${esc(w.text)}</span>`
    // a dimmed word dims on an outer span: the reveal and the dim are two tweens, and on one opacity they would fight
    return marking && dimRest && !marks.has(i) ? `<span data-dim-at="${litAt}">${span}</span>` : span
  }
  // the 06 look keeps the whole body ink (dimRest false): only the marked phrase changes colour, at the lit time
  const dimRest = ctx.look?.dimRest !== false
  // a multi-word marked phrase is one nowrap piece, so it moves whole to the next row and never splits
  const runs = markedRuns(words.map(w => w.text), highlight).filter(([a, b]) => b - a > 1)
  const pieces = []
  for (let i = 0; i < words.length;) {
    const run = runs.find(r => r[0] === i)
    if (run) { pieces.push(`<span class="phrase" style="white-space:nowrap">${words.slice(run[0], run[1]).map((w, k) => word(w, run[0] + k)).join(' ')}</span>`); i = run[1] } else { pieces.push(word(words[i], i)); i++ }
  }
  const col = ['position:absolute', `left:${LEFT}px`, `width:${WIDTH}px`, 'top:0px', 'height:1080px', 'display:flex', 'flex-direction:column', 'justify-content:center', 'gap:48px']
  const row = ['display:flex', 'gap:36px', 'align-items:baseline', 'font-size:40px', 'color:var(--c-muted)']
  const body = [
    surfaceHtml(card, { level: 2, radius: 28, hero: true, look: ctx.look, enter: { kind: 'card', at: 0, dy: 24, scale: 0.97 } }),
    `<div class="quote" style="${col.join(';')}">`,
    `<div class="who-enter" ${enterAttrs({ kind: 'label', at: 0, dy: 10 })} style="position:relative">`,
    `<div class="who" style="${row.join(';')}">`,
    `<span style="color:var(--c-ink);font-weight:700">${esc(who)}</span>`,
    time ? `<span class="mono">${esc(time)}</span>` : '',
    '</div></div>',
    `<div class="words${mono ? ' mono' : ''}" style="font-size:${size}px;line-height:1.35;color:var(--c-ink);width:${TEXT_W}px">`,
    `<span class="mark" style="color:var(--c-dim)" data-fade-at="${words[0].at}">“</span>`,
    pieces.join(' '),
    `<span class="mark" style="color:var(--c-dim)" data-show-at="${words[words.length - 1].at}">”</span>`,
    mark ? ownerMarkHtml({ at: words[words.length - 1].at, blink: mark.blink, seconds: ctx.seconds }) : '',
    '</div></div>',
  ].join('')
  return { files: { 'index.html': kitPage(ctx, { tokens, body }), ...(await kitFiles()) } }
}

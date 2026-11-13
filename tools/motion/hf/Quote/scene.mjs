// The Quote on HyperFrames, one to one with src/Quote.tsx: who said it (and when) over the words, which come in a few at a time
// and never faster than the voice could say them. After the last word the chosen phrases light up and the rest steps back
// (dim-and-mark, a designed text hold). `source` is checked, never drawn. The text is split on any run of whitespace with
// nothing empty kept, as the Remotion Quote splits it. A word starts on its voice time (the `times` prop, less the voice lead)
// when it was heard, else at 0.4 + i / wps. The size comes from fitSize with the embedded face's ratio. Every word reveals,
// and every phrase lights, on the same frame as on Remotion (test/hf-quote.test.mjs measures both).
import { onVoice, startsFor } from '../../lib/kit/timing.mjs'
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { FONT_RATIO, fitSize } from '../../lib/layout.mjs'
import { doneAt, markedWords } from '../../lib/quoteMarks.mjs'
import { enterAttrs, kitFiles, kitPage } from '../_shared/kit.mjs'
import { esc } from '../_shared/stage.mjs'

const START = 0.4 // the first word without a voice time (as on Remotion)
const WPS = 6
const LIT_AFTER = 0.3
const LEFT = 200
const WIDTH = 1520
const TEXT_W = 1500
const NAME = /^[a-z][\w-]*$/i

const wordsOf = text => String(text).split(/\s+/).filter(Boolean)

/**
 * When each word of the Quote starts, in page order, and when its phrases light: the slower of the wps pace and the last word,
 * plus 0.3 s. Written with the Remotion Quote's own sums, so a wps it takes (a number in text too) gives the same times.
 * `tokens` gives the voice lead.
 */
export function revealPlan(props, tokens) {
  const { text, times, wps = WPS } = props
  const lead = mergeTokens(tokens).stagger.voiceLead
  const words = wordsOf(text)
  const voice = startsFor(text, times).starts
  const starts = words.map((_, i) => (voice[i] !== undefined ? onVoice(voice[i], lead) : START + i / wps))
  const litAt = Math.max(doneAt(words.length, { start: START, wps }), ...starts) + LIT_AFTER
  return { words: words.map((w, i) => ({ text: w, at: starts[i] })), litAt }
}

export async function build(props, ctx) {
  const { text, who, time, highlight = [], tone, face, tokens } = props
  // the tone only colours marked words, so it is checked only when there are some, as the Remotion Quote only reads it then
  const marking = highlight.length > 0
  const colors = ctx.look?.colors ?? {}
  if (marking && tone && !(typeof tone === 'string' && NAME.test(tone) && Object.hasOwn(colors, tone))) throw new Error(`Quote: tone "${tone}" is one of ${Object.keys(colors).join(', ')}`)
  if (face && face !== 'sans' && face !== 'mono') throw new Error(`Quote: face "${face}" is "sans" or "mono"`)
  const { words, litAt } = revealPlan(props, tokens)
  if (!words.every(w => Number.isFinite(w.at)) || !Number.isFinite(litAt)) throw new Error(`Quote: wps "${props.wps}" gives a word no time: words a second, a number above 0`)
  const mono = face === 'mono'
  const marks = markedWords(words.map(w => w.text), highlight)
  const lit = tone ? `--c-${tone}` : '--h-quote'
  const size = fitSize(text, { w: TEXT_W, h: 760, max: 132, min: 40, lh: 1.35, ratio: FONT_RATIO[mono ? 'mono' : 'sans'] })
  const word = (w, i) => {
    const span = `<span class="w" data-at="${w.at}"${marks.has(i) ? ` data-lit-at="${litAt}" data-lit="${lit}"` : ''}>${esc(w.text)}</span>`
    // a dimmed word dims on an outer span: the reveal and the dim are two tweens, and on one opacity they would fight
    return marking && !marks.has(i) ? `<span data-dim-at="${litAt}">${span}</span>` : span
  }
  const col = ['position:absolute', `left:${LEFT}px`, `width:${WIDTH}px`, 'top:0px', 'height:1080px', 'display:flex', 'flex-direction:column', 'justify-content:center', 'gap:48px']
  const row = ['display:flex', 'gap:36px', 'align-items:baseline', 'font-size:40px', 'color:var(--c-dim)']
  const body = [
    `<div class="quote" style="${col.join(';')}">`,
    `<div class="who-enter" ${enterAttrs({ kind: 'label', at: 0, dy: 10 })} style="position:relative">`,
    `<div class="who" style="${row.join(';')}">`,
    `<span style="color:var(--c-ink);font-weight:600">${esc(who)}</span>`,
    time ? `<span class="mono">${esc(time)}</span>` : '',
    '</div></div>',
    `<div class="words${mono ? ' mono' : ''}" style="font-size:${size}px;line-height:1.35;color:var(--c-ink);width:${TEXT_W}px">`,
    `<span class="mark" style="color:var(--c-dim)" data-fade-at="${words[0].at}">“</span>`,
    words.map(word).join(' '),
    `<span class="mark" style="color:var(--c-dim)" data-show-at="${words[words.length - 1].at}">”</span>`,
    '</div></div>',
  ].join('')
  return { files: { 'index.html': kitPage(ctx, { tokens, body }), ...(await kitFiles()) } }
}

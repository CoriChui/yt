// A Short's captions on HyperFrames: a transparent page as long as the Short, each word chunk centred in the kit's word
// slot (lib/captions-layout.mjs captionBoxes), in the video's own style: its face, its caption size, weight and colour
// role, the beat's emphasised word in the accent role, and a flat panel behind it only when the style's plate is "panel".
// Each cue is on from its start frame to its end frame: no fade, no motion, no glow. Rendered as ProRes 4444 with alpha
// (roughcut lib/captions.mjs shortCaptionOverlay) and laid on the timeline's caption track.
// With the text block on (shorts.style.text mode block) the cues are not drawn: the page draws the block's spoken chunks
// and its word bar instead (_shorts/block.mjs), from props.block { beats, words }, under the key phrases the Short draws.
import { blockFaces, blockMotion, blockPlan, textOf } from '../../lib/short-block.mjs'
import { captionBoxes } from '../../lib/captions-layout.mjs'
import { NO_STYLE } from '../../lib/short-style.mjs'
import { shortPage } from '../_shorts/page.mjs'
import { blockChunksHtml } from '../_shorts/block.mjs'
import { between, fr, pos, role } from '../_shorts/html.mjs'
import { esc } from '../_shared/stage.mjs'

/** The page body of the cues, in pixels of the 1080 x 1920 design box. props { cues, style, kit, spine }. */
export function captionsBody(props, ctx) {
  const { cues = [], style, kit, spine = false, typed = false } = props
  const cap = style.captions
  return cues.map((c, i) => {
    const [card, ...rows] = captionBoxes(c, style, kit, { spine, typed })
    const frames = between(Math.round(c.start * ctx.fps), Math.round(c.end * ctx.fps))
    // the words in reading order, each in its row; an accent word in the accent role
    let k = 0
    const rowHtml = rows.map((r) => {
      const n = r.text.split(' ').length
      const ws = c.words.slice(k, k + n)
      k += n
      const inner = ws.map((w) => (w.accent ? `<span style="color:${role('accent')}">${esc(w.text)}</span>` : esc(w.text))).join(' ')
      return `<div style="${pos(r.x, r.y, r.w, r.h)};line-height:${r.h}px;white-space:pre;font-size:${card.size}px;font-weight:${cap.weight};color:${role(cap.role)}">${inner}</div>`
    }).join('')
    const plate = card.plate === 'panel' ? `<div style="${pos(card.x, card.y, card.w, card.h)};background:var(--s-panel)"></div>` : ''
    return `<div id="cue${i}" style="position:absolute;left:0;top:0;display:none"${fr(frames)}>${plate}${rowHtml}</div>`
  }).join('')
}

/** The page body of the text block's chunks and bar. props { style, safe, block: { beats, words }, motionStyle }. */
export function blockBody(props, ctx) {
  const text = textOf(props.style)
  const plan = blockPlan({ beats: props.block?.beats ?? [], words: props.block?.words ?? [], text, safe: props.safe })
  return blockChunksHtml(plan, text, blockMotion(text, props.style, props.motionStyle), ctx.fps)
}

export async function build(props, ctx) {
  if (!props.style) throw new Error(NO_STYLE)
  const text = textOf(props.style)
  if (text) return { files: await shortPage(ctx, props.style, { body: blockBody(props, ctx), transparent: true, faces: blockFaces(text) }) }
  return { files: await shortPage(ctx, props.style, { body: captionsBody(props, ctx), transparent: true }) }
}

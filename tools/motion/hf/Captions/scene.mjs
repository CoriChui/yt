// A Short's captions on HyperFrames: a transparent page as long as the Short, one flat card in the panel colour per word
// chunk (lib/captions-layout.mjs captionBoxes) in the caption band, Martian Mono in the ink colour, the beat's emphasised
// word in the accent. Each cue is on from its start frame to its end frame: no fade, no motion, no glow. Rendered as
// ProRes 4444 with alpha (roughcut lib/captions.mjs shortCaptionOverlay) and laid on the timeline's caption track.
import { captionBoxes } from '../../lib/captions-layout.mjs'
import { kitFiles, kitPage } from '../_shared/kit.mjs'
import { ratioOf } from '../_shared/look.mjs'
import { esc } from '../_shared/stage.mjs'

const attr = (v) => JSON.stringify(v).replace(/"/g, '&quot;')
const pos = 'position:absolute;left:0;top:0'

/** The page body of the cues, in frame pixels of the 1080 x 1920 design box. */
export function captionsBody(props, ctx) {
  const { cues = [], look, safeBox, band, format } = props
  const fps = ctx.fps
  const ratio = ratioOf(ctx.look, 'mono')
  return cues.map((c, i) => {
    const [card, ...rows] = captionBoxes(c, look, safeBox, band, ratio, format.width)
    const on = Math.round(c.start * fps)
    const off = Math.round(c.end * fps)
    const frames = on === 0 ? [[0, { display: 'block' }], [off, { display: 'none' }]] : [[0, { display: 'none' }], [on, { display: 'block' }], [off, { display: 'none' }]]
    // the words in reading order, each in its row; an accent word in the accent colour
    let k = 0
    const rowHtml = rows.map((r) => {
      const n = r.text.split(' ').length
      const ws = c.words.slice(k, k + n)
      k += n
      const inner = ws.map((w) => (w.accent ? `<span style="color:var(--c-accent)">${esc(w.text)}</span>` : esc(w.text))).join(' ')
      return `<div class="mono" style="${pos};left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;line-height:${r.h}px;white-space:pre;font-size:${card.size}px;font-weight:${look.weight};color:var(--c-ink)">${inner}</div>`
    }).join('')
    return `<div id="cue${i}" style="${pos};display:none" data-frames="${attr(frames)}"><div style="${pos};left:${card.x}px;top:${card.y}px;width:${card.w}px;height:${card.h}px;border-radius:${look.radius}px;background:var(--c-panel)"></div>${rowHtml}</div>`
  }).join('')
}

export async function build(props, ctx) {
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body: captionsBody(props, ctx), transparent: true }), ...(await kitFiles()) } }
}

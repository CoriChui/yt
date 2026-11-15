// The Doodle on HyperFrames, one to one with src/Doodle.tsx: one picture card (a png with its own border) coming in as a
// card over the one backdrop, holding, then leaving on an ease-in slide off the right edge or a plain fade. With no `hold` the
// card leaves as the shot ends. An exit Remotion does not know keeps the card up. A heading is optional. Where the card sits
// and how it is fitted under a tall heading come from the same helpers as the Remotion Doodle; the card's drop shadow is drawn
// only when the look has a shadow colour (the 06 stage is flat). There is no text in the card, so no hand face is used.
// The card and heading times match the Remotion Doodle frame by frame (test/hf-doodle.test.mjs).
import { doodleExtent, fitToArea } from '../../lib/heading.mjs'
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { exitStart } from '../../lib/popMotion.mjs'
import { enterAttrs, headingHtml, kitFiles, kitPage } from '../_shared/kit.mjs'
import { lookOf } from '../_shared/look.mjs'
import { esc } from '../_shared/stage.mjs'

const HEADING_AT = 0.1
const HEADING_STEP = 0.05
const AFTER = 1e-6
const SLIDE_PX = 2400 // how far the slide goes, as in the Remotion scene
const attr = v => JSON.stringify(v).replace(/"/g, '&quot;')

/** The exit as { kind, at, sec }: when it starts and how long it takes, in seconds of the shot. */
function exitOf(props, tokens) {
  const tok = mergeTokens(tokens)
  const p = { exit: 'slide-right', ...props.pop }
  const fade = p.exit === 'fade'
  const sec = fade ? tok.fade.card : tok.dur.wipe + 0.1
  return { p, kind: fade ? 'fade' : p.exit === 'slide-right' ? 'slide' : 'stay', at: exitStart(p, props.seconds, sec), sec, tok }
}

/** The heading words in page order, and the marks: when the card enters and when it starts to leave. */
export function revealPlan(props, tokens) {
  const { heading, pop } = props
  const words = heading && String(heading).trim() ? String(heading).split(' ').map((w, i) => ({ text: w, at: HEADING_AT + i * HEADING_STEP })) : []
  return { words, marks: [{ what: 'card', at: pop.at }, { what: 'exit', at: exitOf(props, tokens).at }] }
}

export async function build(props, ctx) {
  const { heading, pop } = props
  const look = lookOf(ctx.look)
  if (!ctx.media?.[pop.image]) throw new Error(`Doodle: pop.image "${pop.image}" is not a picture the shot carries (pop.image: "file:~/path.png")`)
  const ex = exitOf({ ...props, seconds: ctx.seconds }, props.tokens)
  const tween = ex.kind === 'slide'
    ? [{ at: ex.at, dur: ex.sec, ease: 'wipe', from: { x: 0 }, to: { x: SLIDE_PX } }]
    : ex.kind === 'fade' ? [{ at: ex.at, dur: ex.sec, ease: 'linear', from: { opacity: 1 }, to: { opacity: 0 } }]
      // an exit Remotion does not know does not move the card, and Remotion drops it a second after the exit time
      : [{ at: ex.at + 1 + AFTER, set: { opacity: 0 } }]
  const shadow = look.shadow ? `;filter:drop-shadow(0 34px 44px rgb(from var(--shadow) r g b / 0.7)) drop-shadow(0 6px 10px rgb(from var(--shadow) r g b / 0.5))` : ''
  const img = `<img src="./${esc(pop.image)}" style="position:absolute;left:${pop.x * 1920}px;top:${pop.y * 1080}px;height:${pop.h * 1080}px;transform:translate(-50%, -50%) rotate(${pop.tilt}deg)${shadow}">`
  const box = 'position:absolute;left:0;top:0;width:1920px;height:1080px'
  const card = `<div id="exit" style="${box}"${tween ? ` data-tween="${attr(tween)}"` : ''}><div id="enter" ${enterAttrs({ kind: 'card', at: pop.at, dy: 30, scale: 0.94 })} style="${box};transform-origin:50% 50%">${img}</div></div>`
  const { s, ty } = fitToArea(doodleExtent(pop), heading)
  const fitted = s === 1 && ty === 0 ? card : `<div style="position:absolute;inset:0;transform-origin:960px 0px;transform:translateY(${ty}px) scale(${s})">${card}</div>`
  const body = fitted + headingHtml(heading, { at: HEADING_AT, look: ctx.look })
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body }), ...(await kitFiles()) } }
}

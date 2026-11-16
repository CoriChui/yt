// The Stack on HyperFrames: two real recordings of one moment, one above the other on the one backdrop, a thin rule in the
// line colour between them (a Short's stack frame, yt cut focus). The top panel is the result and plays its own sound; the
// bottom panel is the process, muted. Each panel is the Focus shot's layers (hf/Focus/scene.mjs focusLayers) clipped to its
// box, so covers, blurs and spotlights work as in any Focus shot. Flat: no glow, no grain, no shadow.
import { focusLayers } from '../Focus/scene.mjs'
import { kitFiles, kitPage } from '../_shared/kit.mjs'

const pos = 'position:absolute;left:0;top:0'

/** The two panel boxes and the rule, in frame pixels, from the rule's place: { top, rule, bottom }. */
export function stackBoxes(format, rule) {
  const W = format.width
  const H = format.height
  return {
    top: { x: 0, y: 0, w: W, h: rule.y },
    rule,
    bottom: { x: 0, y: rule.y + rule.h, w: W, h: H - rule.y - rule.h },
  }
}

export async function build(props, ctx) {
  const { format, rule } = props
  const W = format.width
  const H = format.height
  const b = stackBoxes(format, rule)
  const seconds = props.seconds ?? ctx.seconds
  const top = focusLayers({ ...props.top, format, seconds }, ctx, { prefix: 'top-', box: b.top, track: 0 })
  const bottom = focusLayers({ ...props.bottom, mute: true, format, seconds }, ctx, { prefix: 'bottom-', box: b.bottom, track: 1 })
  const line = `<div id="rule" style="${pos};left:0px;top:${rule.y}px;width:${W}px;height:${rule.h}px;background:var(--c-line)"></div>`
  const layers = `<div id="frame" style="${pos};width:${W}px;height:${H}px;overflow:hidden;transform-origin:0 0;transform:scale(${ctx.width / W})">${top.html}${line}${bottom.html}</div>`
  return {
    files: { 'index.html': kitPage(ctx, { tokens: { ...props.tokens, grain: 0 }, layers, css: `${top.css}${bottom.css}` }), ...(await kitFiles()) },
    ...(top.sound ? { sound: top.sound } : {}),
  }
}

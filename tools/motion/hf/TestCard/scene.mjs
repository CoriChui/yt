// A tiny HyperFrames scene for the render tests: the look's backdrop, a heading in the look's accent colour that
// fades in, and an optional picture in the middle. Props: heading (text), image (a picture, "file:~/x.png").
import { esc, page, vendor } from '../_shared/stage.mjs'

export function build(props, ctx) {
  const c = ctx.look?.colors ?? {}
  const u = ctx.height / 100 // a hundredth of the frame height, so the layout is the same at every size
  const css = `#h{position:absolute;left:0;right:0;top:${12 * u}px;text-align:center;font:600 ${9 * u}px ${ctx.look?.font ?? 'sans-serif'};color:${c.accent ?? '#3cbcfc'};opacity:0}
#pic{position:absolute;left:25%;top:30%;width:50%;height:50%;object-fit:contain}`
  const body = `<div id="h">${esc(props.heading)}</div>${props.image ? `<img id="pic" src="./${esc(props.image)}">` : ''}`
  const script = `tl.to('#h', { opacity: 1, y: ${-2 * u}, duration: ${Math.min(0.3, ctx.seconds / 2)}, ease: 'power2.out' }, 0);`
  return { files: { 'index.html': page(ctx, { css, body, script }), ...vendor() } }
}

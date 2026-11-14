// The stage every HyperFrames scene stands on: the page around a composition at the frame's size and length, the
// backdrop from the look, and the timeline library copied into the project. A scene returns
// { files: { 'index.html': page(ctx, { css, body, script }), ...vendor() } }.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { backdropOf } from '../../lib/backdrop.mjs'

const require = createRequire(import.meta.url)

/** Text made safe to put inside HTML. */
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** The library files the page loads, as project files (the pinned GSAP). */
export const vendor = () => ({ 'vendor/gsap.min.js': fs.readFileSync(require.resolve('gsap/dist/gsap.min.js')) })

/**
 * CSS for the backdrop: the look's centre colour fading out to its edge colour (defaults from lib/backdrop.mjs). The blue
 * stage adds a lit spot and a middle stop (backdrop.lit and mid): lit, centre, mid, edge.
 */
export function backdropCss(look) {
  const b = backdropOf(look?.backdrop)
  const at = `ellipse at 50% ${Math.round(b.cy * 100)}%`
  if (b.lit && b.mid) return `background:radial-gradient(${at}, ${b.lit} 0%, ${b.centre} 30%, ${b.mid} 62%, ${b.edge} 100%)`
  return `background:radial-gradient(${at}, ${b.centre} 0%, ${b.edge} 100%)`
}

/**
 * The index.html of a composition. The root takes the frame's width, height, fps and length from ctx, so the render
 * is the profile's size. `head` goes in the head after the timeline library (more script tags: three.js, the 3D
 * stage), `css` styles the page, `body` is the HTML inside the root, `script` adds tweens to `tl`, a paused GSAP
 * timeline that always spans the whole shot. `backdrop` is a CSS background that replaces the root's; the page behind
 * the root is the backdrop's edge colour.
 */
export function page(ctx, { head = '', css = '', body = '', script = '', backdrop } = {}) {
  const { width: w, height: h, fps, seconds } = ctx
  const edge = backdropOf(ctx.look?.backdrop).edge
  return `<!doctype html>
<html><head><meta charset="utf-8"><script src="./vendor/gsap.min.js"></script>${head}
<style>html,body{margin:0;background:${edge}}#root{position:relative;overflow:hidden;width:${w}px;height:${h}px;${backdrop ? `background:${backdrop}` : backdropCss(ctx.look)}}${css}</style></head>
<body><div id="root" data-composition-id="root" data-width="${w}" data-height="${h}" data-start="0" data-duration="${seconds}" data-fps="${fps}">${body}</div>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
${script}
tl.set({}, {}, ${seconds});
window.__timelines['root'] = tl;
</script></body></html>
`
}

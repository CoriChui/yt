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

/** Local GSAP MorphSVG plugin, added only to scenes that use it. */
export const morphVendor = () => ({ 'vendor/MorphSVGPlugin.min.js': fs.readFileSync(require.resolve('gsap/dist/MorphSVGPlugin.min.js')) })
export const morphHead = '<script src="./vendor/MorphSVGPlugin.min.js"></script>'

/**
 * CSS for the backdrop: the look's centre colour fading out to its edge colour (defaults from lib/backdrop.mjs). A flat
 * stage is a look whose centre and edge are the same colour.
 */
export function backdropCss(look) {
  const b = backdropOf(look?.backdrop)
  return `background:radial-gradient(ellipse at 50% ${Math.round(b.cy * 100)}%, ${b.centre} 0%, ${b.edge} 100%)`
}

/**
 * The index.html of a composition. The root takes the frame's width, height, fps and length from ctx, so the render
 * is the profile's size. `head` goes in the head after the timeline library (more script tags: three.js, the 3D
 * stage), `css` styles the page, `body` is the HTML inside the root, `script` adds tweens to `tl`, a paused GSAP
 * timeline that always spans the whole shot. `backdrop` is a CSS background that replaces the root's; the page behind
 * the root is the backdrop's edge colour.
 */
export function page(ctx, { head = '', css = '', body = '', script = '', backdrop, transparent = false } = {}) {
  const { width: w, height: h, fps, seconds } = ctx
  const edge = backdropOf(ctx.look?.backdrop).edge
  // a transparent page (an overlay rendered with alpha, such as a Short's captions) has no backdrop at all
  const pageBg = transparent ? 'transparent' : edge
  const rootBg = transparent ? 'background:transparent' : backdrop ? `background:${backdrop}` : backdropCss(ctx.look)
  return `<!doctype html>
<html><head><meta charset="utf-8"><script src="./vendor/gsap.min.js"></script>${head}
<style>html,body{margin:0;background:${pageBg}}#root{position:relative;overflow:hidden;width:${w}px;height:${h}px;${rootBg}}${css}</style></head>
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

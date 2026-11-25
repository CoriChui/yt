// The page a Short scene renders on: the 1080x1920 design box scaled to the render size, the video's style as CSS
// variables, only the style's own face declared (a Short never falls back to a system face), and the kit's data-frames
// schedule. A transparent page (the captions overlay) has no backdrop. Every look value comes from the style.
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { styleCss } from '../../lib/short-style.mjs'
import { fontCss } from '../_shared/fonts.mjs'
import { kitFiles } from '../_shared/kit.mjs'
import { page } from '../_shared/stage.mjs'
import { H, W, pos } from './html.mjs'

const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c')

/**
 * { 'index.html', ...the kit's vendor files }: body is drawn in design pixels. faces: more embedded faces the body draws
 * with ([{ family, weight }], the text block's), declared and waited for like the style's own.
 */
export async function shortPage(ctx, style, { body, transparent = false, faces = [] }) {
  const face = style.face
  const scale = ctx.width / W
  const extra = faces.filter((f) => f.family !== face.family)
  const families = [face.family, ...extra.map((f) => f.family)]
  const faceCss = fontCss().split('\n').filter((l) => families.some((f) => l.includes(`font-family:'${f}'`))).join('\n')
  const css = [faceCss, styleCss(style), `#root{font-family:'${face.family}'}`].join('\n')
  const script = `
{
window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.fonts = document.fonts.load(${json(`${face.weight} 1em "${face.family}"`)}).then(list => {
  if (!list.length) throw new Error('the embedded face ${face.family.replace(/'/g, '')} did not load: a Short never falls back to a system face');
})${extra.map((f) => `.then(() => document.fonts.load(${json(`${f.weight} 1em "${f.family}"`)})).then(list => {
  if (!list.length) throw new Error('the embedded face ${f.family.replace(/'/g, '')} did not load: a Short never falls back to a system face');
})`).join('')};
YtKit.schedule(tl, document.getElementById('root'), ${json(mergeTokens({ grain: 0 }))}, { fps: ${ctx.fps}, seconds: ${ctx.seconds} });
YtKit.clips(document.getElementById('root'));
}`
  const b = style.backdrop
  const html = page({ ...ctx, look: { backdrop: { centre: b.centre, edge: b.edge } } }, {
    head: '<script src="./vendor/yt-kit.js"></script>',
    css,
    body: `<div style="${pos(0, 0, W, H)};transform:scale(${scale});transform-origin:0 0">${body}</div>`,
    script,
    transparent,
    backdrop: `radial-gradient(ellipse at 50% 40%, ${b.centre} 0%, ${b.edge} 100%)`,
  })
  return { 'index.html': html, ...(await kitFiles()) }
}

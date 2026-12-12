// The shared stage of the HyperFrames kit scenes, the node side. It writes plain HTML: the page (embedded faces, the
// look as CSS variables, the one backdrop, the 1920 x 1080 design box scaled to the frame, grain), and the pieces a
// scene puts in the design box (words, the heading, a shaded surface, entrances). Positions come from the same geometry
// helpers as the scenes use; every start time is a data-* attribute that kit-browser.mjs turns into a tween.
//
// The look upgrade lives in surfaceHtml: depth by shading only, from one light direction (DEPTH in look.mjs), every
// colour a look variable. A surface stays exactly at the box it is given; nothing drifts while it holds.
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

import { backdropCss, edgeCss, gridStyle } from '../../lib/backdrop.mjs'
import { HEADING, headingBox, headingFit } from '../../lib/heading.mjs'
import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { fontCss, fontFiles } from './fonts.mjs'
import { KIND_EASE } from './kit-browser.mjs'
import { rulesHtml } from './devices.mjs'
import { DEPTH, cssVars, lookOf, ratioOf } from './look.mjs'
import { esc, page, vendor } from './stage.mjs'

export const DESIGN = Object.freeze({ w: 1920, h: 1080 })
// a portrait frame (a Short) lays its scene out in a 1080 x 1920 box, in the frame pixels of the final render
export const DESIGN_PORTRAIT = Object.freeze({ w: 1080, h: 1920 })

/** The design box of a frame: the portrait box when it is taller than wide, else the 1920 x 1080 one. */
export const designOf = ({ width, height }) => (height > width ? DESIGN_PORTRAIT : DESIGN)

// the browser script; the render key follows this reference into lib/
const BROWSER = new URL('./kit-browser.mjs', import.meta.url)

let bundle = null // one bundle a process; the same sources always give the same bytes

/** The files every kit page ships: GSAP, the embedded faces and the kit script (vendor/yt-kit.js, window.YtKit). */
export async function kitFiles() {
  bundle ??= Buffer.from((await build({
    entryPoints: [fileURLToPath(BROWSER)],
    bundle: true, format: 'iife', minify: true, platform: 'browser', target: 'es2022', write: false, logLevel: 'silent',
  })).outputFiles[0].contents)
  return { ...vendor(), ...fontFiles(), 'vendor/yt-kit.js': bundle }
}

// the grain tile (seed 3): grey noise, laid over the frame in overlay at tokens.grain
const GRAIN_TILE = `url("data:image/svg+xml;utf8,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' seed='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='256' height='256' filter='url(#n)'/></svg>")}")`

/** `;font-stretch:112.5%` for a face the look always draws at one width (Martian Mono), else nothing */
const stretchOf = f => (f.useStretch ? `;font-stretch:${f.useStretch}%` : '')

const json = v => JSON.stringify(v).replace(/</g, '\\u003c')

/**
 * The index.html of a kit scene. `body` is HTML in 1920 x 1080 design units; `css` and `script` are the scene's own.
 * The design box sits at the frame centre, scaled by min(w / 1920, h / 1080) about its centre, so draft, 1080p and final
 * get the same box at another scale. The page draws with the look's faces only, and the render waits for both faces
 * (it fails when one does not load), and every <img> of the page. `layers` is HTML in frame pixels, under the design box (a
 * picture that fills any frame). With `ctx.rules` true (a section's first shot, lib/shots.mjs) the section rules print over
 * everything in the design box. Throws the look's own sentence when the look is wrong.
 */
export function kitPage(ctx, { tokens, body = '', css = '', script = '', layers = '', transparent = false } = {}) {
  const look = lookOf(ctx.look)
  // a transparent page draws no backdrop, grid or grain: only what the scene puts on it
  const tok = transparent ? { ...mergeTokens(tokens), grain: 0 } : mergeTokens(tokens)
  const { width: w, height: h, fps, seconds } = ctx
  const D = designOf({ width: w, height: h })
  const s = Math.min(w / D.w, h / D.h)
  const b = look.backdrop
  const grid = transparent ? null : gridStyle(b)
  const faces = [look.face.family, look.monoFace.family]
  const style = [
    fontCss(),
    cssVars(look),
    `#root{font-family:'${look.face.family}'${stretchOf(look.face)}}`,
    `.mono{font-family:'${look.monoFace.family}'${stretchOf(look.monoFace)}}`,
    grid ? `#grid{position:absolute;inset:0;background-image:${grid.backgroundImage};background-size:${grid.backgroundSize}}` : '',
    `#design{position:absolute;left:${(w - D.w) / 2}px;top:${(h - D.h) / 2}px;width:${D.w}px;height:${D.h}px;transform:scale(${s});transform-origin:50% 50%}`,
    '.w{display:inline-block}',
    // the blue stage's accent: one emphasised word or line in the italic serif, only when the look has one (else as part A)
    look.serifFace ? '.accent{font-family:var(--serif);font-style:italic;font-weight:400;color:var(--c-accent)}' : '',
    look.serifFace ? '.serif{font-family:var(--serif);font-style:italic;font-weight:400}' : '',
    '[data-show-at]{opacity:0}',
    tok.grain > 0 ? `#grain{position:absolute;inset:0;background-image:${GRAIN_TILE};background-size:256px 256px;mix-blend-mode:overlay;opacity:${tok.grain};pointer-events:none}` : '',
    css,
  ].filter(Boolean).join('\n')
  const html = `${grid ? '<div id="grid"></div>' : ''}${layers}<div id="design" data-s="${s}">${body}${ctx.rules === true ? rulesHtml(seconds, ctx.motionStyle) : ''}</div>${tok.grain > 0 ? '<div id="grain"></div>' : ''}`
  // the kit's lines sit in their own block, so the scene script below may use any name
  const kit = `
{
window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.fonts = Promise.all(${json(faces)}.map(f => {
  const no = why => new Error('the embedded face ' + f + ' did not load (' + why + '): a kit page never falls back to a system face');
  return document.fonts.load('1em "' + f + '"').then(list => {
    if (!list.length || !document.fonts.check('1em "' + f + '"')) throw no('no face of that name');
  }, e => { throw no(e && e.message); });
}));
const __ytTokens = ${json(tok)};
YtKit.schedule(tl, document.getElementById('root'), __ytTokens, { fps: ${fps}, seconds: ${seconds} });
window.__hf.buildReady.images = Promise.all(Array.from(document.images).map(i => i.decode().catch(() => { throw new Error('the picture ' + i.getAttribute('src') + ' did not load'); })));
YtKit.clips(document.getElementById('root'));
}
${script}`
  return page(ctx, { head: '<script src="./vendor/yt-kit.js"></script>', css: style, body: html, script: kit, backdrop: `${backdropCss(b)} ${edgeCss(b)}`, transparent })
}

/**
 * Words that arrive one after another,: the text split on single spaces, one span a word, word i
 * starting at `starts[i]`, else at `at + i * step`. Text is escaped, so it shows as typed.
 */
export function wordsHtml(text, { at = 0, starts, step = 0.07 } = {}) {
  return String(text).split(' ').map((w, i) => `<span class="w" data-at="${starts?.[i] ?? at + i * step}">${esc(w)}</span>`).join(' ')
}

/** The entrance attributes kit-browser.mjs reads: a kind of move, its start, and where it comes from. */
export function enterAttrs({ kind = 'card', at, dx = 0, dy = 30, scale = 1 } = {}) {
  if (!(kind in KIND_EASE)) throw new Error(`enter kind "${kind}": one of ${Object.keys(KIND_EASE).join(', ')}`)
  if (!Number.isFinite(at)) throw new Error(`enter at ${at}: a time in seconds`)
  return `data-enter="${kind}" data-at="${at}" data-dx="${dx}" data-dy="${dy}" data-scale="${scale}"`
}

// ---- light and shade (DEPTH in look.mjs) ----
const U = DESIGN.h / 100 // DEPTH lengths are hundredths of the frame height
const r2 = v => Math.round(v * 100) / 100
const toLight = (() => {
  const { x, y } = DEPTH.light
  const n = Math.hypot(x, y)
  return { x: x / n, y: y / n }
})()
/** a shift of `d` px away from the light: where a shadow falls */
const cast = d => [r2(-toLight.x * d), r2(-toLight.y * d)]
/** a look colour at a strength, still read from the look */
const tint = (v, a) => `rgb(from var(${v}) r g b / ${Math.round(a * 1000) / 1000})`
// the gradient angle that runs from the lit side to the far side (CSS: 0deg points up, 90deg right)
const SHADE_DEG = r2((Math.atan2(-toLight.x, toLight.y) * 180) / Math.PI)
const LIT_AT = `${r2(50 + toLight.x * 50)}% ${r2(50 + toLight.y * 50)}%`

/**
 * One surface at exactly `box` (design units). With a light, glow and shadow in the look it is shaded: the light colour
 * pools on the side toward the light, the edges that face it carry a hairline highlight, and soft shadows in --shadow fall
 * away from it. `level` 1 to 3 lifts it higher (more sheen, longer shadows). `hero` adds a faint glow in --glow behind
 * it: one hero a shot. Pass the shot's `look`: a look with no light, shadow or glow (the 06 stage) gets a flat fill, with
 * each of those parts left out on its own; no `look` is the shaded surface. `layer` 1 is --c-panel, 2 the second layer
 * --c-panel-hi (flat only; a shaded surface is always the panel). `enter` takes enterAttrs' options; it scales about the
 * design-box centre.
 */
export function surfaceHtml(box, { level = 2, radius = 20, hero = false, layer = 1, look, enter, inner = '', attrs = '', cls = '', dashed = false, overflow, extraStyle = [] } = {}) {
  const lv = DEPTH.levels[level - 1]
  if (![1, 2, 3].includes(level) || !lv) throw new Error(`surface level ${level}: 1, 2 or 3`)
  if (![1, 2].includes(layer)) throw new Error(`surface layer ${layer}: 1 or 2`)
  const on = k => (look ? Boolean(look[k]) : true)
  const [rx, ry] = cast(DEPTH.rim.px)
  const shadows = [
    ...(on('light') ? [`inset ${rx}px ${ry}px 0 ${tint('--light', DEPTH.rim.alpha)}`, `inset 0 0 0 1px ${tint('--light', DEPTH.edge)}`] : []),
    ...(on('shadow') ? DEPTH.layers.map(l => {
      const [dx, dy] = cast(l.dy * U * lv.lift)
      return `${dx}px ${dy}px ${r2(l.blur * U * lv.lift)}px ${tint('--shadow', l.alpha)}`
    }) : []),
    ...(hero && on('glow') ? [`0px 0px ${r2(DEPTH.glow.blur * U)}px ${r2(DEPTH.glow.spread * U)}px ${tint('--glow', DEPTH.glow.alpha)}`] : []),
  ]
  const fill = layer === 2 ? 'var(--c-panel-hi)' : 'var(--c-panel)'
  const background = on('light') ? [
    `radial-gradient(ellipse 90% 75% at ${LIT_AT}, ${tint('--light', lv.sheen)}, transparent 70%)`,
    `linear-gradient(${SHADE_DEG}deg, ${tint('--light', lv.sheen * 0.6)}, transparent 55%)`,
    'linear-gradient(180deg, var(--c-panel), var(--panel-fade))',
  ].join(', ') : fill
  // a dashed surface is a stand-in's pane: an accent dashed edge over a faint accent fill (no shading)
  const fillAll = dashed ? tint('--c-accent', 0.1) : background
  const style = [
    'position:absolute', `left:${box.x}px`, `top:${box.y}px`, `width:${box.w}px`, `height:${box.h}px`, 'box-sizing:border-box',
    `border-radius:${radius}px`, `background:${fillAll}`, ...(dashed ? ['border:2.5px dashed var(--c-accent)'] : []), ...(overflow ? [`overflow:${overflow}`] : []), ...(shadows.length ? [`box-shadow:${shadows.join(', ')}`] : []), ...extraStyle,
    ...(enter ? [`transform-origin:${DESIGN.w / 2 - box.x}px ${DESIGN.h / 2 - box.y}px`] : []),
  ]
  return `<div class="surface${cls ? ` ${cls}` : ''}"${enter ? ` ${enterAttrs(enter)}` : ''}${attrs ? ` ${attrs}` : ''} style="${style.join(';')}">${inner}</div>`
}

/**
 * The heading band (a text shadow only when the look has a shadow colour): small tracked capitals centred between 160 and 1760 at HEADING.top (shrunk to one row when long, see headingFit), coming
 * in as a label (a short rise, blur to sharp) with its words from `at`, 0.05 apart. Empty for no heading or a blank one.
 */
export function headingHtml(heading, { at = 0.1, look } = {}) {
  if (!headingBox(heading)) return ''
  const [dx, dy] = cast(2)
  const shade = look ? Boolean(look.shadow) : true
  // a heading longer than one row at HEADING.size shrinks to fit one row (down to 75 percent; a shot below that is refused earlier)
  const size = headingFit(heading, ratioOf(look, 'font')).size
  const style = [
    'position:absolute', 'left:160px', 'width:1600px', `top:${HEADING.top}px`, 'text-align:center', 'color:var(--on-stage)',
    `font-size:${size}px`, `line-height:${HEADING.line}`, 'letter-spacing:0.08em', 'text-transform:uppercase',
    ...(shade ? [`text-shadow:${dx}px ${dy}px 12px ${tint('--shadow', 0.5)}`] : []), 'pointer-events:none',
  ]
  return `<div class="heading" ${enterAttrs({ kind: 'label', at, dy: 10 })} style="${style.join(';')}">${wordsHtml(heading, { at, step: 0.05 })}</div>`
}

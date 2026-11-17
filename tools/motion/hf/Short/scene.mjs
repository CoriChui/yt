// The Short: one page for a whole Short, drawn with the kit pieces in the video's own style (Ruling 28). Each beat is a
// layer shown from its start to its end on the Short timeline (props.timing); its footage is a hero panel cut from the
// beat's vertical render, and its designed parts are the pieces its props name. It renders once, and the timeline plays
// it beat by beat (one clip a beat, from the beat's start). Every look value comes from props.style as var(--s-<role>).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { mergeTokens } from '../../lib/kit/tokens.mjs'
import { heroBox, heroFilter } from '../../lib/short-hero.mjs'
import { NO_STYLE, styleCss } from '../../lib/short-style.mjs'
import { frameOf } from '../../lib/short-time.mjs'
import { clipInfo, pictureInfo } from '../_shared/clip.mjs'
import { fontCss } from '../_shared/fonts.mjs'
import { kitFiles } from '../_shared/kit.mjs'
import { page } from '../_shared/stage.mjs'
import { counterHtml } from '../_shorts/counter.mjs'
import { depthAttrs } from '../_shorts/depth.mjs'
import { heroHtml } from '../_shorts/hero.mjs'
import { between, fr, pos, W, H } from '../_shorts/html.mjs'
import { spineHtml } from '../_shorts/spine.mjs'
import { standInHtml } from '../_shorts/standin.mjs'
import { typeHtml } from '../_shorts/type.mjs'

const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c')
const even = (v) => Math.max(2, 2 * Math.round(v / 2))
const heroSpec = (h) => (typeof h === 'string' ? { box: h } : { box: 'full', ...(h ?? {}) })

export async function build(props, ctx) {
  const { style } = props
  if (!style) throw new Error(NO_STYLE)
  const fps = ctx.fps
  // what each beat draws, refused before any frame is cut
  const plan = props.timing.map(({ beat, start, dur }) => {
    const spec = props.beats?.[beat] ?? {}
    const footage = props.heroes?.[beat] !== undefined
    if (spec.hero !== undefined && !footage) throw new Error(`beat ${beat}: a hero needs the beat's own footage`)
    const hero = footage ? heroSpec(spec.hero) : null
    if (!hero && !spec.type && !spec.counter && !spec.standIn) throw new Error(`beat ${beat} has nothing to draw: give it footage or a kit piece (type, counter, standIn)`)
    return { beat, start, end: start + dur, dur, spec, hero }
  })
  const scale = ctx.width / W
  const files = {}
  const heroes = {}
  for (const p of plan) {
    if (!p.hero) continue
    const h = prepareHero(p, props, ctx, scale)
    heroes[p.beat] = h.entry
    Object.assign(files, h.files)
  }
  const pctx = (beat) => ({ style, kit: props.kit, safe: props.safe, fps, seed: beat, spine: props.spine !== undefined, heroes })
  const layers = plan.map((p, i) => {
    const next = plan[i + 1]
    const depthOut = next?.spec.depth ? depthAttrs({ from: `beat ${p.beat}`, to: `beat ${next.beat}`, cause: next.spec.depth.cause, at: next.start }, pctx(p.beat)) : null
    const depthIn = p.spec.depth ? depthAttrs({ from: `beat ${plan[i - 1]?.beat}`, to: `beat ${p.beat}`, cause: p.spec.depth.cause, at: p.start }, pctx(p.beat)) : null
    // the old picture stays up through the depth move into the next beat
    const until = depthOut ? next.start + style.motion.depthSec : p.end
    const c = pctx(p.beat)
    let inner = ''
    if (p.hero) inner += heroHtml({ id: p.beat, box: heroBox(p.hero.box, props.kit, props.safe), at: p.start, until }, c)
    if (p.spec.standIn) inner += standInHtml({ ...p.spec.standIn, at: p.start + (p.spec.standIn.at ?? 0), until: p.start + (p.spec.standIn.until ?? p.dur) }, c)
    if (p.spec.counter) inner += counterHtml({ ...p.spec.counter, at: p.start + (p.spec.counter.at ?? 0), until: p.end }, c)
    if (p.spec.type) inner += typeHtml({ lines: p.spec.type.map((l) => ({ ...l, at: p.start + (l.at ?? 0) })), until: p.end }, c)
    const move = depthOut ?? depthIn
    if (move) inner = `<div ${(depthOut ? move.out : move.in).replace('style="', `style="${pos(0, 0, W, H)};`)}>${inner}</div>`
    return `<div data-beat="${p.beat}" style="${pos(0, 0, W, H)}"${fr(between(frameOf(p.start, fps), frameOf(until, fps)))}>${inner}</div>`
  })
  const spine = props.spine ? spineHtml({ steps: props.spine.steps.map((b) => plan[b - 1].end), current: 0, at: 0 }, pctx(0)) : ''
  const body = `<div style="${pos(0, 0, W, H)};transform:scale(${scale});transform-origin:0 0">${layers.join('')}${spine}</div>`
  const face = style.face
  // only the style's own face is declared: the page can draw with nothing else
  const faceCss = fontCss().split('\n').filter((l) => l.includes(`font-family:'${face.family}'`)).join('\n')
  const css = [faceCss, styleCss(style), `#root{font-family:'${face.family}'}`].join('\n')
  const script = `
{
window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.fonts = document.fonts.load(${json(`${face.weight} 1em "${face.family}"`)}).then(list => {
  if (!list.length) throw new Error('the embedded face ${face.family.replace(/'/g, '')} did not load: a Short never falls back to a system face');
});
YtKit.schedule(tl, document.getElementById('root'), ${json(mergeTokens({ grain: 0 }))}, { fps: ${fps}, seconds: ${ctx.seconds} });
YtKit.clips(document.getElementById('root'));
}`
  const b = style.backdrop
  const html = page({ ...ctx, look: { backdrop: { centre: b.centre, edge: b.edge } } }, {
    head: '<script src="./vendor/yt-kit.js"></script>',
    css,
    body,
    script,
    backdrop: `radial-gradient(ellipse at 50% 40%, ${b.centre} 0%, ${b.edge} 100%)`,
  })
  return { files: { 'index.html': html, ...(await kitFiles()), ...files } }
}

/** Cuts one beat's hero frames from its vertical render (heroFilter) into the scratch folder: { entry, files }. */
function prepareHero(p, props, ctx, scale) {
  const src = props.heroes[p.beat]
  const file = ctx.media?.[src.file]
  if (!file) throw new Error(`beat ${p.beat}: its vertical render "${src.file}" is not a file the shot carries`)
  const info = clipInfo(file)
  const box = heroBox(p.hero.box, props.kit, props.safe)
  const sharp = src.sharp === true
  // a pixel picture is cut at full size (whole-number pixels); anything else at the render's own scale
  const want = sharp ? { w: box.w, h: box.h } : { w: even(box.w * scale), h: even(box.h * scale) }
  const vf = `fps=${ctx.fps},${heroFilter({ sharp, scale: p.hero.scale, focus: p.hero.focus, page: p.hero.page }, { w: info.width, h: info.height }, want)}`
  const dir = path.join(ctx.scratch, 'heroes', String(p.beat))
  fs.mkdirSync(dir, { recursive: true })
  const count = Math.max(1, Math.round(p.dur * ctx.fps))
  const args = ['-v', 'error', '-y', '-i', file, '-an', '-vf', vf, '-frames:v', String(count), '-start_number', '0', '-threads', '6', path.join(dir, 'f%05d.png')]
  const r = process.platform === 'darwin' ? spawnSync('taskpolicy', ['-c', 'background', 'ffmpeg', ...args], { encoding: 'utf8' }) : spawnSync('ffmpeg', args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`beat ${p.beat}: could not cut its hero frames: ${String(r.stderr).trim().split('\n')[0]}`)
  const names = fs.readdirSync(dir).filter((f) => /^f\d{5}\.png$/.test(f)).sort()
  if (!names.length) throw new Error(`beat ${p.beat}: no hero frames in ${path.basename(file)}`)
  const size = pictureInfo(path.join(dir, names[0]))
  const files = Object.fromEntries(names.map((f) => [`_assets/heroes/${p.beat}/${f}`, { file: path.join(dir, f) }]))
  return { entry: { count: names.length, sharp, ...(sharp ? { w: size.width, h: size.height } : {}) }, files }
}

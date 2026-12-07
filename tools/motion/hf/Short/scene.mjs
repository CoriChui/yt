// The Short: one page for a whole Short, drawn with the kit pieces in the video's own style (Ruling 28). Each beat is a
// layer shown from its start to its end on the Short timeline (props.timing); its footage is a hero panel cut from the
// beat's vertical render, and its designed parts are the pieces its props name. It renders once, and the timeline plays
// it beat by beat (one clip a beat, from the beat's start). Every look value comes from props.style as var(--s-<role>).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { heroBox, heroFilter } from '../../lib/short-hero.mjs'
import { blockBeats, blockFaces, blockMotion, blockPlan, textOf } from '../../lib/short-block.mjs'
import { NO_STYLE } from '../../lib/short-style.mjs'
import { frameOf } from '../../lib/short-time.mjs'
import { clipInfo, pictureInfo } from '../_shared/clip.mjs'
import { counterHtml } from '../_shorts/counter.mjs'
import { depthAttrs } from '../_shorts/depth.mjs'
import { labelsHtml } from '../_shorts/label.mjs'
import { heroHtml } from '../_shorts/hero.mjs'
import { shortPage } from '../_shorts/page.mjs'
import { blockKeysHtml } from '../_shorts/block.mjs'
import { between, fr, pos, W, H } from '../_shorts/html.mjs'
import { spineHtml } from '../_shorts/spine.mjs'
import { standInHtml } from '../_shorts/standin.mjs'
import { typeHtml } from '../_shorts/type.mjs'
import { FF_THREADS, HEAVY_QOS } from '../../lib/heavy.mjs'

const even = (v) => Math.max(2, 2 * Math.round(v / 2))
const heroSpec = (h) => (typeof h === 'string' ? { box: h } : { box: 'full', ...(h ?? {}) })

export async function build(props, ctx) {
  const { style } = props
  if (!style) throw new Error(NO_STYLE)
  const fps = ctx.fps
  // shorts.style.text mode block: the type lines are the block's key phrases, drawn in one place over every beat
  const text = textOf(style)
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
    if (p.hero) inner += heroHtml({ id: p.beat, box: boxOf(p, props), at: p.start, until }, c)
    if (props.labels?.[p.beat]) inner += labelsHtml(props.labels[p.beat], style, { at: p.start, until, fps })
    if (p.spec.standIn) inner += standInHtml({ ...p.spec.standIn, at: p.start + (p.spec.standIn.at ?? 0), until: p.start + (p.spec.standIn.until ?? p.dur) }, c)
    if (p.spec.counter) inner += counterHtml({ ...p.spec.counter, at: p.start + (p.spec.counter.at ?? 0), until: p.end }, c)
    if (p.spec.type && !text) inner += typeHtml({ lines: p.spec.type.map((l) => ({ ...l, at: p.start + (l.at ?? 0) })), until: p.end }, c)
    const move = depthOut ?? depthIn
    if (move) inner = `<div ${(depthOut ? move.out : move.in).replace('style="', `style="${pos(0, 0, W, H)};`)}>${inner}</div>`
    return `<div data-beat="${p.beat}" style="${pos(0, 0, W, H)}"${fr(between(frameOf(p.start, fps), frameOf(until, fps)))}>${inner}</div>`
  })
  const spine = props.spine ? spineHtml({ steps: props.spine.steps.map((b) => plan[b - 1].end), current: 0, at: 0 }, pctx(0)) : ''
  if (!text) return { files: { ...(await shortPage(ctx, style, { body: `${layers.join('')}${spine}` })), ...files } }
  // the block stays put through depth moves: it is not part of any beat's picture
  const block = blockKeysHtml(blockPlan({ beats: blockBeats(props.timing, props.beats), text, safe: props.safe }), text, blockMotion(text, style, props.motionStyle), fps)
  return { files: { ...(await shortPage(ctx, style, { body: `${layers.join('')}${block}${spine}`, faces: blockFaces(text) })), ...files } }
}

/** The hero's box: a fit beat's band (the footage alone, stage above and below), else the kit's full or under box. */
function boxOf(p, props) {
  const band = props.heroes[p.beat]?.band
  if (!band) return heroBox(p.hero.box, props.kit, props.safe)
  if (p.hero.box !== 'full') throw new Error(`beat ${p.beat}: a fit frame draws a band, so its hero must be "full", not "${p.hero.box}"`)
  return band
}

/** Cuts one beat's hero frames from its vertical render (heroFilter) into the scratch folder: { entry, files }. */
function prepareHero(p, props, ctx, scale) {
  const src = props.heroes[p.beat]
  const box = boxOf(p, props)
  const file = ctx.media?.[src.file]
  if (!file) throw new Error(`beat ${p.beat}: its vertical render "${src.file}" is not a file the shot carries`)
  const info = clipInfo(file)
  const sharp = src.sharp === true
  // a pixel picture is cut at full size (whole-number pixels); anything else at the render's own scale
  const want = sharp ? { w: box.w, h: box.h } : { w: even(box.w * scale), h: even(box.h * scale) }
  const vf = `fps=${ctx.fps},${heroFilter({ sharp, scale: p.hero.scale, focus: p.hero.focus, page: p.hero.page }, { w: info.width, h: info.height }, want)}`
  const dir = path.join(ctx.scratch, 'heroes', String(p.beat))
  fs.mkdirSync(dir, { recursive: true })
  const count = Math.max(1, Math.round(p.dur * ctx.fps))
  const args = ['-v', 'error', '-y', '-i', file, '-an', '-vf', vf, '-frames:v', String(count), '-start_number', '0', '-threads', String(FF_THREADS), path.join(dir, 'f%05d.png')]
  const r = process.platform === 'darwin' ? spawnSync('taskpolicy', ['-c', HEAVY_QOS, 'ffmpeg', ...args], { encoding: 'utf8' }) : spawnSync('ffmpeg', args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`beat ${p.beat}: could not cut its hero frames: ${String(r.stderr).trim().split('\n')[0]}`)
  const names = fs.readdirSync(dir).filter((f) => /^f\d{5}\.png$/.test(f)).sort()
  if (!names.length) throw new Error(`beat ${p.beat}: no hero frames in ${path.basename(file)}`)
  const size = pictureInfo(path.join(dir, names[0]))
  const files = Object.fromEntries(names.map((f) => [`_assets/heroes/${p.beat}/${f}`, { file: path.join(dir, f) }]))
  return { entry: { count: names.length, sharp, ...(sharp ? { w: size.width, h: size.height } : {}) }, files }
}

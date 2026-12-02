// The Mug scene: the ai-stories channel's host (channels/ai-stories/mug/, CHARACTER.md), animated, never redrawn. A
// shot names it with "composition": "Mug". Props:
//   mugs: [{ id, x, y, size, expression?, mug?, line?, actions: [{ at, do, ...options }] }]  x, y: where the feet
//         stand in the 1920 x 1080 design box; size: the figure's height in design px (hair to soles); expression: one
//         of expressions.js (default deadpan); mug: "up" (default) or "lowered"; line: stroke weight against the
//         canonical drawing's (0.2 to 3); actions: moves from moves.js, by start time
//   step: how many times a second the pose changes (default 12; the video keeps the shot's fps)
//   boilRate: how many times a second the line boil changes (default 8, at most step); boil: false turns it off
//   grain: paper grain strength, 0 to 1 (default 0.07); backdrop: a drawing in hf/Mug/backdrops/, by name
// The pose is a pure function of the props and the seek time (pose.js), drawn by draw.js on every seek through a
// tween on a proxy whose `t` is a setter (the hook tools/motion/test/hf-dot-seek.test.mjs proves).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as bundleJs } from 'esbuild'

import { cssVars, lookOf } from '../_shared/look.mjs'
import { page, vendor } from '../_shared/stage.mjs'
import { EXPRESSIONS } from './expressions.js'
import { MOVES } from './moves.js'
import { mugMarkup } from './parts.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const BACKDROP_DIR = path.join(here, 'backdrops')
const backdrops = () => (fs.existsSync(BACKDROP_DIR) ? fs.readdirSync(BACKDROP_DIR).filter(f => f.endsWith('.svg')).map(f => f.slice(0, -4)).sort() : [])

const isNum = v => typeof v === 'number' && Number.isFinite(v)
const ID = /^[a-z][a-z0-9-]*$/
/** ids the page itself uses */
const PAGE_IDS = ['stage', 'grain', 'backdrop']

/** What is wrong with the props, as sentences. `seconds` is the shot's length, when known. */
export function mugPropProblems(props, seconds = Infinity) {
  const p = []
  const mugs = props?.mugs
  if (!Array.isArray(mugs) || mugs.length === 0) return ['needs at least one Mug (mugs: [{ id, x, y, size, actions }])']
  const seen = new Set()
  mugs.forEach((m, i) => {
    const at = `mugs[${i}]`
    if (!ID.test(String(m?.id))) p.push(`${at}: id "${m?.id}" must be lower-case letters, digits and dashes, starting with a letter`)
    else if (seen.has(m.id)) p.push(`${at}: id "${m.id}" is used twice`)
    else if (PAGE_IDS.includes(m.id)) p.push(`${at}: id "${m.id}" is the page's own (${PAGE_IDS.join(', ')}); pick another`)
    else {
      // a Mug's parts are "<id>-<part>", so an id that starts with another Mug's id and a dash could take its parts
      const owner = mugs.find(o => o !== m && typeof o?.id === 'string' && m.id.startsWith(`${o.id}-`))
      if (owner) p.push(`${at}: id "${m.id}" starts with "${owner.id}-", the id of another Mug; pick one that doesn't`)
      seen.add(m.id)
    }
    if (!isNum(m?.x) || !isNum(m?.y) || !isNum(m?.size) || m.size <= 0) p.push(`${at}: needs x, y and size (design px: where the feet stand, and the figure's height)`)
    if (m?.expression !== undefined && !EXPRESSIONS[m.expression]) p.push(`${at}: unknown expression "${m.expression}" (known: ${Object.keys(EXPRESSIONS).join(', ')})`)
    if (m?.mug !== undefined && !['up', 'lowered'].includes(m.mug)) p.push(`${at}: mug is "up" or "lowered" (where he holds it at the start)`)
    if (m?.line !== undefined && !(isNum(m.line) && m.line >= 0.2 && m.line <= 3)) p.push(`${at}: line must be a number from 0.2 to 3 (the stroke weight against the canonical drawing's)`)
    if (m?.actions !== undefined && !Array.isArray(m.actions)) { p.push(`${at}: actions must be a list`); return }
    for (const [j, a] of (m?.actions ?? []).entries()) {
      const where = `${at}.actions[${j}]`
      if (!isNum(a?.at)) { p.push(`${where}: needs at (seconds from the shot start)`); continue }
      if (a.at < 0) p.push(`${where}: starts at ${a.at} s, before the shot`)
      const move = MOVES[a.do]
      if (!move) { p.push(`${where}: unknown move "${a.do}" (known: ${Object.keys(MOVES).join(', ') || 'none yet'})`); continue }
      const optionProblems = move.problems?.(a) ?? []
      for (const s of optionProblems) p.push(`${where}: ${s}`)
      if (optionProblems.length) continue
      const end = a.at + move.seconds(a)
      if (end > seconds + 1e-6) p.push(`${where}: ends at ${Math.round(end * 100) / 100} s, after the shot's ${seconds} s`)
    }
  })
  if (props.step !== undefined && !(isNum(props.step) && props.step >= 1 && props.step <= 30)) p.push('step must be a number of pose changes a second, from 1 to 30')
  if (props.boilRate !== undefined && !(isNum(props.boilRate) && props.boilRate >= 1 && props.boilRate <= (isNum(props.step) ? props.step : 12))) p.push('boilRate must be a number of boil changes a second, from 1 to the step rate')
  if (props.grain !== undefined && !(isNum(props.grain) && props.grain >= 0 && props.grain <= 1)) p.push('grain must be a number from 0 to 1')
  if (props.boil !== undefined && typeof props.boil !== 'boolean') p.push('boil must be true or false')
  if (props.backdrop !== undefined && !backdrops().includes(props.backdrop)) p.push(`unknown backdrop "${props.backdrop}" (known: ${backdrops().join(', ') || 'none yet'})`)
  return p
}

let bundle
/** The page side (pose, draw) as one browser script. */
async function mugBundle() {
  bundle ??= Buffer.from((await bundleJs({
    entryPoints: [path.join(here, 'browser.js')],
    bundle: true, format: 'iife', minify: true, platform: 'browser', target: 'es2022', write: false, logLevel: 'silent',
  })).outputFiles[0].contents)
  return bundle
}

// grey noise for the paper grain (the kit's tile, seed 3), multiplied over the paper
const GRAIN_TILE = `url("data:image/svg+xml;utf8,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' seed='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='256' height='256' filter='url(#n)'/></svg>")}")`

const json = v => JSON.stringify(v).replace(/</g, '\\u003c')

export async function build(props, ctx) {
  const bad = mugPropProblems(props, ctx.seconds)
  if (bad.length) throw new Error(`Mug: ${bad.join('; ')}`)
  const look = lookOf(ctx.look)
  const step = props.step ?? 12
  const grain = props.grain ?? 0.07
  const art = props.backdrop ? fs.readFileSync(path.join(BACKDROP_DIR, `${props.backdrop}.svg`), 'utf8').replace(/<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '<g id="backdrop">').replace(/<\/svg>\s*$/, '</g>') : ''
  const body = `<svg id="stage" width="${ctx.width}" height="${ctx.height}" viewBox="0 0 1920 1080">${art}${props.mugs.map(m => mugMarkup(m.id, { line: m.line ?? 1 })).join('')}</svg>`
    + (grain > 0 ? '<div id="grain"></div>' : '')
  const css = `${cssVars(look)}#stage{position:absolute;left:0;top:0}`
    + (grain > 0 ? `#grain{position:absolute;inset:0;background-image:${GRAIN_TILE};background-size:256px 256px;mix-blend-mode:multiply;opacity:${grain};pointer-events:none}` : '')
  const script = `const MUGS = ${json(props.mugs)}, STEP = ${step}, RATE = ${props.boilRate ?? 8}, BOIL = ${props.boil !== false};
function draw(t) { MUGS.forEach(m => Mug.drawMug(document, m.id, Mug.poseAt(m, t, { step: STEP, boilRate: RATE }), { boil: BOIL })) }
draw(0);
const clock = {}; let now = 0;
Object.defineProperty(clock, 't', { get: () => now, set: v => { now = v; draw(v) } });
tl.to(clock, { t: ${ctx.seconds}, duration: ${ctx.seconds}, ease: 'none' }, 0);`
  return { files: { 'index.html': page(ctx, { head: '<script src="./vendor/mug.js"></script>', css, body, script }), ...vendor(), 'vendor/mug.js': await mugBundle() } }
}

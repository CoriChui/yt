// The Dot scene: the story channel's host (channels/story/dot/, CHARACTER.md), animated, never redrawn. A shot names
// it with "composition": "Dot". Props:
//   dots: [{ id, x, y, size, expression?, holding?, tie?, line?, actions: [{ at, do, ...options }] }]  holding: mug (default), nothing or remote;
//         tie: false starts without the tie (the tie move puts it on); mud: true (or the second it starts) smears river mud on the body; tucked: true keeps the arms and legs inside the body (under a blanket);
//         line: stroke weight against the canonical drawing's (default 1; 0.2 to 3, to match a backdrop's lines);  x, y: where the feet stand in the
//         1920 x 1080 design box; size: the body's height in design px; actions: moves from moves.js, by start time
//   step: how many times a second Dot's pose changes (default 12; the video keeps the shot's fps)
//   boilRate: how many times a second the line boil changes (default 8, at most step)
//   boil: false turns the line boil off (a still for a check); grain: paper grain strength, 0 to 1 (default 0.07)
//   backdrop: a drawing in hf/Dot/backdrops/, by name; camera: a move { at, seconds, scale, x, y, center?, ease? } or a
//   list of them, each from where the last left it (pose.js cameraAt)
//   layers: pictures the shot carries, a plate behind the Dots and props in front (layers.js has the fields); a layer's
//   over: a Dot's id draws it between that Dot's body and its arms, mug and props in front (a table it sits at);
//   a Dot's from: 'behind' draws its moves from the back (over the shoulder at a mirror, its reflection shows the front);
//   strokes: [{ d, at, until, color?, width?, flow?, front?, fill?, grow?, origin?, move?, fade? }], timed lines in design px behind the Dots (front: over all) (a stream: flow moves
//   its dashes); a reflection is drawn behind the Dots in the room;
//   dim: [{ at, amount }], how dark the room is from each time on (0 lit, 1 black: the light coming on);
//   a Dot { id, reflect: { of, y, x?, size?, glass: { x, y, width, height } } } is another Dot's reflection in a mirror
//   (its actions, mirrored, the side its Dot hides; it walks with its Dot, x is where it stands at its Dot's start);
//   layerWobble: how far the layers' lines wobble, in design px (default 3.5, a touch under Dot's; 0 to 8)
//   a reflect with mirror: false is a Dot on a TV (scenes 5-6): not flipped, the side its Dot shows, every move scaled by
//   size / its Dot's size from (x, y) at its Dot's start; delay: seconds it runs behind its Dot; show: [{ at, until }]
//   draws it only then (its channel)
//   a Dot's remote and pad: pictures the shot carries, held in place of the drawn remote (along the forearm) and as the
//   game controller (holding: 'pad', between the hands, the hands over it)
// The pose is a pure function of the props and the seek time (pose.js), drawn by draw.js on every seek through a
// tween on a proxy whose `t` is a setter (the hook tools/motion/test/hf-dot-seek.test.mjs proves).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as bundleJs } from 'esbuild'

import { cssVars, lookOf } from '../_shared/look.mjs'
import { pictureInfo } from '../_shared/clip.mjs'
import { page, vendor } from '../_shared/stage.mjs'
import { EXPRESSIONS, ITEMS } from './expressions.js'
import { layerDefs, layerMarkup, layerProblems, strokeMarkup, strokeProblems } from './layers.js'
import { reflectionOf } from './pose.js'
import { MOVES } from './moves.js'
import { dotMarkup, foreMarkup } from './parts.mjs'
import { HAND_STYLES } from './hands.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const BACKDROP_DIR = path.join(here, 'backdrops')
const backdrops = () => (fs.existsSync(BACKDROP_DIR) ? fs.readdirSync(BACKDROP_DIR).filter(f => f.endsWith('.svg')).map(f => f.slice(0, -4)).sort() : [])

const isNum = v => typeof v === 'number' && Number.isFinite(v)
const ID = /^[a-z][a-z0-9-]*$/

/** What is wrong with the props, as sentences. `seconds` is the shot's length, when known. */
export function dotPropProblems(props, seconds = Infinity) {
  const p = []
  const dots = props?.dots
  if (!Array.isArray(dots) || dots.length === 0) return ['needs at least one Dot (dots: [{ id, x, y, size, actions }])']
  const seen = new Set()
  dots.forEach((d, i) => {
    const at = `dots[${i}]`
    if (!ID.test(String(d?.id))) p.push(`${at}: id "${d?.id}" must be lower-case letters, digits and dashes, starting with a letter`)
    else if (seen.has(d.id)) p.push(`${at}: id "${d.id}" is used twice`)
    else seen.add(d.id)
    if (d?.reflect !== undefined) {
      // a reflection: its Dot's actions, mirrored, inside the glass
      const r = d.reflect, src = dots.find(x => x?.id === r?.of && x !== d)
      if (!src || src.reflect) p.push(`${at}: reflect.of "${r?.of}" is not a Dot in this shot (name the Dot it reflects)`)
      if (r?.mirror !== undefined && r.mirror !== false) p.push(`${at}: reflect mirror is false (a Dot on a TV) or left out (a mirror)`)
      if (r?.delay !== undefined && !(isNum(r.delay) && r.delay >= 0)) p.push(`${at}: reflect delay is seconds, 0 or more (how far it runs behind its Dot)`)
      if (r?.show !== undefined && !(Array.isArray(r.show) && r.show.every(w => isNum(w?.at) && isNum(w?.until) && w.until > w.at))) p.push(`${at}: reflect show: each needs at and until after it`)
      if ((r?.x !== undefined && !isNum(r.x)) || !isNum(r?.y) || (r?.size !== undefined && !(isNum(r.size) && r.size > 0))) p.push(`${at}: reflect needs y (where the reflection's feet stand), and x and size if not its Dot's`)
      const g = r?.glass
      if (!(isNum(g?.x) && isNum(g?.y) && isNum(g?.width) && isNum(g?.height))) p.push(`${at}: reflect needs glass { x, y, width, height } (the mirror's glass, design px)`)
      return
    }
    if (!isNum(d?.x) || !isNum(d?.y) || !isNum(d?.size) || d.size <= 0) p.push(`${at}: needs x, y and size (design px: where the feet stand, and the body's height)`)
    if (d?.hands !== undefined && !HAND_STYLES.includes(d.hands)) p.push(`${at}: hands: "glove" or "lines" (fingers drawn at the arm ends), or left out (the hook)`)
    for (const k of ['remote', 'pad']) if (d?.[k] !== undefined && !(typeof d[k] === 'string' && d[k])) p.push(`${at}: ${k}: a picture the shot carries (its name), or left out`)
    if (d?.from !== undefined && d.from !== 'behind') p.push(`${at}: from: "behind" or left out (drawn from the back, or the front)`)
    if (d?.expression !== undefined && !EXPRESSIONS[d.expression]) p.push(`${at}: unknown expression "${d.expression}" (known: ${Object.keys(EXPRESSIONS).join(', ')})`)
    if (d?.holding !== undefined && !ITEMS.includes(d.holding)) p.push(`${at}: unknown item "${d.holding}" (known: ${ITEMS.join(', ')})`)
    if (d?.mud !== undefined && typeof d.mud !== 'boolean' && !(typeof d.mud === 'number' && d.mud >= 0)) p.push(`${at}: mud must be true, false or the time (s) the mud shows from`)
    if (d?.tie !== undefined && typeof d.tie !== 'boolean') p.push(`${at}: tie must be true (worn, the default) or false`)
    if (d?.tucked !== undefined && typeof d.tucked !== 'boolean') p.push(`${at}: tucked must be true or false (true keeps the arms and legs inside the body, as under a blanket)`)
    if (d?.line !== undefined && !(isNum(d.line) && d.line >= 0.2 && d.line <= 3)) p.push(`${at}: line must be a number from 0.2 to 3 (the stroke weight against the canonical drawing's)`)
    if (d?.actions !== undefined && !Array.isArray(d.actions)) p.push(`${at}: actions must be a list`)
    // a sip needs the mug in hand at its time (holding, then each hold before it)
    let held = d?.holding ?? 'mug'
    const timed = (Array.isArray(d?.actions) ? d.actions : []).map((a, j) => ({ a, j })).filter(x => isNum(x.a?.at)).sort((x, y) => x.a.at - y.a.at || x.j - y.j)
    for (const { a, j } of timed) {
      if (a.do === 'hold' && ITEMS.includes(a.item)) held = a.item
      if (a.do === 'drinkCoffee' && held !== 'mug') p.push(`${at}.actions[${j}]: drinkCoffee needs the mug in hand (Dot holds ${held}; add { "do": "hold", "item": "mug" } before it)`)
    }
    for (const [j, a] of (Array.isArray(d?.actions) ? d.actions : []).entries()) {
      const where = `${at}.actions[${j}]`
      if (!isNum(a?.at)) { p.push(`${where}: needs at (seconds from the shot start)`); continue }
      if (a.at < 0) p.push(`${where}: starts at ${a.at} s, before the shot`)
      const move = MOVES[a.do]
      if (!move) { p.push(`${where}: unknown move "${a.do}" (known: ${Object.keys(MOVES).join(', ') || 'none yet'})`); continue }
      const optionProblems = move.problems?.(a) ?? []
      for (const m of optionProblems) p.push(`${where}: ${m}`)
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
  p.push(...layerProblems(props.layers))
  // over: a layer drawn between a Dot's body and its arms in front (a table it sits at)
  const room = (props.dots ?? []).filter(d => d && !d.reflect).map(d => d.id)
  ;(Array.isArray(props.layers) ? props.layers : []).forEach((l, i) => {
    if (l?.over !== undefined && !room.includes(l.over)) p.push(`layers[${i}]: over: "${l.over}" is not a Dot in the room (the id of the Dot it is drawn over, under its arms)`)
  })
  p.push(...strokeProblems(props.strokes))
  if (props.dim !== undefined && !(Array.isArray(props.dim) && props.dim.every(x => isNum(x?.at) && isNum(x?.amount) && x.amount >= 0 && x.amount <= 1))) p.push('dim: each needs at and an amount from 0 to 1 ([{ at, amount }]: how dark the room is from then on)')
  if (props.layerWobble !== undefined && !(isNum(props.layerWobble) && props.layerWobble >= 0 && props.layerWobble <= 8)) p.push('layerWobble must be a number from 0 to 8 (design px)')
  if (props.camera !== undefined) [props.camera].flat().forEach((c, i) => {
    if (!(isNum(c?.at) && isNum(c?.seconds) && c.seconds >= 0 && isNum(c?.scale) && c.scale > 0 && isNum(c?.x) && isNum(c?.y))) p.push(`camera[${i}]: needs at, seconds (0 or more), scale above 0, x and y (numbers)`)
    if (c?.ease !== undefined && !['in', 'out', 'inOut', 'linear'].includes(c.ease)) p.push(`camera[${i}]: ease is in, out or inOut (or linear)`)
  })
  return p
}

let bundle
/** The page side (pose, draw, camera) as one browser script. */
async function dotBundle() {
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
  const bad = dotPropProblems(props, ctx.seconds)
  if (bad.length) throw new Error(`Dot: ${bad.join('; ')}`)
  const look = lookOf(ctx.look)
  const step = props.step ?? 12
  const grain = props.grain ?? 0.07
  const art = props.backdrop ? fs.readFileSync(path.join(BACKDROP_DIR, `${props.backdrop}.svg`), 'utf8').replace(/<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '<g id="backdrop">').replace(/<\/svg>\s*$/, '</g>') : ''
  const layers = props.layers ?? []
  const sizes = {}
  layers.forEach((l, i) => {
    const file = ctx.media?.[l.image]
    if (!file) throw new Error(`Dot: layers[${i}].image "${l.image}" is not a picture the shot carries (image: "file:~/path.png")`)
    const info = pictureInfo(file)
    sizes[l.image] = { w: info.width, h: info.height }
  })
  // a Dot's held pictures (remote, pad): the picture and its size
  const picturesOf = (d, where) => {
    const out = {}
    for (const k of ['remote', 'pad']) {
      if (!d[k]) continue
      const file = ctx.media?.[d[k]]
      if (!file) throw new Error(`Dot: ${where}: ${k} "${d[k]}" is not a picture the shot carries (image: "file:~/path.png")`)
      const info = pictureInfo(file)
      out[k] = { href: d[k], w: info.width, h: info.height }
    }
    return out
  }
  // a reflection is its Dot clipped to the glass (poseAt mirrors and places it)
  const dotOf = d => {
    if (!d.reflect) return dotMarkup(d.id, { line: d.line ?? 1, tucked: d.tucked === true, pictures: picturesOf(d, d.id) })
    const r = d.reflect, g = r.glass, src = reflectionOf(props.dots, d)
    const glass = `<clipPath id="${d.id}-glass" clipPathUnits="userSpaceOnUse"><rect x="${g.x}" y="${g.y}" width="${g.width}" height="${g.height}"/></clipPath>`
      + `<g clip-path="url(#${d.id}-glass)">${dotMarkup(d.id, { line: src.line ?? 1, pictures: picturesOf(src, d.id) })}</g>`
    // shown in windows (a TV channel): a wrap the page hides (display wins over the parts' own visibility)
    return r.show ? `<g id="${d.id}-wrap">${glass}</g>` : glass
  }
  const defs = layers.length ? `<defs>${layerDefs(props.layerWobble ?? 3.5)}</defs>` : ''
  const back = layerMarkup(layers, sizes, l => !l.front && !l.over), front = layerMarkup(layers, sizes, l => !!l.front && !l.over)
  // a Dot with layers over it: the Dot, those layers, then its arms, props and mug in front of the body again
  const roomDot = d => {
    const over = layerMarkup(layers, sizes, l => l.over === d.id)
    return dotOf(d) + (over ? over + foreMarkup(d.id, { line: d.line ?? 1 }) : '')
  }
  const body = `<svg id="stage" width="${ctx.width}" height="${ctx.height}" viewBox="0 0 1920 1080">${defs}<g id="cam">${art}${back}${strokeMarkup(props.strokes)}${[...props.dots.filter(d => d.reflect), ...props.dots.filter(d => !d.reflect)].map(d => (d.reflect ? dotOf(d) : roomDot(d))).join('')}${front}${strokeMarkup(props.strokes, true)}</g>${props.dim ? '<rect id="dim" width="1920" height="1080" fill="var(--c-ink)" opacity="0"/>' : ''}</svg>`
    + (grain > 0 ? '<div id="grain"></div>' : '')
  const css = `${cssVars(look)}#stage{position:absolute;left:0;top:0}`
    + (grain > 0 ? `#grain{position:absolute;inset:0;background-image:${GRAIN_TILE};background-size:256px 256px;mix-blend-mode:multiply;opacity:${grain};pointer-events:none}` : '')
  const script = `const SIZES = ${json(sizes)}, DOTS = ${json(props.dots)}, STEP = ${step}, RATE = ${props.boilRate ?? 8}, BOIL = ${props.boil !== false}, CAM = ${json(props.camera ?? null)}, LAYERS = ${json(layers)}, DIM = ${json(props.dim ?? null)}, STROKES = ${json(props.strokes ?? [])};
const cam = document.getElementById('cam');
function draw(t) {
  let seed = 7;
  DOTS.forEach((d, i) => { const p = Dot.poseAt(d.reflect ? Dot.reflectionOf(DOTS, d) : d, t, STEP, { boilRate: RATE }); if (i === 0) seed = p.boil; Dot.drawDot(document, d.id, p, { boil: BOIL }) });
  if (STROKES.length) Dot.drawStrokes(document, Dot.strokesAt(STROKES, t, STEP));
  if (DIM) document.getElementById('dim').setAttribute('opacity', String(Dot.dimAt(DIM, t)));
  if (LAYERS.length) Dot.drawLayers(document, Dot.layersAt(LAYERS, t, BOIL ? seed : 7, STEP, SIZES));
  const c = Dot.cameraAt(CAM, t);
  cam.setAttribute('transform', 'translate(' + c.ox + ' ' + c.oy + ') scale(' + c.scale + ')');
}
draw(0);
const clock = {}; let now = 0;
Object.defineProperty(clock, 't', { get: () => now, set: v => { now = v; draw(v) } });
tl.to(clock, { t: ${ctx.seconds}, duration: ${ctx.seconds}, ease: 'none' }, 0);`
  return { files: { 'index.html': page(ctx, { head: '<script src="./vendor/dot.js"></script>', css, body, script }), ...vendor(), 'vendor/dot.js': await dotBundle() } }
}

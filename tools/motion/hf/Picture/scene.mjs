// The Picture on HyperFrames, one to one with src/Picture.tsx: one picture held on screen. It fills the frame ('cover') or sits
// whole on the one backdrop at the shot height ('contain', soft corners). A heading leaves a band at the top that the picture
// takes what is left of. It stays still unless `push` (a slow push-in toward a point) or a config drift rate moves it, and
// an optional hand-drawn loop draws itself around one part of it. The picture and the loop are drawn in frame pixels
// (the `layers` of the kit page, as the Remotion scene does), the heading in the design box. Heading words and the loop
// start on the same frames as on Remotion (test/hf-picture.test.mjs measures both, and the push and dash frame by frame).
import { backdropOf, shotBox } from '../../lib/backdrop.mjs'
import { contentArea, headingBox } from '../../lib/heading.mjs'
import { mergeTokens, driftRate } from '../../lib/kit/tokens.mjs'
import { loopPath } from '../../lib/loop.mjs'
import { pictureInfo } from '../_shared/clip.mjs'
import { headingHtml, kitFiles, kitPage } from '../_shared/kit.mjs'
import { lookOf } from '../_shared/look.mjs'
import { esc } from '../_shared/stage.mjs'

const HEADING_AT = 0.1
const HEADING_STEP = 0.05
/** the loop's tones: each a look highlight, as the Remotion Picture reads th.highlight */
export const LOOP_TONES = Object.freeze(['point', 'fail', 'pass', 'quote', 'number'])
const AFTER = 1e-6 // a stroke shows on the first frame after its start, like the Remotion `k > 0`
const r3 = v => Math.round(v * 1000) / 1000
const attr = v => JSON.stringify(v).replace(/"/g, '&quot;')

/** When each heading word starts and the loop's start, in page order. */
export function revealPlan(props, tokens) {
  const { heading, loop } = props
  const words = heading && String(heading).trim() ? String(heading).split(' ').map((w, i) => ({ text: w, at: HEADING_AT + i * HEADING_STEP })) : []
  return { words, marks: loop ? [{ what: 'loop', at: loop.at }] : [] }
}

const stroke = (id, d, len, tone, w, extra, at, dur) => `<path id="${id}" d="${d}" style="fill:none;stroke:var(--h-${tone});stroke-width:${w}px;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:${len} ${len};opacity:0${extra}" data-tween="${attr([
  { at: at + AFTER, set: { opacity: 1 } },
  { at, dur, ease: 'reveal', from: { strokeDashoffset: len }, to: { strokeDashoffset: 0 } },
])}"></path>`

export async function build(props, ctx) {
  const { image, fit = 'cover', push = 0, originX = 0.5, originY = 0.5, pixelated, loop, heading } = props
  const look = lookOf(ctx.look)
  const { width, height, seconds } = ctx
  const file = ctx.media?.[image]
  if (!file) throw new Error(`Picture: image "${image}" is not a picture the shot carries (image: "file:~/path.png")`)
  if (loop && !LOOP_TONES.includes(loop.tone ?? 'point')) throw new Error(`Picture: loop.tone "${loop.tone}" is one of ${LOOP_TONES.join(', ')}`)
  const tok = mergeTokens(props.tokens)
  const b = backdropOf(look.backdrop)
  const k = height / 1080
  // a heading leaves a band at the top: the picture takes what is left below it
  const area = headingBox(heading) ? contentArea(heading) : undefined
  const band = area ? { x: 0, y: (area.y0 * height) / 1080, w: width, h: (area.h * height) / 1080 } : { x: 0, y: (height * (1 - b.shotHeight)) / 2, w: width, h: height * b.shotHeight }
  // a picture whose size ffprobe cannot read (an svg) sits in the band box, as the Remotion Picture does without an imageSize
  const size = fit === 'contain' ? (props.imageSize ?? (() => { try { const i = pictureInfo(file); return { w: i.width, h: i.height } } catch { return null } })()) : null
  const box = fit === 'contain' ? (size ? shotBox(b, width, height, size.w, size.h, area) : band) : area ? band : null
  const shadow = look.shadow ? `;box-shadow:0 ${b.shadow.dy * k}px ${2 * b.shadow.blur * k}px rgb(from var(--shadow) r g b / ${b.shadow.alpha})` : ''
  const render = pixelated ? 'pixelated' : 'auto'
  const imgStyle = box
    ? `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;object-fit:${fit === 'contain' ? 'contain' : 'cover'};border-radius:${b.radius * k}px${shadow};image-rendering:${render}`
    : `position:absolute;inset:0;width:100%;height:100%;object-fit:cover;image-rendering:${render}`
  // the push: a plain hold drifts at the config rate, a push goes to its own amount by the last frame
  const grow = push > 0 ? push : driftRate(tok) * seconds
  const pushTween = grow > 0 ? attr([{ at: 0, dur: seconds, ease: 'linear', from: { scale: 1 }, to: { scale: 1 + grow } }]) : null
  const layers = [`<div id="push" style="position:absolute;inset:0;transform-origin:${originX * 100}% ${originY * 100}%"${pushTween ? ` data-tween="${pushTween}"` : ''}><img src="./${esc(image)}" style="${imgStyle}"></div>`]
  if (loop) {
    const u = height / 1080
    const p1 = loopPath(loop.x * width, loop.y * height, loop.w * width, loop.h * height, 12 * u, 0.012, -2.2)
    const p2 = loopPath(loop.x * width, loop.y * height, loop.w * width, loop.h * height, 12 * u + 4 * u, 0.018, -2.0)
    const dur = 0.6
    const tone = loop.tone ?? 'point'
    layers.push(`<svg width="${width}" height="${height}" style="position:absolute;left:0;top:0;overflow:visible">${stroke('loop1', p1.d, r3(p1.len), tone, 5 * u, '', loop.at, dur)}${stroke('loop2', p2.d, r3(p2.len), tone, 3 * u, ';stroke-opacity:0.6', loop.at + dur * 0.5, dur * 0.8)}</svg>`)
  }
  const body = headingHtml(heading, { at: HEADING_AT, look: ctx.look })
  return { files: { 'index.html': kitPage(ctx, { tokens: props.tokens, body, layers: layers.join('') }), ...(await kitFiles()) } }
}

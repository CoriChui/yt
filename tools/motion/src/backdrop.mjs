// One backdrop for every shot. Config look.motion.backdrop gives the look; every tool that draws a backdrop reads this module:
// the Stage of the kit scenes, the footage stage in Focus, the Frame of the generic scenes, Picture, Doodle, Deck, the slates
// and the focus fade colour. The framework default is a neutral dark. A channel sets its own colours in its own config.
// A shot that does not fill the frame sits on it at `shotHeight` of the frame height, with soft corners and a soft shadow.
// Colours are '#rrggbb' strings in config. Sizes in `radius` and `shadow` are 1080p px; callers scale them (k).
import { rgb } from './kit/colors.mjs'

export const DEFAULT_BACKDROP = {
  centre: '#26272b',
  edge: '#151618',
  /** falloff power of the vignette: higher keeps the centre light longer */
  vignette: 1.6,
  /** where the light centre sits, as a share of the frame height from the top */
  cy: 0.45,
  /** the tallest a shot is, as a share of the frame height (a 4 percent margin above and below) */
  shotHeight: 0.92,
  radius: 8,
  shadow: { blur: 30, alpha: 0.55, dy: 14 },
  /** a faint dot grid: off by default (the backgrounds report: flat or near flat dark wins) */
  grid: false,
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v)

/** the default with a channel's overrides on top, colours parsed. The default is never changed. */
export function backdropOf(over) {
  const o = isObj(over) ? over : {}
  const b = { ...DEFAULT_BACKDROP, ...o, shadow: { ...DEFAULT_BACKDROP.shadow, ...(isObj(o.shadow) ? o.shadow : {}) } }
  return { ...b, centreRgb: rgb(b.centre), edgeRgb: rgb(b.edge) }
}

/** what a backdrop config gets wrong (the list is empty when it is fine) */
export function backdropProblems(cfg) {
  const b = { ...DEFAULT_BACKDROP, ...(isObj(cfg) ? cfg : {}) }
  const p = []
  for (const k of ['centre', 'edge']) if (!/^#[0-9a-f]{6}$/i.test(String(b[k]))) p.push(`backdrop.${k} ${b[k]}: a colour like #1a1b1e`)
  if (!(b.shotHeight >= 0.5 && b.shotHeight <= 1)) p.push(`backdrop.shotHeight ${b.shotHeight}: between 0.5 and 1`)
  if (!(b.vignette > 0 && b.vignette <= 4)) p.push(`backdrop.vignette ${b.vignette}: above 0 and at most 4`)
  if (!(b.radius >= 0 && b.radius <= 40)) p.push(`backdrop.radius ${b.radius}: 0 to 40`)
  return p
}

const stops = b => {
  const out = []
  for (let i = 0; i <= 10; i++) {
    const k = (i / 10) ** b.vignette
    out.push(`rgb(${b.centreRgb.map((v, j) => Math.round(v + (b.edgeRgb[j] - v) * k)).join(',')}) ${i * 10}%`)
  }
  return out.join(', ')
}

/** the backdrop as a CSS background: an ellipse that reaches the edge colour where the distance is 0.75 of the frame */
export const backdropCss = b => `radial-gradient(ellipse 46.9% 75% at 50% ${b.cy * 100}%, ${stops(b)})`

/** the flat edge colour, for the fill under the gradient and for anything that fades into the edge */
export const edgeCss = b => `rgb(${b.edgeRgb.join(', ')})`

/** the edge colour as '#rrggbb' (a colour a caller can add an alpha suffix to) */
export const edgeColor = b => `#${b.edgeRgb.map(v => v.toString(16).padStart(2, '0')).join('')}`

/** the edge colour as an ffmpeg colour, 0xrrggbb */
export const edgeHex = b => `0x${b.edgeRgb.map(v => v.toString(16).padStart(2, '0')).join('')}`

/** a faint dot grid as CSS style, or null when the grid is off */
export const gridStyle = b => (b.grid ? { backgroundImage: 'radial-gradient(rgba(255,255,255,0.05) 2px, transparent 2.5px)', backgroundSize: '64px 64px' } : null)

/**
 * where a picture srcW x srcH sits on a W x H frame: fitted inside the shot height (and the frame width), centred.
 * `area` ({ y0, y1 } in 1080p design units) is the band left under a heading: the picture is fitted and centred in it instead.
 */
export function shotBox(b, W, H, srcW, srcH, area) {
  const availH = area ? ((area.y1 - area.y0) * H) / 1080 : H * b.shotHeight
  const cy = area ? (((area.y0 + area.y1) / 2) * H) / 1080 : H / 2
  const s = Math.min(W / srcW, availH / srcH)
  const w = srcW * s
  const h = srcH * s
  return { x: (W - w) / 2, y: cy - h / 2, w, h }
}

/** the corner radius for a canvas k times the 1080p size */
export const shotRadius = (b, k) => b.radius * k

/** the soft shadow under a shot for a canvas k times the 1080p size (a CSS blur is twice the gaussian sigma) */
export const shotShadow = (b, k) => `0 ${b.shadow.dy * k}px ${2 * b.shadow.blur * k}px rgba(0,0,0,${b.shadow.alpha})`

/** the ffmpeg geq expression for the vignette strength at a pixel (0 at the light centre, 1 at the edge), for the slates */
export const vignetteExpr = b => `pow(min(sqrt(pow((X/W-0.5)*1.6\\,2)+pow(Y/H-${b.cy}\\,2))/0.75\\,1)\\,${b.vignette})`

/** ffmpeg arguments that write one backdrop frame (width x height) to a png */
export function backdropArgs(b, width, height, out) {
  // random(0) is 0 to 1 and the value is truncated, so it dithers the 8 bit steps (a faint gradient would show rings)
  const ch = i => `${b.centreRgb[i]}+(${b.edgeRgb[i] - b.centreRgb[i]})*${vignetteExpr(b)}+random(0)`
  return ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black:s=${width}x${height}:r=1:d=1`, '-vf', `format=gbrp,geq=r='${ch(0)}':g='${ch(1)}':b='${ch(2)}'`, '-frames:v', '1', out]
}

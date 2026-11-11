// Draws one sketch panel as an SVG string: rough, hand-drawn lines on a light sheet, never the final look.
// Shapes come from rough.js's generator (toPaths), so they are plain SVG paths. No browser is needed to make
// them, and the same seed draws the same lines every time. Coordinates are on a 320 x 180 sheet.
// Colour names in a part (color: "match") come from config look.sketch.colors; anything else is read as a CSS colour.
import rough from 'roughjs'

export const SHEET = { w: 320, h: 180 }
const gen = rough.generator()

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The sketch look from config (look.sketch), with every colour name a part may use. */
export function sketchTheme(config) {
  const s = config?.look?.sketch ?? {}
  const paper = s.paper ?? '#fbfcfd'
  const ink = s.ink ?? '#1d2329'
  const graphite = s.graphite ?? '#5b6670'
  return {
    paper, ink, graphite, rule: s.rule ?? '#cfd6dc',
    font: s.font ?? 'cursive',
    colors: { ...(s.colors ?? {}), ink, graphite },
    kinds: s.kinds ?? {},
    peaks: s.peaks ?? {},
  }
}

const paths = (d) => gen.toPaths(d).map((p) => `<path d="${p.d}" stroke="${esc(p.stroke)}" stroke-width="${p.strokeWidth}" fill="${p.fill ? esc(p.fill) : 'none'}" stroke-linecap="round" stroke-linejoin="round"/>`).join('')

/** One draw item as SVG. seed: a different but fixed number per item. */
function item(it, seed, th) {
  const col = (c) => (c ? th.colors[c] ?? c : th.ink)
  const opt = (sd, color, extra = {}) => ({ seed: sd, stroke: col(color), strokeWidth: 1.3, roughness: 1.1, bowing: 1.2, ...extra })
  const hand = (x, y, size, color, anchor, text) => `<text x="${x}" y="${y}" font-family="${esc(th.font)}" font-size="${size}" fill="${esc(col(color))}" text-anchor="${anchor ?? 'start'}">${esc(text)}</text>`
  switch (it.type) {
    case 'box':
      return `<g>${paths(gen.rectangle(it.x, it.y, it.w, it.h, opt(seed, it.color, it.fill ? { fill: col(it.fill), fillStyle: 'hachure', hachureGap: 5 } : {})))}${it.label ? hand(it.x + it.w / 2, it.y + it.h / 2 + (it.size ?? 14) / 3, it.size ?? 14, null, 'middle', it.label) : ''}</g>`
    case 'line':
      return paths(gen.line(it.x1, it.y1, it.x2, it.y2, opt(seed, it.color)))
    case 'curve':
      return paths(gen.curve(it.points, opt(seed, it.color)))
    case 'arrow': {
      const a = Math.atan2(it.y2 - it.y1, it.x2 - it.x1)
      const head = (s) => [it.x2 - 9 * Math.cos(a + s), it.y2 - 9 * Math.sin(a + s)]
      const [h1, h2] = [head(0.45), head(-0.45)]
      return `<g>${paths(gen.line(it.x1, it.y1, it.x2, it.y2, opt(seed, it.color)))}${paths(gen.line(it.x2, it.y2, h1[0], h1[1], opt(seed + 1, it.color)))}${paths(gen.line(it.x2, it.y2, h2[0], h2[1], opt(seed + 2, it.color)))}</g>`
    }
    case 'screen':
      return `<g>${paths(gen.rectangle(it.x, it.y, it.w, it.h, opt(seed, it.color)))}${paths(gen.line(it.x, it.y + 10, it.x + it.w, it.y + 10, opt(seed + 1, it.color, { strokeWidth: 0.9 })))}${it.label ? hand(it.x + it.w / 2, it.y + it.h / 2 + 8, 15, 'graphite', 'middle', it.label) : ''}</g>`
    case 'board': {
      // a row of slots; a slot can carry a tick ("match") or a cross ("fail")
      const gap = 6
      const sw = (it.w - gap * (it.slots - 1)) / it.slots
      const slots = Array.from({ length: it.slots }, (_, i) => {
        const x = it.x + i * (sw + gap)
        const t = it.ticks?.[i] ?? null
        const cx = x + sw / 2
        const cy = it.y + it.h / 2
        return `<g>${paths(gen.rectangle(x, it.y, sw, it.h, opt(seed + i * 7)))}${t === 'match' ? paths(gen.linearPath([[cx - 8, cy], [cx - 2, cy + 7], [cx + 9, cy - 8]], opt(seed + i * 7 + 1, 'match', { strokeWidth: 2.4 }))) : ''}${it.labels?.[i] ? hand(cx, it.y + it.h + 11, 8.5, 'graphite', 'middle', it.labels[i]) : ''}${t === 'fail' ? `<g>${paths(gen.line(cx - 7, cy - 7, cx + 7, cy + 7, opt(seed + i * 7 + 2, 'fail', { strokeWidth: 2.4 })))}${paths(gen.line(cx + 7, cy - 7, cx - 7, cy + 7, opt(seed + i * 7 + 3, 'fail', { strokeWidth: 2.4 })))}</g>` : ''}</g>`
      })
      return `<g>${it.label ? hand(it.x, it.y - 6, 15, null, 'start', it.label) : ''}${slots.join('')}</g>`
    }
    case 'bars': {
      const rows = it.rows ?? []
      if (rows.every((r) => typeof r.value === 'number')) {
        // plain bars, one value each, on one scale
        const top = Math.max(1, ...rows.map((r) => r.value))
        const track = it.w - 40
        return `<g>${rows.map((r, i) => {
          const y = it.y + i * 30
          const w = Math.max(3, (r.value / top) * track)
          const c = r.color ?? 'accent'
          return `<g>${hand(it.x, y + 9, 12, null, 'start', r.label)}${paths(gen.rectangle(it.x, y + 13, w, 9, opt(seed + i * 5, c, { fill: col(c), fillStyle: 'hachure', hachureGap: 3 })))}${hand(it.x + w + 6, y + 22, 12, c, 'start', String(r.value))}</g>`
        }).join('')}</g>`
      }
      // two series per row ({ a: { value, text }, b: { value, text } }), coloured by the part's aColor and bColor
      const [ca, cb] = [it.aColor ?? 'warm', it.bColor ?? 'accent']
      const longest = Math.max(1, ...rows.map((r) => Math.max(r.a?.value ?? 0, r.b?.value ?? 0)))
      const track = it.w - 120
      const len = (v) => Math.max(3, (v / longest) * track)
      return `<g>${rows.map((r, i) => {
        const y = it.y + i * 30
        const a = r.a ?? { value: 0, text: '' }
        const b = r.b ?? { value: 0, text: '' }
        return `<g>${hand(it.x, y + 13, 13, null, 'start', r.label)}${paths(gen.rectangle(it.x + 70, y, len(a.value), 9, opt(seed + i * 5, ca, { fill: col(ca), fillStyle: 'hachure', hachureGap: 3 })))}${hand(it.x + 76 + len(a.value), y + 9, 11, ca, 'start', a.text)}${paths(gen.rectangle(it.x + 70, y + 13, len(b.value), 7, opt(seed + i * 5 + 1, cb, { fill: col(cb), fillStyle: 'solid' })))}${hand(it.x + 76 + len(b.value), y + 21, 11, cb, 'start', b.text)}</g>`
      }).join('')}</g>`
    }
    case 'ring': {
      const k = it.m > 0 ? it.n / it.m : 0
      const c = it.color ?? (k >= 1 ? 'match' : 'ink')
      return `<g>${paths(gen.circle(it.x, it.y, it.r * 2, opt(seed, 'graphite')))}${k > 0 ? paths(gen.arc(it.x, it.y, it.r * 2, it.r * 2, -Math.PI / 2, -Math.PI / 2 + Math.min(k, 0.999) * 2 * Math.PI, false, opt(seed + 1, c, { strokeWidth: 3.2 }))) : ''}${hand(it.x, it.y + 7, it.r * 0.6, it.color, 'middle', `${it.n}/${it.m}`)}${it.label ? hand(it.x, it.y + it.r + 18, 13, null, 'middle', it.label) : ''}</g>`
    }
    case 'text':
      return hand(it.x, it.y, it.size ?? 14, it.color, it.anchor, it.text)
    case 'still':
      // a real still from the cut, small and grey, so it reads as a reference and not as the picture being proposed
      return `<g>${it.src ? `<image href="${esc(it.src)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" preserveAspectRatio="xMidYMid slice" opacity="0.75"/>` : ''}${paths(gen.rectangle(it.x, it.y, it.w, it.h, opt(seed)))}</g>`
    default:
      return ''
  }
}

/** A panel's drawing as one SVG element. The seed fixes every panel's lines. */
export function panelSvg(draw, theme, { seed = 7 } = {}) {
  const body = draw.map((it, i) => item(it, seed * 100 + i * 11 + 1, theme)).join('')
  return `<svg viewBox="0 0 ${SHEET.w} ${SHEET.h}" xmlns="http://www.w3.org/2000/svg" role="img"><rect width="${SHEET.w}" height="${SHEET.h}" fill="${esc(theme.paper)}"/>${body}</svg>`
}

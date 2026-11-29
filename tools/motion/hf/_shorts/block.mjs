// The text block on the page (lib/short-block.mjs plans it). The Short scene draws the key phrases, so a Short with no
// voice yet still shows them; the captions overlay draws the spoken chunks and the word bar on top, in the same place, from
// the same plan. In order "spoken" each line of a chunk pops in on its own, when its first word is said. Each key phrase and each chunk pops in when it starts (a short scale up from text.pop.scale and a fade,
// on the video's ease, no overshoot) and is cut when the next one starts. The bar cuts into place with a new chunk and
// slides to the next word inside one. The shadow is hard (no blur) in a palette role; there is no plate.
import { metricsOf, norm } from '../../lib/short-block.mjs'
import { anim, frameOf } from '../../lib/short-time.mjs'
import { W, H, between, fr, pos, r2, role } from './html.mjs'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const byFrame = (list) => list.map((e, i) => [e, i]).sort((a, b) => a[0][0] - b[0][0] || a[1] - b[1]).map((p) => p[0])

/** The block face as CSS: its own family, weight and width, never the style's face. */
const faceCss = (text, size) => {
  const family = metricsOf(text).face.family.replace(/'/g, '')
  return `font-family:'${family}';font-weight:${text.weight};font-stretch:${text.stretch}%;font-size:${r2(size)}px;line-height:${r2(size * text.lineHeight)}px;letter-spacing:${text.tracking}em;white-space:pre;text-transform:none`
}
const shadow = (text) => `${r2(text.shadow.x)}px ${r2(text.shadow.y)}px 0 ${role(text.shadow.role)}`

// a pop: from the start frame, scale up from motion.scale to 1 and fade in over motion.popSec, then still
function pop(start, end, motion, fps) {
  const a = frameOf(start, fps)
  const b = frameOf(end, fps)
  // a piece on the first frame is already in place: the first frame of a Short is never empty
  if (a <= 0) return between(a, b)
  const t1 = Math.min(start + motion.popSec, end)
  const steps = anim(start, t1, (u) => ({ scale: r2(motion.scale + (1 - motion.scale) * u), opacity: r2(Math.min(1, u * 2)) }), motion.ease, fps)
  return byFrame([...between(a, b), ...steps.filter(([k]) => k < b)])
}

// lines of one piece in a role, inside one group that pops from the left of its first line
// a line's text; with `accent` (marked mode) the words in that list are in the accent role and the rest keeps the line's colour
const lineHtml = (s, accent) => (accent
  ? s.split(' ').map((w) => (accent.includes(norm(w)) ? `<span style="color:${role('accent')}">${esc(w)}</span>` : esc(w))).join(' ')
  : esc(s))

function group({ lines, start, end, accent }, p, text, roleName, motion, fps) {
  const top = lines[0].y
  const rows = lines.map((l) => `<div style="${pos(l.x, l.y - top)};${faceCss(text, p.size)};color:${role(roleName)};text-shadow:${shadow(text)}">${lineHtml(l.text, accent)}</div>`).join('')
  const origin = `${r2(text.x)}px ${r2(p.baseline)}px`
  return `<div style="${pos(0, top, W, null)};transform-origin:${origin}"${fr(pop(start, end, motion, fps))}>${rows}</div>`
}

/** The key phrases of every beat of a plan, in the accent role (in ink with only the marked words in accent when text.accent is marked). motion: blockMotion. */
export function blockKeysHtml(plan, text, motion, fps = 30) {
  const html = plan.flatMap((p) => p.keys.map((k) => group(k, p, text, text.accent === 'marked' ? 'ink' : 'accent', motion, fps))).join('')
  return `<div style="${pos(0, 0, W, H)}">${html}</div>`
}

// the bar of a beat: one element whose place and width step from word to word
function barHtml(p, text, motion, fps) {
  if (!p.bars.length) return ''
  const frames = [[0, { display: 'none' }]]
  p.bars.forEach((b, i) => {
    const a = frameOf(b.start, fps)
    const prev = p.bars[i - 1]
    const place = { left: b.x, top: b.y, width: b.w }
    if (b.move && prev) {
      const t1 = Math.min(b.start + motion.moveSec, b.end)
      frames.push(...anim(b.start, t1, (u) => ({ left: r2(prev.x + (b.x - prev.x) * u), top: r2(prev.y + (b.y - prev.y) * u), width: r2(prev.w + (b.w - prev.w) * u) }), motion.ease, fps))
    } else frames.push([a, { display: 'block', ...place }])
    const next = p.bars[i + 1]
    if (!next || Math.abs(next.start - b.end) > 1e-6) frames.push([frameOf(b.end, fps), { display: 'none' }])
  })
  const first = p.bars[0]
  return `<div style="${pos(first.x, first.y, first.w, first.h)};background:${role('accent')};box-shadow:${shadow(text)};display:none"${fr(byFrame(frames))}></div>`
}

/** The spoken chunks (ink) and the word bar (accent) of every beat of a plan. motion: blockMotion. */
export function blockChunksHtml(plan, text, motion, fps = 30) {
  // a chunk whose lines have their own times (order "spoken") is one group a line, top line first
  const chunk = (c, p) => (c.lines.some((l) => l.at !== undefined)
    ? c.lines.map((l) => group({ lines: [l], start: l.at ?? c.start, end: c.end, accent: c.accent }, p, text, 'ink', motion, fps)).join('')
    : group(c, p, text, 'ink', motion, fps))
  const html = plan.map((p) => p.chunks.map((c) => chunk(c, p)).join('') + barHtml(p, text, motion, fps)).join('')
  return `<div style="${pos(0, 0, W, H)}">${html}</div>`
}

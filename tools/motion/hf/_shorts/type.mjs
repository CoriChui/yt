// The type column: one to three words at a time in the word slot, each line entering by the style's entrance and leaving
// by its exit. Mechanics ported from the ep1 drafts (fit, the block build, the climb); every look value comes from the
// video's shorts.style.
//   entrance slam: blocks in the stage colour over the line, removed in steps of the stepped clock (a share already open
//                  when the line starts on frame 0, so the hook is half built on the first frame)
//   entrance set:  an eased rise into place over motion.enterSec (motion.easeOut), then still
//   exit climb:    when the next line starts, the earlier one turns to the dim role and steps up by the new line's height;
//                  a line whose top passes the safe box top is gone on that step
//   exit cut:      the earlier line is gone on the frame the next one starts
import { anim, ease, frameOf, steps } from '../../lib/short-time.mjs'
import { typeLayout } from '../../lib/short-type.mjs'
import { H, W, between, coverBox, coverHtml, fr, plateCss, pos, r2, role, shadowCss, typeStyle } from './html.mjs'

// how far a set line rises into place, as a share of its size
const SET_RISE = 0.25
// the share of a hook line already open on frame 0 under slam, when the line does not say
const HOOK_OPEN = 0.5

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const byFrame = (list) => list.map((e, i) => [e, i]).sort((a, b) => a[0][0] - b[0][0] || a[1] - b[1]).map((p) => p[0])

/**
 * lines: [{ text, at, role = 'ink', size?, pre? }] in time order; until: the second everything is gone.
 * ctx: { style, kit, safe, fps = 30, seed = 1, spine = false }.
 */
export function typeHtml({ lines, until }, ctx) {
  const { style, kit, safe, fps = 30, seed = 1, spine = false } = ctx
  const m = style.motion
  for (const l of lines) role(l.role ?? 'ink')
  const boxes = lines.map((l) => typeLayout([l], kit, style, { spine })[0])
  const end = frameOf(until, fps)
  const startOf = (i) => frameOf(lines[i].at, fps)
  const climbSteps = Math.max(1, Math.round(m.exitSec * m.clockFps))
  const enterSteps = Math.max(2, Math.round(m.enterSec * m.clockFps))
  let html = ''
  lines.forEach((l, i) => {
    const box = boxes[i]
    const a = startOf(i)
    const next = i + 1 < lines.length ? startOf(i + 1) : end
    // climb: the y steps of this line and the frame it leaves the safe box (or the end)
    const climb = [[0, { y: 0 }]]
    let gone = end
    if (style.exit === 'climb') {
      let off = 0
      for (let j = i + 1; j < lines.length && gone === end; j++) {
        const rise = boxes[j].h + kit.lineGap
        const at = steps(lines[j].at, climbSteps, { fps, clockFps: m.clockFps })
        at.forEach((k, s) => {
          if (gone !== end) return
          const y = off - (rise * (s + 1)) / climbSteps
          if (box.y + y < safe.y0) { gone = Math.min(end, k); return }
          climb.push([k, { y: r2(y) }])
        })
        off -= rise
      }
    } else gone = next
    const top = box.y - box.size * style.face.capsOffset
    const text = (roleName, frames) => `<div style="${pos(box.x, top, box.w)};${typeStyle(box.size, roleName)}${shadowCss(style)}${plateCss(style)}"${fr(frames)}>${esc(l.text)}</div>`
    const inkUntil = style.exit === 'climb' ? Math.min(next, gone) : gone
    let enter = []
    if (style.entrance === 'set') {
      const rise = box.size * SET_RISE
      enter = [[0, { y: r2(rise), opacity: 0 }], ...anim(l.at, l.at + m.enterSec, (u) => ({ y: r2(rise * (1 - u)), opacity: r2(u) }), ease(m.easeOut), fps)]
    }
    let inner = text(l.role ?? 'ink', byFrame([...between(a, inkUntil), ...enter]))
    if (style.exit === 'climb' && next < gone) inner += text('dim', between(next, gone))
    if (style.entrance === 'slam') {
      const pre = l.pre ?? (a <= 0 ? HOOK_OPEN : 0)
      inner += coverHtml(coverBox(style, box, top, l.text, style.face.advance), l.at, { block: Math.max(10, Math.round(box.size / 6)), n: enterSteps, seed: seed + 7 * i, pre, from: a, fps, clockFps: m.clockFps })
    }
    html += style.exit === 'climb' ? `<div style="${pos(0, 0, W, H)}"${fr(climb)}>${inner}</div>` : inner
  })
  return `<div style="${pos(0, 0, W, H)}">${html}</div>`
}

// The progress spine: one cell a step across the top of the safe box (config shorts.kit.spine). A cell fills in three
// steps of the stepped clock when its step ends, and stays filled; the step in progress is outlined in the ink role.
import { frameOf, steps as clock } from '../../lib/short-time.mjs'
import { fr, pos } from './html.mjs'

const FILL_STEPS = 3

/** steps: the second each step ends; current: the step the Short is on at `at` (earlier ones start filled). */
export function spineHtml({ steps, current = 0, at = 0 }, ctx) {
  const { style, kit, fps = 30 } = ctx
  const n = steps.length
  const { y, h, gap } = kit.spine
  const x0 = kit.column.x0
  const cw = (kit.column.x1 - x0 - gap * (n - 1)) / n
  let html = ''
  steps.forEach((end, i) => {
    const done = i < current || end <= at
    const fill = done ? [[0, { width: '100%' }]] : [[0, { width: '0%' }], ...clock(end, FILL_STEPS, { fps, clockFps: style.motion.clockFps }).map((k, s) => [k, { width: s === FILL_STEPS - 1 ? '100%' : `${Math.round(((s + 1) / FILL_STEPS) * 10000) / 100}%` }])]
    const start = i === 0 ? frameOf(at, fps) : frameOf(steps[i - 1], fps)
    const ring = done ? [[0, { boxShadow: 'inset 0 0 0 2px var(--s-line)' }]] : [[0, { boxShadow: 'inset 0 0 0 2px var(--s-line)' }], [Math.max(0, start), { boxShadow: 'inset 0 0 0 4px var(--s-ink)' }], [frameOf(end, fps), { boxShadow: 'inset 0 0 0 2px var(--s-line)' }]]
    html += `<div style="${pos(x0 + i * (cw + gap), y, cw, h)};background:var(--s-panel);overflow:hidden">`
    html += `<div style="${pos(0, 0, 0, h)};background:var(--s-accent)"${fr(fill)}></div>`
    html += `<div style="${pos(0, 0, cw, h)};box-shadow:inset 0 0 0 2px var(--s-line)"${fr(ring)}></div></div>`
  })
  return `<div style="${pos(0, 0, 1080, 1920)}">${html}</div>`
}

// The depth move between two pictures (ported from the ep1 push): the old picture grows past the viewer from the cause
// point and fades, the new one comes forward from depth, both over the style's motion.depthSec. A depth move needs a
// cause (the point in the old picture that becomes the new one) and counts against the transition budget.
import { anim, ease } from '../../lib/short-time.mjs'
import { fr, r2 } from './html.mjs'

const OUT_SCALE = 2.6
const IN_SCALE = 0.72

/** { from, to, cause: { x, y }, at } -> { out, in }: the attributes of the old and the new picture's wrappers. */
export function depthAttrs({ from, to, cause, at }, ctx) {
  if (!cause || !Number.isFinite(cause.x) || !Number.isFinite(cause.y)) throw new Error(`a depth move needs a cause: the point in ${from ?? 'the old picture'} that becomes ${to ?? 'the new one'} ({ x, y })`)
  const { style, fps = 30 } = ctx
  const m = style.motion
  const origin = `style="transform-origin:${r2(cause.x)}px ${r2(cause.y)}px"`
  const out = [[0, { scale: 1, opacity: 1 }], ...anim(at, at + m.depthSec, (u) => ({ scale: r2(1 + (OUT_SCALE - 1) * u), opacity: r2(1 - u) }), ease(m.easeIn), fps)]
  const inn = [[0, { scale: IN_SCALE, opacity: 0 }], ...anim(at, at + m.depthSec, (u) => ({ scale: r2(IN_SCALE + (1 - IN_SCALE) * u), opacity: r2(u) }), ease(m.easeOut), fps)]
  return { out: `${origin}${fr(out)}`, in: `${origin}${fr(inn)}` }
}

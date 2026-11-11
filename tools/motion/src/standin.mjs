// The stand-in: a simple drawn picture for footage that is not recorded yet. Pure helpers, read by the scene, by the props check
// (lib/props.mjs) and by the illustration-label rule, so what the rule reads is what the scene writes in its heading.
import { contentArea } from './heading.mjs'

export const MAX_PANES = 6
/** the words a stand-in heading always carries */
export const STAND_IN_LABEL = 'STAND-IN, illustration'
/** prefixes of a value that points at footage (the media resolver turns them into files); a stand-in never carries one */
export const FOOTAGE_PREFIXES = ['file:', 'dir:', 'frame:']

/** the heading: "STAND-IN, illustration: <forWhat>" */
export function standInHeading(forWhat) {
  const what = String(forWhat ?? '').trim()
  return what ? `${STAND_IN_LABEL}: ${what}` : STAND_IN_LABEL
}

/**
 * Whether a shot is a stand-in: the StandIn scene always is, whatever the flag says. The flag is meant to be a boolean (standinFlagProblem refuses anything else), but any
 * truthy value counts here, so a mistyped flag can never hide a stand-in from the footage check, the status or the final gate.
 */
export const isStandin = shot => shot?.composition === 'StandIn' || Boolean(shot?.standin)

/** A sentence when a shot's `standin` flag is there and is not true or false, else null. */
export function standinFlagProblem(shot) {
  if (!shot || !Object.hasOwn(shot, 'standin') || typeof shot.standin === 'boolean') return null
  return `${shot.name ?? 'a shot'}: standin must be true or false, not ${JSON.stringify(shot.standin)}`
}

/** every string in `value` (any depth) that starts with file:, dir: or frame: -> [{ path, text }] */
export function footageRefs(value, base = '') {
  const out = []
  const walk = (v, p) => {
    if (typeof v === 'string') {
      if (FOOTAGE_PREFIXES.some(x => v.trim().toLowerCase().startsWith(x))) out.push({ path: p || 'props', text: v })
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}[${i}]`))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, p ? `${p}.${k}` : k)
  }
  walk(value, base)
  return out
}

/** the pane boxes ({ x, y, w, h } in design units) for `count` panes under the heading: 1 to 3 in a row, 4 to 6 in two rows */
export function paneBoxes(count, heading = STAND_IN_LABEL, reserve = 0) {
  const a = { ...contentArea(heading) }
  a.h -= reserve
  const n = Math.max(1, Math.min(MAX_PANES, Math.round(count)))
  const rows = n > 3 ? 2 : 1
  const cols = Math.ceil(n / rows)
  const gap = 32
  const left = 160
  const w = (1600 - gap * (cols - 1)) / cols
  const h = (a.h - gap * (rows - 1)) / rows
  return Array.from({ length: n }, (_, i) => ({ x: left + (i % cols) * (w + gap), y: a.y0 + Math.floor(i / cols) * (h + gap), w, h }))
}

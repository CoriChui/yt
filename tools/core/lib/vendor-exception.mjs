// The owner's per-video exception to the vendor name rule (decided 2026-11-18): the rule that keeps the agent runtime's
// and its maker's product name out of commits (messages and committed files) is for the owner's software repos. Since
// 2026-11-20 it covers commits only: renders and the doctor's outward text no longer block the name. A video that names an entry after
// that product says so in its own video.json:
//   "privacy": { "allowVendorName": { "why": "<the owner's words>", "date": "YYYY-MM-DD" } }
// Read from that one file only, never from a merged config, and never in the foundation checkout. The instructions
// file name, secrets and privacy words stay blocked; the packaging rule (allowModelName) is separate.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

import { FOUNDATION_ROOT } from './foundation.mjs'

const OFF = { on: false, note: null, problem: null }

export const isFoundation = (dir) => {
  const d = resolve(dir)
  return d === FOUNDATION_ROOT || d.startsWith(FOUNDATION_ROOT + sep) || existsSync(join(d, 'tools', 'core', 'lib', 'foundation.mjs'))
}

/** { on, note, problem } for a video folder (null: not in one). The note is the one line to print while it is on. */
export function vendorNameException(root) {
  if (!root) return OFF
  let local
  try { local = JSON.parse(readFileSync(join(root, 'video.json'), 'utf8')) } catch { return OFF }
  const a = local?.privacy?.allowVendorName
  if (a === undefined) return OFF
  if (isFoundation(root)) return { ...OFF, problem: 'privacy.allowVendorName does nothing in the foundation repo; the rule stays there' }
  const why = typeof a?.why === 'string' ? a.why.trim() : ''
  const date = typeof a?.date === 'string' ? a.date.trim() : ''
  if (!why || !date) return { ...OFF, problem: "privacy.allowVendorName needs the owner's words in why and the day in date, so the rule stays" }
  return { on: true, note: `vendor name allowed in this video's commits by the owner's exception of ${date}: "${why}" (the instructions file name stays blocked)`, problem: null }
}

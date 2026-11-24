// yt voice booth, approve and claims work on the long cut only. A Short has no booth: its lines would land in the long
// video's booth state and approvals, so a Short list is refused. A Short's reading is its own shorts/<name>/voice.wav, which
// the owner's clone can make (yt voice clone read and mark take a Short, owner 2026-11-25).
import path from 'node:path'

import { shortOf } from '../../core/lib/short.mjs'

/** Why yt voice <cmd> refuses this list, or null when it is not a Short. */
export function shortRefusal(file, root, cmd) {
  let short
  try { short = shortOf(file, root) } catch (e) { return e.message }
  if (!short) return null
  const rel = path.relative(root, path.resolve(file))
  return `${rel} is a Short; yt voice ${cmd} works on the long cut only, since a Short has no booth. Its reading is ${path.join(path.relative(root, short.dir), 'voice.wav')}: yt voice clone read ${rel} makes one in the owner's clone (docs/how-to/clone-the-voice.md)`
}

// yt voice works on the long cut only. A Short's lines and hooks come with the Short booth in a later plan; until
// then a Short list would write its lines into the long video's booth state and approvals, so it is refused.
import path from 'node:path'

import { shortOf } from '../../core/lib/short.mjs'

/** Why yt voice refuses this list, or null when it is not a Short. */
export function shortRefusal(file, root) {
  let short
  try { short = shortOf(file, root) } catch (e) { return e.message }
  if (!short) return null
  return `${path.relative(root, path.resolve(file))} is a Short; yt voice works on the long cut only for now (a Short's lines and hooks come in a later plan)`
}

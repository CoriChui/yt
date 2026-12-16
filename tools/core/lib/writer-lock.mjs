// One writer at a time for cut.json and motion.json. This is the same folder lock as the motion lock
// (tools/core/lib/motion-lock.mjs): `.cut.json.lock` or `.motion.json.lock` next to the file, with { who, pid, at } inside,
// taken over when older than the stale time. `yt lock acquire|release|status cut|motion` is the front door.
// A yt command that writes the file calls warnIfHeld() first: when another holder has it, it says so on stderr and goes on
// (a warning, not a stop). The holder's own name is YT_LOCK_WHO (YT_MOTION_LOCK_WHO also counts).
import path from 'node:path'
import { STALE_MS, lockStatus } from './motion-lock.mjs'

export const KINDS = { cut: 'cut.json', motion: 'motion.json' }

/** The file a lock kind guards, inside a video folder. */
export const fileOfKind = (kind, root) => {
  if (!KINDS[kind]) throw new Error(`lock what? cut or motion, not ${kind}`)
  return path.join(root, KINDS[kind])
}

export const whoAmI = (env = process.env) => env.YT_LOCK_WHO || env.YT_MOTION_LOCK_WHO || null

/**
 * A sentence when another holder has the lock on file (and it is not stale), else null.
 * `who` is the writer's own name; with none, any live holder counts as another.
 */
export function heldBySomeoneElse(file, { who = whoAmI(), staleMs = STALE_MS, now = Date.now } = {}) {
  const s = lockStatus(file, { staleMs, now })
  if (!s || s.stale || (who && s.who === who)) return null
  return `${path.basename(file)} is locked by ${s.who} (${Math.round(s.ageMs / 1000)} s). Two writers can wipe each other's change: wait, or ask ${s.who}`
}

/** Prints the warning to stderr when someone else holds the file. Returns true when it warned. */
export function warnIfHeld(file, opts = {}, err = (m) => console.error(m)) {
  const m = heldBySomeoneElse(file, opts)
  if (m) err(`warning: ${m}`)
  return Boolean(m)
}

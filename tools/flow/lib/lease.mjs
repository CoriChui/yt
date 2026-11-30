// One driving session per video folder: flow/lease.json (not tracked) holds its id and when it was last seen. A lease quiet
// for 30 minutes is free again; a live one is never taken from another session.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const QUIET_MS = 30 * 60 * 1000

export const leaseFile = (root) => join(root, 'flow', 'lease.json')

function read(root) {
  try {
    const l = JSON.parse(readFileSync(leaseFile(root), 'utf8'))
    return typeof l?.session === 'string' && Number.isFinite(l.at) ? l : null
  } catch {
    return null
  }
}

function write(root, session, now) {
  mkdirSync(join(root, 'flow'), { recursive: true })
  const tmp = `${leaseFile(root)}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ session, at: now }) + '\n')
  renameSync(tmp, leaseFile(root))
}

// a time far in the future is a broken clock, not a live session
const live = (l, now) => Math.abs(now - l.at) < QUIET_MS

/** Takes or renews the folder's lease. False when another session holds a live one. */
export function takeLease(root, session, now = Date.now()) {
  if (!session) return false
  const l = read(root)
  if (l && l.session !== session && live(l, now)) return false
  write(root, session, now)
  return read(root)?.session === session // two sessions at once: the last write has it
}

/** Keeps a live lease this session already holds. Never takes one. */
export function renewLease(root, session, now = Date.now()) {
  const l = session ? read(root) : null
  if (l?.session === session && live(l, now)) write(root, session, now)
}

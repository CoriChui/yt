// One render at a time on this machine, across every session and tool. The lock is a folder (mkdir is atomic), the same
// one the draft scripts take from a shell, so one lock covers both. owner.json inside names who holds it.
// A lock whose process is gone is taken over under a guard folder (one waiter holds it, and looks again before it clears
// anything), so two waiters never both clear it and both render. A lock with no owner.json (a shell's, or a run that died
// before it wrote one) is taken over after two hours; a lock with a live owner never is. YT_RENDER_LOCK_HELD=1 means the caller already holds it (a shell that took
// it before npm test or a build), so the job runs without touching the folder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { acquireHeavySlot } from './heavy-lock.mjs'

const POLL_MS = 15000

/**
 * How many renders may run at once: YT_RENDER_SLOTS, else the number in a file named render-slots next to the lock folder
 * (read at every wait, so a running session picks up a change), else 1. Slot 1 is the lock folder itself, slot k is
 * <lock>-<k>, so a shell that takes the plain folder still holds slot 1.
 */
export function renderSlots(env = process.env, lock = lockDir(env)) {
  const fromEnv = Number(env.YT_RENDER_SLOTS)
  if (Number.isInteger(fromEnv) && fromEnv > 0) return fromEnv
  try {
    const n = Number(fs.readFileSync(path.join(path.dirname(lock), 'render-slots'), 'utf8').trim())
    if (Number.isInteger(n) && n > 0 && n <= 8) return n
  } catch {}
  return 1
}
const SAY_EVERY_MS = 60000
// a lock folder with no owner.json is a shell's (the draft scripts) or a run that died before it wrote one; after this long it is taken over
const ORPHAN_MS = 2 * 3600 * 1000

/** The lock folder: YT_RENDER_LOCK, else the one under the stage sheet folder the draft scripts take. */
export function lockDir(env = process.env, home = os.homedir()) {
  return env.YT_RENDER_LOCK || path.join(home, 'Movies', 'yt', '_stage-sheet', 'shorts-motion', '.render-lock')
}

const shared = new Int32Array(new SharedArrayBuffer(4))
export const sleepMs = (ms) => { Atomics.wait(shared, 0, 0, ms) }

/** True when a process with this pid exists (one owned by another user counts). */
export function pidAlive(pid) {
  try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' }
}

const readOwner = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')) } catch { return null } }
const heldHere = new Set()

/**
 * Takes the lock when it is free (or its owner is gone) and returns release(), or returns null when it is held by someone
 * else right now. A lock this process holds already gives back a no-op release.
 */
export function tryTake(lock, { env, alive, orphanMs, log, said, heldEnv = 'YT_RENDER_LOCK_HELD' }) {
  if (env[heldEnv] === '1' || heldHere.has(lock)) return () => {}
  try {
    fs.mkdirSync(lock)
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    const owner = readOwner(lock)
    if (owner && Number.isInteger(owner.pid) && owner.pid !== process.pid && !alive(owner.pid)) {
      if (takeOver(lock, owner.pid, null, log)) return tryTake(lock, { env, alive, orphanMs, log, said, heldEnv })
    } else if (!owner) {
      const age = ageMs(lock)
      if (age !== null && age >= orphanMs && takeOver(lock, null, orphanMs, log)) {
        log(`the render lock had no owner.json and was ${Math.round(age / 60000)} min old; took it over: ${lock}`)
        return tryTake(lock, { env, alive, orphanMs, log, said, heldEnv })
      }
    }
    said.who = owner ? `${owner.what}, pid ${owner.pid}, since ${owner.since}` : `held by a shell (no owner.json), or by a run that died; taken over after ${Math.round(orphanMs / 60000)} min, or clear it now with: rmdir "${lock}"`
    return null
  }
  try {
    fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, since: new Date().toISOString(), what: said.what }))
  } catch (e) {
    fs.rmSync(lock, { recursive: true, force: true })
    throw e
  }
  heldHere.add(lock)
  return () => {
    heldHere.delete(lock)
    fs.rmSync(lock, { recursive: true, force: true })
  }
}

const ageMs = (dir) => { try { return Date.now() - fs.statSync(dir).mtimeMs } catch { return null } }
// a takeover guard older than this was left by a run that died inside its few milliseconds
const GUARD_MS = 60 * 1000

/**
 * Clears a lock its judged owner (pid, or null for an orphan older than orphanMs) no longer holds. Only the holder of the
 * guard folder (mkdir, atomic) clears anything, and it looks again once it holds the guard, so a lock another process made
 * in between is never touched. The lock folder itself is never renamed. Returns true when the lock is gone, false when
 * another waiter has the guard or the lock changed hands (the caller waits and looks again).
 */
function takeOver(lock, judged, orphanMs) {
  const guard = `${lock}.takeover`
  const age = ageMs(guard)
  if (age !== null && age >= GUARD_MS) fs.rmSync(guard, { recursive: true, force: true })
  try {
    fs.mkdirSync(guard)
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    return false
  }
  try {
    const now = readOwner(lock)
    const same = judged === null ? !now && (ageMs(lock) ?? -1) >= orphanMs : now?.pid === judged
    if (!same) return false
    fs.rmSync(lock, { recursive: true, force: true })
    return true
  } finally {
    fs.rmSync(guard, { recursive: true, force: true })
  }
}

/**
 * Waits for the lock and returns release(). For a caller whose job is async (a scene's build then its render); a sync job
 * uses withRenderLock. Release in a finally. Same waiting, takeover and messages as withRenderLock.
 */
export function acquireRenderLock(what, { dir, env = process.env, wait = sleepMs, alive = pidAlive, log = (m) => process.stderr.write(`${m}\n`), pollMs = POLL_MS, orphanMs = ORPHAN_MS, heavy } = {}) {
  const lock = path.resolve(dir ?? lockDir(env))
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  const said = { what, who: '' }
  let waited = 0
  let last = null
  for (;;) {
    let release = null
    const slots = dir ? 1 : renderSlots(env, lock)
    for (let k = 1; k <= slots && !release; k++) release = tryTake(k === 1 ? lock : `${lock}-${k}`, { env, alive, orphanMs, log, said })
    if (release) {
      // a render is one heavy job too: it also takes one of the shared slots (tools/core/lib/heavy-lock.mjs), after the render lock
      // an explicit lock folder without a `heavy` option is a bare render lock (tests); production callers give no folder
      if (heavy === false || (dir && heavy === undefined)) return release
      let slot
      try {
        slot = acquireHeavySlot(what, { dir: dir ? `${lock}-slots` : undefined, env, wait, alive, log, orphanMs, ...heavy })
      } catch (e) {
        release()
        throw e
      }
      return () => { slot(); release() }
    }
    if (last === null || waited - last >= SAY_EVERY_MS) {
      log(`waiting for the render lock (${said.who}): ${lock}`)
      last = waited
    }
    wait(pollMs)
    waited += pollMs
  }
}

/**
 * Runs `fn` while holding the render lock and returns what it returns. Waits while another live process holds the lock,
 * with one line a minute through `log`. The lock is let go when `fn` ends, also when it throws. Synchronous.
 */
export function withRenderLock(what, fn, opts = {}) {
  const release = acquireRenderLock(what, opts)
  try {
    return fn()
  } finally {
    release()
  }
}

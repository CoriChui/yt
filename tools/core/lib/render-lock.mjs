// One render at a time on this machine, across every session and tool. The lock is a folder (mkdir is atomic), the same
// one the draft scripts take from a shell, so one lock covers both. owner.json inside names who holds it.
// A lock whose process is gone is taken over: the stale folder is renamed away first (one waiter wins the rename), so two
// waiters never both clear it and both render. A lock with no owner.json is taken over after two hours. YT_RENDER_LOCK_HELD=1 means the caller already holds it (a shell that took
// it before npm test or a build), so the job runs without touching the folder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const POLL_MS = 15000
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
function tryTake(lock, { env, alive, orphanMs, log, said }) {
  if (env.YT_RENDER_LOCK_HELD === '1' || heldHere.has(lock)) return () => {}
  try {
    fs.mkdirSync(lock)
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    const owner = readOwner(lock)
    if (owner && Number.isInteger(owner.pid) && owner.pid !== process.pid && !alive(owner.pid)) {
      takeOver(lock, owner.pid)
      return tryTake(lock, { env, alive, orphanMs, log, said })
    }
    if (!owner) {
      const age = ageMs(lock)
      if (age !== null && age >= orphanMs) {
        log(`the render lock has no owner.json and is ${Math.round(age / 60000)} min old; taking it over: ${lock}`)
        takeOver(lock, null)
        return tryTake(lock, { env, alive, orphanMs, log, said })
      }
    }
    said.who = owner ? `${owner.what}, pid ${owner.pid}, since ${owner.since}` : `held by a shell (no owner.json), or by a run that died; taken over after ${Math.round(orphanMs / 60000)} min, or clear it now with: rmdir "${lock}"`
    return null
  }
  heldHere.add(lock)
  fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, since: new Date().toISOString(), what: said.what }))
  return () => {
    heldHere.delete(lock)
    fs.rmSync(lock, { recursive: true, force: true })
  }
}

const ageMs = (dir) => { try { return Date.now() - fs.statSync(dir).mtimeMs } catch { return null } }

/**
 * Clears a lock its judged owner (pid, or null for none) no longer holds. The folder is renamed away, which only one
 * waiter can do, and what was renamed is checked to be the lock that was judged: when another waiter finished its own
 * takeover in between, the live lock now under the name is put back.
 */
function takeOver(lock, judged) {
  const aside = `${lock}.stale-${process.pid}-${Date.now()}`
  try {
    fs.renameSync(lock, aside)
  } catch (e) {
    if (e.code === 'ENOENT') return
    throw e
  }
  const now = readOwner(aside)
  const same = judged === null ? !now : now?.pid === judged
  if (same) {
    fs.rmSync(aside, { recursive: true, force: true })
    return
  }
  try {
    fs.renameSync(aside, lock)
  } catch {
    // a third party made a new lock meanwhile: the folder aside is a live lock's old one; leave it for rmdir rather than delete a live lock's record
  }
}

/**
 * Waits for the lock and returns release(). For a caller whose job is async (a scene's build then its render); a sync job
 * uses withRenderLock. Release in a finally. Same waiting, takeover and messages as withRenderLock.
 */
export function acquireRenderLock(what, { dir, env = process.env, wait = sleepMs, alive = pidAlive, log = (m) => process.stderr.write(`${m}\n`), pollMs = POLL_MS, orphanMs = ORPHAN_MS } = {}) {
  const lock = path.resolve(dir ?? lockDir(env))
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  const said = { what, who: '' }
  let waited = 0
  let last = null
  for (;;) {
    const release = tryTake(lock, { env, alive, orphanMs, log, said })
    if (release) return release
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

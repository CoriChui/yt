// One render at a time on this machine, across every session and tool. The lock is a folder (mkdir is atomic), the same
// one the draft scripts take from a shell, so one lock covers both. owner.json inside names who holds it.
// A lock whose process is gone is taken over. YT_RENDER_LOCK_HELD=1 means the caller already holds it (a shell that took
// it before npm test or a build), so the job runs without touching the folder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const POLL_MS = 15000
const SAY_EVERY_MS = 60000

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
 * Runs `fn` while holding the render lock and returns what it returns. Waits while another live process holds the lock,
 * with one line a minute through `log`. The lock is let go when `fn` ends, also when it throws. Synchronous.
 */
export function withRenderLock(what, fn, { dir, env = process.env, wait = sleepMs, alive = pidAlive, log = (m) => process.stderr.write(`${m}\n`), pollMs = POLL_MS } = {}) {
  const lock = path.resolve(dir ?? lockDir(env))
  if (env.YT_RENDER_LOCK_HELD === '1' || heldHere.has(lock)) return fn()
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  let waited = 0
  let said = null
  for (;;) {
    try {
      fs.mkdirSync(lock)
      break
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
    const owner = readOwner(lock)
    if (owner && Number.isInteger(owner.pid) && owner.pid !== process.pid && !alive(owner.pid)) {
      fs.rmSync(lock, { recursive: true, force: true })
      continue
    }
    if (said === null || waited - said >= SAY_EVERY_MS) {
      const who = owner ? `${owner.what}, pid ${owner.pid}, since ${owner.since}` : 'held by a shell'
      log(`waiting for the render lock (${who}): ${lock}`)
      said = waited
    }
    wait(pollMs)
    waited += pollMs
  }
  heldHere.add(lock)
  try {
    fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, since: new Date().toISOString(), what }))
    return fn()
  } finally {
    heldHere.delete(lock)
    fs.rmSync(lock, { recursive: true, force: true })
  }
}

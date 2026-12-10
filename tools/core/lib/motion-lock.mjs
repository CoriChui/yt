// A lock on one motion.json, so two motion designers (or a designer and a yt writer) in one video folder never write it
// at once. The lock is a folder next to the file, `.motion.json.lock` (mkdir is atomic), with owner.json inside:
// { who, pid, at }. It is held across separate commands (`yt motion lock take`, edit, `yt motion lock release`), so it
// has no live-process check: a lock older than staleMs (10 minutes) is taken over, and `take` by the same holder renews it.
// A stale lock is renamed away first, so two waiters never both clear it and both take it.
// YT_MOTION_LOCK_WAIT_S changes how long a yt writer waits (30 s). YT_MOTION_LOCK_WHO names the holder of a lock taken by hand: a yt writer run by that holder goes on without
// taking the lock again, so a designer who holds it can still run `yt motion use`.
import fs from 'node:fs'
import path from 'node:path'

export const STALE_MS = 10 * 60 * 1000
export const WAIT_MS = 30 * 1000

/** The lock folder of a motion list file. */
export const lockPathOf = (file) => path.join(path.dirname(path.resolve(file)), `.${path.basename(file)}.lock`)

const nap = new Int32Array(new SharedArrayBuffer(4))
const sleep = (ms) => Atomics.wait(nap, 0, 0, ms)

const readOwner = (lock) => { try { return JSON.parse(fs.readFileSync(path.join(lock, 'owner.json'), 'utf8')) } catch { return null } }

/** Who holds the lock now: { who, pid, at, ageMs, stale } or null when it is free. */
export function lockStatus(file, { now = Date.now, staleMs = STALE_MS } = {}) {
  const lock = lockPathOf(file)
  if (!fs.existsSync(lock)) return null
  const o = readOwner(lock)
  let at = o?.at
  if (!at) { try { at = fs.statSync(lock).mtimeMs } catch { return null } }
  const ageMs = now() - at
  return { who: o?.who ?? 'unknown', pid: o?.pid ?? null, at, ageMs, stale: ageMs > staleMs }
}

const describe = (s) => `held by ${s.who} for ${Math.round(s.ageMs / 1000)} s`

/**
 * Takes the lock and returns release(). Waits up to waitMs for a holder to let go; a lock older than staleMs is taken over.
 * Throws a plain sentence when it stays taken. The same `who` taking it again renews it. Tests inject now and sleep.
 */
export function takeMotionLock(file, { who = process.env.YT_MOTION_LOCK_WHO || `pid-${process.pid}`, waitMs = process.env.YT_MOTION_LOCK_WAIT_S ? Number(process.env.YT_MOTION_LOCK_WAIT_S) * 1000 : WAIT_MS, staleMs = STALE_MS, now = Date.now, wait = sleep } = {}) {
  const lock = lockPathOf(file)
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  const until = now() + waitMs
  const mine = () => fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({ who, pid: process.pid, at: now() }))
  const release = () => {
    const o = readOwner(lock)
    if (o && o.who !== who) return false
    const gone = `${lock}.gone-${process.pid}-${now()}`
    try { fs.renameSync(lock, gone); fs.rmSync(gone, { recursive: true, force: true }) } catch { return false }
    return true
  }
  for (;;) {
    try {
      fs.mkdirSync(lock)
      mine()
      return release
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
    const s = lockStatus(file, { now, staleMs })
    if (!s) continue
    if (s.who === who) { mine(); return release }
    if (s.stale) {
      try {
        const gone = `${lock}.gone-${process.pid}-${now()}`
        fs.renameSync(lock, gone)
        fs.rmSync(gone, { recursive: true, force: true })
      } catch { /* another waiter cleared it first */ }
      continue
    }
    if (now() >= until) throw new Error(`${path.basename(file)} is locked, ${describe(s)}. Wait for it, or if its holder is gone: yt motion lock release --force (a lock older than ${Math.round(staleMs / 60000)} min is taken over on its own)`)
    wait(Math.min(100, Math.max(1, until - now())))
  }
}

/** Runs fn() with the lock on file held, and releases it after. A holder named in YT_MOTION_LOCK_WHO runs without taking it again. */
export function withMotionLock(file, fn, opts = {}) {
  const who = process.env.YT_MOTION_LOCK_WHO
  if (who && lockStatus(file)?.who === who && !lockStatus(file)?.stale) return fn()
  const release = takeMotionLock(file, opts)
  try { return fn() } finally { release() }
}

/** Frees the lock. Only its holder may, unless force. Returns what it did: 'free', 'released' or throws. */
export function releaseMotionLock(file, { who = process.env.YT_MOTION_LOCK_WHO, force = false } = {}) {
  const lock = lockPathOf(file)
  const s = lockStatus(file)
  if (!s) return 'free'
  if (!force && !s.stale && who !== s.who) throw new Error(`${path.basename(file)} is locked by ${s.who}, not by ${who ?? 'you'}. Pass --who ${s.who}, or --force if you know its holder is gone`)
  const gone = `${lock}.gone-${process.pid}-${Date.now()}`
  fs.renameSync(lock, gone)
  fs.rmSync(gone, { recursive: true, force: true })
  return 'released'
}

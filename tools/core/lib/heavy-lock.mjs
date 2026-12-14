// At most two heavy jobs at once on this machine, across every session: renders, proxy builds, draft assembly and full
// test runs. A slot is a folder (mkdir is atomic) with an owner.json, the same way as the render lock (render-lock.mjs),
// and a slot whose process is gone is taken over. A render takes the render lock first (still one render at a time) and
// then a slot. YT_HEAVY_LOCK_HELD=1 means the caller already holds a slot (npm test sets it for what it starts).
// Before heavy work the load is looked at: while the 1-minute load average is above the limit the job waits, up to a cap,
// then it warns and goes on, so a busy machine slows a job down but never freezes it.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { lockDir, renderSlots, pidAlive, sleepMs, tryTake } from './render-lock.mjs'

const DEFAULT_MAX = 2
const POLL_MS = 5000
const SAY_EVERY_MS = 60000
const ORPHAN_MS = 2 * 3600 * 1000
// the 1-minute load average above which heavy work waits (6 performance and 12 efficiency cores here)
export const LOAD_LIMIT = 18
const LOAD_WAIT_MS = 3 * 60 * 1000
const LOAD_POLL_MS = 10000

/** The slot folder: YT_HEAVY_LOCK, else a sibling of the render lock folder. */
export function heavyDir(env = process.env, home = os.homedir()) {
  return env.YT_HEAVY_LOCK || path.join(path.dirname(lockDir(env, home)), '.heavy-slots')
}

/** How many heavy jobs may run at once: YT_HEAVY_MAX when it is a positive whole number, else 2. */
export function maxSlots(env = process.env) {
  const n = Number(env.YT_HEAVY_MAX)
  // with more render slots allowed (render-slots file), every render still needs a heavy slot
  return Number.isInteger(n) && n > 0 ? n : Math.max(DEFAULT_MAX, renderSlots(env))
}

const inSlot = new Set()
const readOwner = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')) } catch { return null } }

/**
 * Waits while the 1-minute load is above `max`, one line to `log` when it starts, for at most `maxWaitMs`; then warns and
 * returns. Returns { waitedMs, high } (high: still above the limit when it gave up).
 */
export function loadCheck({ max = LOAD_LIMIT, load = () => os.loadavg()[0], wait = sleepMs, log = (m) => process.stderr.write(`${m}\n`), pollMs = LOAD_POLL_MS, maxWaitMs = LOAD_WAIT_MS } = {}) {
  let waitedMs = 0
  let now = load()
  if (now <= max) return { waitedMs, high: false }
  log(`load ${now.toFixed(1)} is above ${max}; waiting for it to drop before the heavy job (at most ${Math.round(maxWaitMs / 1000)} s)`)
  while (now > max && waitedMs < maxWaitMs) {
    wait(pollMs)
    waitedMs += pollMs
    now = load()
  }
  if (now > max) {
    log(`load is still ${now.toFixed(1)} after ${Math.round(waitedMs / 1000)} s; going on anyway`)
    return { waitedMs, high: true }
  }
  return { waitedMs, high: false }
}

/**
 * Waits for a free slot and returns release(). `load: false` skips the load check; an object passes its options on.
 * A process that holds a slot already shares it for a nested job.
 */
export function acquireHeavySlot(what, { dir, env = process.env, wait = sleepMs, alive = pidAlive, log = (m) => process.stderr.write(`${m}\n`), pollMs = POLL_MS, orphanMs = ORPHAN_MS, load = {} } = {}) {
  const base = path.resolve(dir ?? heavyDir(env))
  // this process holds a slot already (in this folder): a nested job shares it, whichever slot it is
  if (inSlot.has(base) || env.YT_HEAVY_LOCK_HELD === '1') return () => {}
  fs.mkdirSync(base, { recursive: true })
  const n = maxSlots(env)
  let waited = 0
  let last = null
  for (;;) {
    for (let i = 0; i < n; i++) {
      const said = { what, who: '' }
      const release = tryTake(path.join(base, `slot-${i}`), { env, alive, orphanMs, log, said, heldEnv: 'YT_HEAVY_LOCK_HELD' })
      if (release) {
        inSlot.add(base)
        if (load !== false) {
          try { loadCheck({ wait, log, ...load }) } catch (e) { inSlot.delete(base); release(); throw e }
        }
        return () => { inSlot.delete(base); release() }
      }
    }
    if (last === null || waited - last >= SAY_EVERY_MS) {
      const held = []
      for (let i = 0; i < n; i++) {
        const o = readOwner(path.join(base, `slot-${i}`))
        held.push(o ? `${o.what}, pid ${o.pid}, since ${o.since}` : 'a shell, no owner.json')
      }
      log(`waiting for a heavy-job slot (${n} of ${n} taken: ${held.join('; ')}): ${base}. A hand script takes a slot with: yt job run --heavy --owner <tag> -- <cmd>`)
      last = waited
    }
    wait(pollMs)
    waited += pollMs
  }
}

/** Runs `fn` (sync) in a heavy slot and returns what it returns; the slot is let go when it ends, also on a throw. */
export function withHeavy(what, fn, opts = {}) {
  const release = acquireHeavySlot(what, opts)
  try {
    return fn()
  } finally {
    release()
  }
}

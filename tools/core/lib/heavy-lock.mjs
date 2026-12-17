// At most two heavy jobs at once on this machine, across every session: renders, proxy builds, draft assembly and full
// test runs. A slot is a folder (mkdir is atomic) with an owner.json, the same way as the render lock (render-lock.mjs),
// and a slot whose process is gone is taken over. A render takes the render lock first (still one render at a time) and
// then a slot. YT_HEAVY_LOCK_HELD=1 means the caller already holds a slot (npm test sets it for what it starts).
// There is no load-average wait: the slot count is the limit, and the caller's own priority (taskpolicy) does the rest.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { lockDir, renderSlots, pidAlive, sleepMs, tryTake } from './render-lock.mjs'

const DEFAULT_MAX = 2
const POLL_MS = 5000
const SAY_EVERY_MS = 60000
const ORPHAN_MS = 2 * 3600 * 1000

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
// the slot folders this process holds, so a second slot taken on purpose (tryExtraHeavySlot) is never one it has already
const heldSlots = new Set()
const readOwner = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')) } catch { return null } }

/**
 * Waits for a free slot and returns release().
 * A process that holds a slot already shares it for a nested job.
 */
export function acquireHeavySlot(what, { dir, env = process.env, wait = sleepMs, alive = pidAlive, log = (m) => process.stderr.write(`${m}\n`), pollMs = POLL_MS, orphanMs = ORPHAN_MS } = {}) {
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
      const lock = path.join(base, `slot-${i}`)
      const release = tryTake(lock, { env, alive, orphanMs, log, said, heldEnv: 'YT_HEAVY_LOCK_HELD' })
      if (release) {
        inSlot.add(base)
        heldSlots.add(lock)
        return () => { inSlot.delete(base); heldSlots.delete(lock); release() }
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

/**
 * A second slot for a process that already holds one and wants to run two jobs side by side (yt refs deep builds two
 * videos at once). Never waits: returns release() when a slot this process does not hold is free, else null. Under
 * YT_HEAVY_LOCK_HELD=1 the caller can't know how many slots its parent holds, so it gets none.
 */
export function tryExtraHeavySlot(what, { dir, env = process.env, alive = pidAlive, log = (m) => process.stderr.write(`${m}\n`), orphanMs = ORPHAN_MS } = {}) {
  if (env.YT_HEAVY_LOCK_HELD === '1') return null
  const base = path.resolve(dir ?? heavyDir(env))
  fs.mkdirSync(base, { recursive: true })
  const n = maxSlots(env)
  for (let i = 0; i < n; i++) {
    const lock = path.join(base, `slot-${i}`)
    if (heldSlots.has(lock)) continue
    const release = tryTake(lock, { env, alive, orphanMs, log, said: { what, who: '' }, heldEnv: 'YT_HEAVY_LOCK_HELD' })
    if (release) {
      heldSlots.add(lock)
      return () => { heldSlots.delete(lock); release() }
    }
  }
  return null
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

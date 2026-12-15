// Codex call throttling: a process-wide cap on calls in flight (a lock-file semaphore shared by every yt process) and the
// retry schedule for a rate burst (a Codex "429 Too Many Requests"). A burst is not the plan's usage limit: it clears in
// seconds to minutes, so the same call is retried and the backend is never marked out.
// Slots: ~/.local/share/yt/codex-slots/slot-N (YT_CODEX_SLOTS_DIR), N < YT_CODEX_MAX_INFLIGHT (default 3). A slot file
// holds the pid of its owner; a slot whose owner is gone is taken over.
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { statePath } from './state.mjs'

export const DEFAULT_MAX_INFLIGHT = 3
/** Seconds to wait before retry 1, 2, 3 and 4 of a rate burst, before jitter. */
export const BURST_BACKOFF_MS = [15_000, 30_000, 60_000, 120_000]

/** A real plan usage limit, in Codex's words. A rate burst never matches this. */
export const USAGE_RE = /usage limit|limit reached|hit your (usage )?limit/i
/** A short burst limit: a 429, "Too Many Requests", Codex's "Reconnecting... exceeded retry limit", a rate limit. */
export const BURST_RE = /\b429\b|too many requests|reconnecting\.\.\.|exceeded retry limit|rate.limit/i

/** 'usage' for a plan limit, 'burst' for a rate burst, else null. A message with both is a usage limit. */
export function classify(msg) {
  const t = String(msg ?? '')
  if (USAGE_RE.test(t)) return 'usage'
  return BURST_RE.test(t) ? 'burst' : null
}

/** The wait before retry `attempt` (0-based): the schedule value, jittered by +-25%. YT_CODEX_BACKOFF_MS="a,b,c" replaces the schedule. */
export function backoffMs(attempt, env = process.env, rand = Math.random) {
  const list = env.YT_CODEX_BACKOFF_MS ? env.YT_CODEX_BACKOFF_MS.split(',').map(Number).filter((n) => n >= 0) : BURST_BACKOFF_MS
  const base = list[Math.min(attempt, list.length - 1)] ?? 0
  return Math.round(base * (0.75 + rand() * 0.5))
}

/** How many retries a burst gets: one per schedule entry. */
export const burstRetries = (env = process.env) => (env.YT_CODEX_BACKOFF_MS ? env.YT_CODEX_BACKOFF_MS.split(',').filter((x) => x !== '').length : BURST_BACKOFF_MS.length)

export const maxInflight = (env = process.env) => {
  const n = Number(env.YT_CODEX_MAX_INFLIGHT)
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MAX_INFLIGHT
}

export const slotsDir = (env = process.env) => env.YT_CODEX_SLOTS_DIR || join(dirname(statePath(env)), 'codex-slots')

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function tryTake(file) {
  try {
    const fd = openSync(file, 'wx')
    writeSync(fd, String(process.pid))
    closeSync(fd)
    return true
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  let pid = NaN
  try {
    pid = Number(readFileSync(file, 'utf8').trim())
  } catch {
    return false
  }
  if (Number.isInteger(pid) && pid > 0 && alive(pid)) return false
  // the owner is gone: take the slot over. Two takers may race; the one whose unlink-then-create wins keeps it.
  try {
    unlinkSync(file)
  } catch {
    /* another taker got there first */
  }
  try {
    const fd = openSync(file, 'wx')
    writeSync(fd, String(process.pid))
    closeSync(fd)
    return true
  } catch {
    return false
  }
}

/** Waits for a free slot and resolves a release function (safe to call twice). */
export async function acquireSlot({ env = process.env, pollMs = 200 } = {}) {
  const dir = slotsDir(env)
  mkdirSync(dir, { recursive: true })
  const max = maxInflight(env)
  for (;;) {
    for (let i = 0; i < max; i++) {
      const file = join(dir, `slot-${i}`)
      if (tryTake(file)) {
        let released = false
        const release = () => {
          if (released) return
          released = true
          process.removeListener('exit', release)
          try {
            if (readFileSync(file, 'utf8').trim() === String(process.pid)) unlinkSync(file)
          } catch {
            /* gone */
          }
        }
        process.on('exit', release)
        return release
      }
    }
    await sleep(pollMs + Math.random() * pollMs)
  }
}

/** Runs fn while holding a slot. */
export async function withSlot(fn, opts) {
  const release = await acquireSlot(opts)
  try {
    return await fn()
  } finally {
    release()
  }
}

/** The error of a rate burst that outlasted every retry. Not a LimitError: the backend is not marked out, nothing falls back. */
export class RateBurstError extends Error {
  constructor(msg, tries) {
    super(`codex rate burst (429), still refused after ${tries} tries: ${String(msg).slice(0, 160)}. The plan limit is not reached; run it again in a few minutes.`)
    this.name = 'RateBurstError'
    this.burst = true
  }
}

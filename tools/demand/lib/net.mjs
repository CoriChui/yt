// Polite network helpers for yt demand: one call a second, a day's cache, a clear error on a 429.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { writeJsonAtomic } from '../../outliers/lib/cache.mjs'

const DAY = 24 * 3600 * 1000

/** A 429 from Google: the caller tells the owner to wait, it never hammers. */
export class RateLimited extends Error {
  constructor(what) {
    super(`${what} answered 429 (too many requests). Wait a few minutes and run again; answers already fetched are cached for a day.`)
    this.name = 'RateLimited'
  }
}

export const cacheDir = () => process.env.YT_DEMAND_CACHE || path.join(os.homedir(), '.local', 'share', 'yt', 'demand')

const fileFor = (dir, key) => path.join(dir, `${Buffer.from(key).toString('base64url').slice(0, 120)}.json`)

/** The cached value for key when it is under a day old (or maxAgeMs), else null. */
export function readCache(key, { dir = cacheDir(), maxAgeMs = DAY, now = Date.now } = {}) {
  const f = fileFor(dir, key)
  try {
    const { at, value } = JSON.parse(fs.readFileSync(f, 'utf8'))
    return now() - at < maxAgeMs ? value : null
  } catch {
    return null
  }
}

export function writeCache(key, value, { dir = cacheDir(), now = Date.now } = {}) {
  writeJsonAtomic(fileFor(dir, key), { at: now(), value })
}

/** Runs fn at least minGapMs after the previous call made through the same pacer. */
export function makePacer({ minGapMs = 1000, sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now } = {}) {
  let last = 0
  return async () => {
    const wait = last + minGapMs - now()
    if (last && wait > 0) await sleep(wait)
    last = now()
  }
}

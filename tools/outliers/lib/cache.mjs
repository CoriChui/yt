// The yt-dlp answer cache. A file is written to a temp name and renamed into place, so an
// interrupted run never leaves half a cache file that a later run would read.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const DAY = 24 * 3600 * 1000

/** Writes v as JSON to file, whole or not at all. write is a seam for tests. */
export function writeJsonAtomic(file, v, { write = fs.writeFileSync } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  try {
    write(tmp, JSON.stringify(v))
    fs.renameSync(tmp, file)
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    throw e
  }
}

/** JSON from cache if younger than maxAgeDays and written at or after `since` (ms), else from fn() (a null answer is not cached). */
export function cached(file, maxAgeDays, fn, { since = 0 } = {}) {
  if (fs.existsSync(file)) {
    const t = fs.statSync(file).mtimeMs
    if (Date.now() - t < maxAgeDays * DAY && t >= since) return JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  const v = fn()
  if (v !== null) writeJsonAtomic(file, v)
  return v
}

/** Where a channel's video listing is cached. Shared by the scout and yt refs, so one listing serves both. */
export function channelCacheFile(cacheDir, channelUrl, limit) {
  const key = crypto.createHash('sha256').update(channelUrl + (limit ?? 'all')).digest('hex').slice(0, 12)
  return path.join(cacheDir, `channel-${key}.json`)
}

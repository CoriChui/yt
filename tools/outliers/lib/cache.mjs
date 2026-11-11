// The yt-dlp answer cache. A file is written to a temp name and renamed into place, so an
// interrupted run never leaves half a cache file that a later run would read.
import fs from 'node:fs'
import path from 'node:path'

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

/** JSON from cache if younger than maxAgeDays, else from fn() (a null answer is not cached). */
export function cached(file, maxAgeDays, fn) {
  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < maxAgeDays * DAY) return JSON.parse(fs.readFileSync(file, 'utf8'))
  const v = fn()
  if (v !== null) writeJsonAtomic(file, v)
  return v
}

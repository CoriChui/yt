// A manifest of the media files a frozen video uses: path, size, mtime and a hash. It answers one question later,
// "is this still the same footage?", without copying gigabytes. Files under 50 MB get a full sha256. Bigger files get
// the sha256 of their first and last 1 MB (plus the size and mtime), which is enough to catch a re-render under the same name.
import { createHash } from 'node:crypto'
import { closeSync, openSync, readSync, statSync } from 'node:fs'

export const FULL_HASH_LIMIT = 50 * 1024 * 1024
export const EDGE_BYTES = 1024 * 1024

/** The real stat: { size, mtimeMs }. Throws when the file is not there. */
export const defaultStat = (file) => {
  const s = statSync(file)
  return { size: s.size, mtimeMs: s.mtimeMs }
}

/** The real hash. mode 'full' hashes the whole file, 'edges' the first and last 1 MB. */
export const defaultHash = (file, mode) => {
  const h = createHash('sha256')
  const fd = openSync(file, 'r')
  try {
    const size = statSync(file).size
    const buf = Buffer.alloc(EDGE_BYTES)
    const read = (from, to) => {
      for (let pos = from; pos < to;) {
        const n = readSync(fd, buf, 0, Math.min(buf.length, to - pos), pos)
        if (n <= 0) break
        h.update(buf.subarray(0, n))
        pos += n
      }
    }
    if (mode === 'full') read(0, size)
    else {
      read(0, Math.min(EDGE_BYTES, size))
      read(Math.max(EDGE_BYTES, size - EDGE_BYTES), size)
    }
  } finally {
    closeSync(fd)
  }
  return h.digest('hex')
}

const modeFor = (size) => (size < FULL_HASH_LIMIT ? 'full' : 'edges')

/** One entry per file; a file that is not there is recorded as { path, missing: true }. stat(file) gives { size, mtimeMs } and throws when the file is missing; hash(file, mode) gives a hex string. */
export function buildManifest(files, { stat = defaultStat, hash = defaultHash } = {}) {
  const out = []
  for (const path of files) {
    let st
    try {
      st = stat(path)
    } catch {
      out.push({ path, missing: true })
      continue
    }
    const { size, mtimeMs } = st
    const full = size < FULL_HASH_LIMIT
    out.push({ path, size, mtimeMs, hash: hash(path, modeFor(size)), full })
  }
  return { files: out }
}

/**
 * Checks the files against a manifest. missing: the file was there at snapshot time and is gone. A file that was already missing
 * at snapshot time stays quiet while it is absent and is changed once it appears. changed: the size differs, the hash differs, or (for a
 * file that was only edge-hashed) the mtime differs, since a re-render of a big file can keep the same edges.
 */
export function checkManifest(manifest, { stat = defaultStat, hash = defaultHash } = {}) {
  const missing = []
  const changed = []
  for (const e of manifest.files) {
    let now = null
    try {
      now = stat(e.path)
    } catch {
      if (!e.missing) missing.push(e.path)
      continue
    }
    if (e.missing) {
      changed.push(e.path)
      continue
    }
    if (now.size !== e.size || (!e.full && now.mtimeMs !== e.mtimeMs) || hash(e.path, e.full ? 'full' : 'edges') !== e.hash) changed.push(e.path)
  }
  return { missing, changed }
}

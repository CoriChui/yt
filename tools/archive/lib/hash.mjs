import crypto from 'node:crypto'
import fs from 'node:fs'

const CHUNK = 8 << 20

/** The md5 of a file, read through once. */
export function md5File(file) {
  const h = crypto.createHash('md5')
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
  try {
    const buf = Buffer.allocUnsafe(CHUNK)
    for (let n; (n = fs.readSync(fd, buf, 0, CHUNK, null)) > 0;) h.update(buf.subarray(0, n))
  } finally {
    fs.closeSync(fd)
  }
  return h.digest('hex')
}

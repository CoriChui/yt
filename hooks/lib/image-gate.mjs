// Big pictures in helper agents (owner, 2026-12-07, after the token study: agents read 19,100 images in a week).
// An image stays in the context and is re-read with every later message: a 1920 px still cost about 3,500 tokens there,
// three to five plain steps. The cost follows the pixel count, so inside a helper agent a Read of a PNG, JPEG or WebP with
// more pixels than a 1280x720 frame (MAX_PIXELS) is refused with the command that makes a smaller copy. A wide strip of
// small frames (1920x360) is cheap and goes through. A crop shows a detail at full size for the same price. Main sessions and
// any file whose size can't be read go through. It never blocks on an error.
import { closeSync, openSync, readSync } from 'node:fs'
import { extname } from 'node:path'

export const MAX_PIXELS = 1280 * 720
const HEAD = 256 * 1024

function head(file) {
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.alloc(HEAD)
    const n = readSync(fd, buf, 0, HEAD, 0)
    return buf.subarray(0, n)
  } finally {
    closeSync(fd)
  }
}

/** { width, height } of a PNG, JPEG or WebP from its first bytes, or null. */
export function imageSize(file) {
  const b = head(file)
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
  if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16)
    if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) }
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
    if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) } }
    return null
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue }
      const m = b[i + 1]
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) }
      i += 2 + b.readUInt16BE(i + 2)
    }
  }
  return null
}

const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp'])

/** The verdict for a Read: { decision: 'allow' } or { decision: 'deny', reason }. */
export function decideRead(input) {
  const file = input?.tool_input?.file_path
  if (!input?.agent_id || typeof file !== 'string' || !IMAGE.has(extname(file).toLowerCase())) return { decision: 'allow' }
  let size = null
  try { size = imageSize(file) } catch {}
  if (!size || size.width * size.height <= MAX_PIXELS) return { decision: 'allow' }
  const side = Math.floor(Math.max(size.width, size.height) * Math.sqrt(MAX_PIXELS / (size.width * size.height)))
  const small = file.replace(/(\.[^./]+)$/, `-small$1`)
  return {
    decision: 'deny',
    reason: `yt: ${size.width}x${size.height} is more pixels than a 1280x720 frame, and an image is re-read with every later message. Read a smaller copy: sips -Z ${side} '${file}' --out '${small}'. For a detail at full size, crop it (sips -c <h> <w> --cropOffset <y> <x>). Several frames: one contact sheet, not one Read each.`,
  }
}

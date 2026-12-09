// A small PNG reader for screenshots: 8-bit grey, RGB, grey+alpha or RGBA, not interlaced. Enough for the clock crops
// Chrome hands back, with no native module and no Python.
import { inflateSync } from 'node:zlib'

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 }

/** { width, height, channels, data } from the bytes of a PNG file. Throws on a kind it does not read. */
export function decodePng(bytes) {
  const buf = Buffer.from(bytes)
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG')
  let width = 0
  let height = 0
  let channels = 0
  const parts = []
  for (let at = 8; at < buf.length;) {
    const len = buf.readUInt32BE(at)
    const type = buf.toString('latin1', at + 4, at + 8)
    const body = buf.subarray(at + 8, at + 8 + len)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      const depth = body[8]
      channels = CHANNELS[body[9]]
      if (depth !== 8 || !channels || body[12] !== 0) throw new Error(`PNG kind not read here (depth ${depth}, colour type ${body[9]}, interlace ${body[12]})`)
    } else if (type === 'IDAT') parts.push(body)
    else if (type === 'IEND') break
    at += 12 + len
  }
  const raw = inflateSync(Buffer.concat(parts))
  const stride = width * channels
  const data = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const row = y * stride
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? data[row + x - channels] : 0
      const b = y ? data[row - stride + x] : 0
      const c = y && x >= channels ? data[row - stride + x - channels] : 0
      let v = raw[src + x]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      data[row + x] = v & 255
    }
  }
  return { width, height, channels, data }
}

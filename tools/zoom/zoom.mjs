#!/usr/bin/env node
// yt zoom <in.mp4> <out.mp4> (--key r:200-255,g:60-170,b:0-90 | --rect x,y,w,h) [--zoom 4] [--offset dx,dy]
//         [--smooth 0.5] [--ignore-top 0] [--min-pixels 30] [--crf 16]
// A tracked close-up of a gameplay clip: finds the hero in each frame by a colour key (or takes a fixed rect), smooths the
// path with a moving average (--smooth seconds), crops 1/zoom of the frame around it and scales it back up with
// nearest-neighbour, so pixel art stays sharp. Output: H.264 yuv420p, tv range, same size and frame rate as the source, no audio.
// How-to: docs/how-to/zoom-on-the-hero.md.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cropOrigin, cropSize, fillMissing, findHero, parseKey, parseOffset, parseRect, rectCentre, smoothPath } from './lib/track.mjs'

const USAGE = 'usage: yt zoom <in.mp4> <out.mp4> (--key r:200-255,g:60-170,b:0-90 | --rect x,y,w,h) [--zoom 4] [--offset dx,dy] [--smooth 0.5] [--ignore-top 0] [--min-pixels 30] [--crf 16]'
const VALUE = ['key', 'rect', 'zoom', 'offset', 'smooth', 'ignore-top', 'min-pixels', 'crf']

function parseArgs(argv) {
  const o = { files: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { o.files.push(a); continue }
    const k = a.slice(2)
    if (!VALUE.includes(k)) throw new Error(`unknown option ${a}`)
    if (argv[i + 1] === undefined) throw new Error(`${a} needs a value`)
    o[k] = argv[++i]
  }
  return o
}

function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-of', 'json', file], { encoding: 'utf8' })
  if (r.error) throw new Error(`ffprobe not found (brew install ffmpeg): ${r.error.message}`)
  if (r.status !== 0) throw new Error(`ffprobe could not read ${file}: ${r.stderr.trim().split('\n').at(-1)}`)
  const s = JSON.parse(r.stdout).streams?.[0]
  if (!s) throw new Error(`${file} has no video stream`)
  const [n, d] = s.r_frame_rate.split('/').map(Number)
  return { w: s.width, h: s.height, fps: s.r_frame_rate, fpsNum: n / (d || 1) }
}

// Every frame of the file as rgb24 bytes, one at a time. The decoder runs at utility priority.
async function* frames(file, w, h) {
  const size = w * h * 3
  const p = spawn('taskpolicy', ['-c', 'utility', 'ffmpeg', '-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-threads', '8', '-'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let err = ''
  p.stderr.on('data', (d) => { err += d })
  let buf = Buffer.alloc(0)
  for await (const chunk of p.stdout) {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk
    while (buf.length >= size) {
      yield buf.subarray(0, size)
      buf = buf.subarray(size)
    }
  }
  const code = await new Promise((res) => (p.exitCode !== null ? res(p.exitCode) : p.on('close', res)))
  if (code !== 0) throw new Error(`ffmpeg could not decode ${file}: ${err.trim().split('\n').at(-1)}`)
}

export async function main(argv) {
  let o
  try { o = parseArgs(argv) } catch (e) { console.error(`yt zoom: ${e.message}\n${USAGE}`); return 2 }
  try {
    if (o.files.length !== 2) throw new Error(USAGE)
    if (!!o.key === !!o.rect) throw new Error('give exactly one of --key and --rect')
    const [src, dst] = o.files.map((f) => resolve(f))
    if (!existsSync(src)) throw new Error(`no such file: ${src}`)
    const zoom = o.zoom === undefined ? 4 : Number(o.zoom)
    const smoothSec = o.smooth === undefined ? 0.5 : Number(o.smooth)
    if (!(smoothSec >= 0)) throw new Error('--smooth needs seconds, 0 or more')
    const crf = o.crf === undefined ? 16 : Number(o.crf)
    if (!Number.isInteger(crf) || crf < 0 || crf > 51) throw new Error('--crf needs a whole number from 0 to 51')
    const key = o.key ? parseKey(o.key) : null
    const rect = o.rect ? parseRect(o.rect) : null
    const [dx, dy] = o.offset ? parseOffset(o.offset) : [0, 0]
    const ignoreTop = o['ignore-top'] === undefined ? 0 : Number(o['ignore-top'])
    const minPixels = o['min-pixels'] === undefined ? 30 : Number(o['min-pixels'])
    const { w, h, fps, fpsNum } = probe(src)
    const { cw, ch } = cropSize(w, h, zoom)

    // pass 1: where is the hero in each frame
    const found = []
    for await (const f of frames(src, w, h)) found.push(key ? findHero(f, w, h, key, { ignoreTop, minPixels }) : rectCentre(rect))
    if (!found.length) throw new Error(`${src} has no frames`)
    const { path, missed } = fillMissing(found, { x: w / 2, y: h / 2 })
    if (missed === found.length) throw new Error('the colour key matched nothing in any frame; check --key and --ignore-top')
    const smooth = smoothPath(path, smoothSec * fpsNum).map((p) => ({ x: p.x + dx, y: p.y + dy }))

    // pass 2: crop each frame around the smoothed path and encode
    const enc = spawn('taskpolicy', ['-c', 'utility', 'ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${cw}x${ch}`, '-r', fps, '-i', '-',
      '-vf', `scale=${w}:${h}:flags=neighbor,setsar=1,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`,
      '-an', '-threads', '8', '-c:v', 'libx264', '-preset', 'faster', '-crf', String(crf), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-movflags', '+faststart', dst],
    { stdio: ['pipe', 'inherit', 'inherit'] })
    const done = new Promise((res) => enc.on('close', res))
    enc.stdin.on('error', () => {})
    const crop = Buffer.alloc(cw * ch * 3)
    let i = 0
    for await (const f of frames(src, w, h)) {
      const p = smooth[Math.min(i++, smooth.length - 1)]
      const o2 = cropOrigin(p.x, p.y, cw, ch, w, h)
      for (let row = 0; row < ch; row++) f.copy(crop, row * cw * 3, ((o2.y + row) * w + o2.x) * 3, ((o2.y + row) * w + o2.x + cw) * 3)
      if (!enc.stdin.write(crop)) await new Promise((res) => enc.stdin.once('drain', res))
    }
    enc.stdin.end()
    const code = await done
    if (code !== 0) throw new Error('ffmpeg could not encode the close-up')
    const xs = smooth.map((p) => p.x)
    const ys = smooth.map((p) => p.y)
    console.log(`frames ${smooth.length}, hero missed in ${missed}, x ${Math.round(Math.min(...xs))}-${Math.round(Math.max(...xs))}, y ${Math.round(Math.min(...ys))}-${Math.round(Math.max(...ys))}, ${zoom}x (${cw}x${ch} -> ${w}x${h}): ${dst}`)
    return 0
  } catch (e) {
    console.error(`yt zoom: ${e.message}`)
    return 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)))

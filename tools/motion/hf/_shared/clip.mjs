// A video clip as frames a scene can draw: its length and size by ffprobe, and one PNG per shot frame by ffmpeg.
// Shot frame n shows clip time start + n / fps, so a texture and a full-frame picture stay on one clock.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/** { seconds, width, height, fps } of a video file, or a thrown sentence when it can't be read. */
export function clipInfo(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', file], { encoding: 'utf8' })
  try {
    const j = JSON.parse(r.stdout)
    const s = j.streams[0]
    const [n, d] = String(s.r_frame_rate).split('/').map(Number)
    const out = { seconds: Number(j.format.duration), width: s.width, height: s.height, fps: n / (d || 1) }
    if (!(out.seconds > 0 && out.width > 0 && out.height > 0)) throw new Error('no picture')
    return out
  } catch {
    throw new Error(`${path.basename(file)} is not a video ffprobe can read`)
  }
}

/**
 * Writes `count` frames of `file` from `start` (seconds) at `fps` into `dir` as f00000.png, f00001.png, ...
 * A clip bigger than `fit` ({ width, height }) is scaled down to fit inside it; a smaller one keeps its pixels.
 * Returns { width, height, files } (absolute paths, in order; fewer than count only if the clip ends early).
 */
export function clipFrames({ file, start = 0, count, fps, fit, dir }) {
  const info = clipInfo(file)
  const k = Math.min(1, fit.width / info.width, fit.height / info.height)
  const even = v => Math.max(2, 2 * Math.round(v / 2))
  const width = k < 1 ? even(info.width * k) : info.width
  const height = k < 1 ? even(info.height * k) : info.height
  fs.mkdirSync(dir, { recursive: true })
  const filters = [`fps=${fps}`, ...(k < 1 ? [`scale=${width}:${height}:flags=area`] : [])]
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(start), '-i', file, '-an', '-vf', filters.join(','), '-frames:v', String(count), '-start_number', '0', path.join(dir, 'f%05d.png')], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`could not take frames from ${path.basename(file)}: ${String(r.stderr).trim().split('\n')[0]}`)
  const files = fs.readdirSync(dir).filter(f => /^f\d{5}\.png$/.test(f)).sort().map(f => path.join(dir, f))
  if (!files.length) throw new Error(`no frames in ${path.basename(file)} from ${start} s`)
  return { width, height, files }
}

/** { width, height } of a picture file by ffprobe, or a thrown sentence when it can't be read. */
export function pictureInfo(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const [width, height] = String(r.stdout).trim().split(',').map(Number)
  if (r.status !== 0 || !(width > 0 && height > 0)) throw new Error(`${path.basename(file)} is not a picture ffprobe can read`)
  return { width, height }
}

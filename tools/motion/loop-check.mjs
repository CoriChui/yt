import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { parseArgs } from 'node:util'

import { FF_THREADS, heavyCmd } from '../core/lib/ffthreads.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { isRecording } from '../../hooks/lib/context.mjs'

export const USAGE = 'usage: yt motion loop-check <video> [--json]'
const WIDTH = 160, HEIGHT = 90, BYTES = WIDTH * HEIGHT * 3

function videoDuration(file) {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration:format=duration', '-of', 'json', file], { encoding: 'utf8' })
  if (probe.status !== 0) throw new Error(`could not probe ${file}: ${String(probe.stderr ?? probe.error?.message ?? '').trim()}`)
  const { streams, format } = JSON.parse(probe.stdout)
  if (!streams.length) throw new Error(`no video stream in ${file}`)
  const duration = Number(streams[0].duration) || Number(format?.duration)
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`no readable video duration in ${file}`)
  return duration
}

function readFrames(file, count, { from = 0, reverse = false } = {}) {
  const [cmd, args] = heavyCmd('ffmpeg', [
    '-v', 'error', '-threads', String(FF_THREADS), '-filter_threads', String(FF_THREADS),
    ...(from ? ['-ss', String(from)] : []), '-i', file, '-map', '0:v:0',
    '-vf', `scale=${WIDTH}:${HEIGHT}:flags=area,format=rgb24${reverse ? ',reverse' : ''}`,
    '-fps_mode', 'passthrough', '-frames:v', String(count), '-threads', String(FF_THREADS), '-f', 'rawvideo', '-',
  ])
  const result = spawnSync(cmd, args)
  if (result.status !== 0) throw new Error(`could not decode ${file}: ${String(result.stderr).trim() || result.error?.message}`)
  const data = result.stdout
  return Array.from({ length: Math.floor(data.length / BYTES) }, (_, i) => data.subarray(i * BYTES, (i + 1) * BYTES))
}

function difference(a, b) {
  let delta = 0
  for (let i = 0; i < a.length; i++) delta += Math.abs(a[i] - b[i])
  return delta / (a.length * 255)
}

export function loopMetrics(first, second, beforeLast, last) {
  const seam = difference(last, first)
  const before = difference(beforeLast, last)
  const after = difference(first, second)
  const limit = 1.5 * Math.max(before, after) + 0.005
  return { ok: seam <= limit, seam, before, after, limit }
}

export function main(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { json: { type: 'boolean' }, help: { type: 'boolean' } } })
  if (values.help) {
    console.log(USAGE)
    return true
  }
  const [file] = positionals
  if (positionals.length !== 1) throw new Error(USAGE)
  if (!fs.existsSync(file)) throw new Error(`no video at ${file}`)
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (isRecording(loadConfig(root).config, root)) throw new Error('OBS is recording, check the loop after recording')
  const duration = videoDuration(file)
  const first = readFrames(file, 4)
  if (first.length < 4) throw new Error('loop-check needs at least four video frames')
  const tail = readFrames(file, 2, { from: Math.max(0, duration - 2), reverse: true })
  if (tail.length < 2) throw new Error('could not read the last two video frames')
  const result = loopMetrics(first[0], first[1], tail[1], tail[0])
  const pct = n => `${(100 * n).toFixed(2)}%`
  if (values.json) console.log(JSON.stringify(result))
  else console.log(`${result.ok ? 'OK' : 'FLAG'} visual loop seam ${pct(result.seam)}; adjacent motion ${pct(result.before)} / ${pct(result.after)}; limit ${pct(result.limit)}`)
  return result.ok
}

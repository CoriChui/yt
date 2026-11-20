// Low-res proxies of source videos, for drafts, stills and contact sheets. Never for finals.
//
// A proxy is the source at a 360 px short side and 30 fps, every frame a keyframe (-g 1 -bf 0), no sound. Every frame being
// a keyframe makes a seek cost one small frame instead of up to a few seconds of 4K decoding. A proxy is cached by the
// source's path, size and change time (so an edited or replaced source gets a new one), outside git, in YT_PROXY_DIR or
// ~/Movies/yt/_cache/proxies. The build is a heavy job: it takes a slot from the shared heavy-job lock and runs at heavy
// priority with its decoder capped at 4 threads (measured on a 100 s 1080p60 source: 9.2 s at 2, 6.5 s at 4, no gain at 8; preset
// ultrafast gained under 10% for a file 55% bigger, so veryfast stays).
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { heavyCmd } from '../../core/lib/ffthreads.mjs'
import { withHeavy } from '../../core/lib/heavy-lock.mjs'
import { MotionError } from './errors.mjs'

export const PROXY_SHORT_SIDE = 360
export const PROXY_FPS = 30
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff'])

/** True for a still picture: it needs no proxy. */
export const isImage = (file) => IMAGE_EXT.has(path.extname(file).toLowerCase())

/** The proxy folder: YT_PROXY_DIR, else under ~/Movies/yt/_cache. */
export const proxyDir = (env = process.env, home = os.homedir()) => env.YT_PROXY_DIR || path.join(home, 'Movies', 'yt', '_cache', 'proxies')

/** Where the proxy of `src` lives: named after the source, plus a hash of its path, size and change time. */
export function proxyFile(src, { env = process.env, home = os.homedir(), stat = fs.statSync } = {}) {
  const abs = path.resolve(src)
  const st = stat(abs)
  const key = crypto.createHash('sha1').update(`${abs}|${st.size}|${Math.round(st.mtimeMs)}`).digest('hex').slice(0, 12)
  const base = path.basename(abs, path.extname(abs)).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 40)
  return path.join(proxyDir(env, home), `${base}-${key}.mp4`)
}

/** The ffmpeg arguments that write the proxy of `src` to `out`. */
export function proxyArgs(src, out) {
  const side = PROXY_SHORT_SIDE
  return ['-v', 'error', '-y', '-threads', '4', '-i', src, '-an', '-sn',
    '-vf', `scale=w='if(gt(iw,ih),-2,${side})':h='if(gt(iw,ih),${side},-2)':flags=bilinear,fps=${PROXY_FPS},format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '1', '-bf', '0', '-threads', '4', '-movflags', '+faststart', out]
}

/**
 * The proxy of a video: the cached one, or a new one built under a heavy-job slot. Returns { file, built }.
 * A picture has no proxy: returns { file: src, built: false }.
 */
export function ensureProxy(src, { env = process.env, home = os.homedir(), run = spawnSync, heavy = {}, log = () => {} } = {}) {
  if (isImage(src)) return { file: path.resolve(src), built: false }
  if (!fs.existsSync(src)) throw new MotionError(`the source is not there: ${src}`)
  const out = proxyFile(src, { env, home })
  if (fs.existsSync(out)) return { file: out, built: false }
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const part = `${out.slice(0, -4)}.${process.pid}.part.mp4`
  try {
    withHeavy(`a proxy of ${path.basename(src)}`, () => {
      if (fs.existsSync(out)) return // another session built it while this one waited for a slot
      log(`building a proxy of ${path.basename(src)}`)
      const [cmd, args] = heavyCmd('ffmpeg', proxyArgs(src, part))
      const r = run(cmd, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
      if (r.error || r.status !== 0) {
        const why = [r.stderr, r.error?.message].map((s) => String(s ?? '').trim()).filter(Boolean).join('\n').split('\n').slice(0, 5).join('\n')
        throw new MotionError(`the proxy of ${src} failed:\n${why || 'no output'}`)
      }
      fs.renameSync(part, out)
    }, { env, ...heavy })
  } finally {
    fs.rmSync(part, { force: true })
  }
  return { file: out, built: true }
}

/**
 * The ffmpeg arguments for one still from a video at second `t`. The seek comes before the input and one frame is read, so
 * nothing before it is decoded one frame at a time past the nearest keyframe (a proxy has one every frame).
 */
export function stillArgs(file, t, out, { width = null } = {}) {
  const vf = width ? ['-vf', `scale=${width}:-2`] : []
  return ['-v', 'error', '-y', '-threads', '2', ...(isImage(file) ? [] : ['-ss', String(Math.max(0, t))]), '-i', file, '-frames:v', '1', ...vf, '-q:v', '3', out]
}

/** Writes one still of `src` at `t` seconds, from its proxy. Returns the output path. */
export function proxyStill(src, t, out, { width = 640, run = spawnSync, ...opts } = {}) {
  const { file } = ensureProxy(src, { run, ...opts })
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const [cmd, args] = heavyCmd('ffmpeg', stillArgs(file, t, out, { width }))
  const r = run(cmd, args, { encoding: 'utf8' })
  if (r.error || r.status !== 0) throw new MotionError(`the still of ${src} at ${t}s failed:\n${String(r.stderr || r.error?.message || '').trim().split('\n').slice(0, 3).join('\n')}`)
  return out
}

// The phone look check: a review copy of a Short's preview at constant 12 Mbps, so a phone shows the motion and the type
// the way the upload will, not a starved draft encode. x264 (never the hardware encoder: it refreshes still frames in bursts).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { withRenderLock } from '../../core/lib/render-lock.mjs'
import { MotionError } from './errors.mjs'

/** The ffmpeg arguments for the review copy of `src`, written to `out`. */
export function reviewArgs(src, out) {
  return ['-v', 'error', '-y', '-i', src,
    '-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation',
    '-b:v', '12M', '-minrate', '12M', '-maxrate', '12M', '-bufsize', '12M', '-x264-params', 'nal-hrd=cbr',
    '-pix_fmt', 'yuv420p', '-r', '30', '-threads', '6',
    '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', out]
}

// on a Mac the encode runs on the efficiency cores
const background = (args) => (process.platform === 'darwin' ? ['taskpolicy', ['-c', 'background', 'ffmpeg', ...args]] : ['ffmpeg', args])

/** Writes the review copy of `src` to `out` under the render lock. Nothing is left at `out` unless the encode worked. */
export function reviewEncode(src, out, { run = spawnSync, lock = withRenderLock } = {}) {
  const ext = path.extname(out)
  const part = `${out.slice(0, out.length - ext.length)}.part${ext}`
  fs.mkdirSync(path.dirname(out), { recursive: true })
  try {
    lock(`the review copy ${out}`, () => {
      const [cmd, args] = background(reviewArgs(src, part))
      const r = run(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      if (r.error || r.status !== 0) {
        const why = [r.stderr, r.stdout, r.error?.message].map((s) => String(s ?? '').trim()).filter(Boolean).join('\n').split('\n').slice(0, 5).join('\n')
        throw new MotionError(`the review copy failed:\n${why || 'no output'}`)
      }
    })
    fs.renameSync(part, out)
  } finally {
    fs.rmSync(part, { force: true })
  }
}

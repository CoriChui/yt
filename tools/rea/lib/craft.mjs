// The optional craft layer: rea-video's own CLI (Apache-2.0, github.com/JuneYaooo/rea-video) run on the package's video.
// yt never installs it. It is found through $REA_VIDEO, else `rea-video` on PATH.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { FF_THREADS, heavyCmd } from '../../core/lib/ffthreads.mjs'

/** The rea-video program, or null: $REA_VIDEO when it is a file, else the first `rea-video` on PATH. */
export function findReaVideo(env = process.env) {
  if (env.REA_VIDEO) return fs.existsSync(env.REA_VIDEO) ? env.REA_VIDEO : null
  for (const d of String(env.PATH ?? '').split(path.delimiter)) {
    const p = path.join(d, 'rea-video')
    try {
      fs.accessSync(p, fs.constants.X_OK)
      return p
    } catch {}
  }
  return null
}

/** The arguments of the one call yt makes. */
export const craftArgs = (video, pkgDir) => ['decompose', video, '-o', path.join(pkgDir, 'craft')]

export const INSTALL_NOTE = [
  'rea-video is not installed (looked at $REA_VIDEO, then rea-video on PATH). yt never installs it. To add it in its own environment:',
  '  git clone https://github.com/JuneYaooo/rea-video ~/tools/rea-video',
  '  python3 -m venv ~/tools/rea-video/.venv && ~/tools/rea-video/.venv/bin/pip install ~/tools/rea-video',
  '  export REA_VIDEO=~/tools/rea-video/.venv/bin/rea-video      # or put it on PATH',
  'Read its README first: it may want API keys or models of its own. The story part of yt rea works without it.',
].join('\n')

/** Runs rea-video on a video. Returns { dir }; throws with the tail of its stderr when it fails. */
export function runCraft(bin, video, pkgDir) {
  const [c, a] = heavyCmd(bin, craftArgs(video, pkgDir))
  const r = spawnSync(c, a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: { ...process.env, OMP_NUM_THREADS: String(FF_THREADS) } })
  if (r.error || r.status !== 0) throw new Error(`rea-video failed: ${r.error?.message ?? (r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' | ')}`)
  return { dir: path.join(pkgDir, 'craft') }
}

// The card-scale rule: every position and size in a card scales with the output size. A card script that is told to draw at
// scale 1 (1080p) and again at scale 2 (4K) must give the same picture once the 4K one is shrunk. An element placed in design
// units instead of scaled units (a flash that landed at half its place at 4K, gta6, 2026-11-24) differs between the two.
//
// The contract of a card script (anything that can be run as a command):
//   <command> --still t1,t2,...   writes one PNG per time, named f<TT.TT>.png (two decimals, five wide: f01.50.png), into the
//                                 folder in $CW_STILLS, drawn at the scale in $CARD_SCALE times the design box
// Both names can be changed (scaleEnv, stillsEnv). The frames are laid over black and compared at 1/8 size: tiny type is
// rasterised a little differently at 1x and 2x, a misplaced element is not.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { FF_THREADS } from '../../core/lib/ffthreads.mjs'

/** "t0:t1:step" or "t,t,..." as a list of seconds. */
export function parseTimes(spec) {
  const num = s => {
    const n = Number(s)
    if (s.trim() === '' || !Number.isFinite(n)) throw new Error(`times must be t0:t1:step or t,t,... (got "${spec}")`)
    return n
  }
  if (spec.includes(':')) {
    const [a, b, step] = spec.split(':').map(num)
    if (!(step > 0)) throw new Error(`times: the step must be above 0 (got "${spec}")`)
    const out = []
    for (let t = a; t <= b + 1e-9; t += step) out.push(Math.round(t * 1e4) / 1e4)
    return out
  }
  return spec.split(',').map(num)
}

const stillName = t => `f${t.toFixed(2).padStart(5, '0')}.png`

/** A frame over black, at the design size, shrunk to a gray 1/8-size picture: the bytes. */
function gray(png, { width, height, div = 8 }) {
  const w = Math.round(width / div)
  const h = Math.round(height / div)
  const graph = `color=c=black:s=${width}x${height}[b];[0:v]format=rgba,scale=${width}:${height}:flags=area[f];[b][f]overlay=format=auto,scale=${w}:${h}:flags=area,format=gray`
  const r = spawnSync('ffmpeg', ['-v', 'error', '-threads', String(FF_THREADS), '-i', png, '-filter_complex', graph, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 24 })
  if (r.status !== 0 || r.stdout.length !== w * h) throw new Error(`could not read ${png}: ${String(r.stderr).trim().split('\n').pop()}`)
  return r.stdout
}

/** The share of pixels that differ by `contrast` or more between two stills. */
export function stillShare(a, b, { design, contrast = 40 }) {
  const x = gray(a, design)
  const y = gray(b, design)
  let n = 0
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) >= contrast) n++
  return n / x.length
}

/**
 * Draws the card at scale 1 and at scale 2 and returns the frames whose two draws differ in more than `limit` of the pixels:
 * [{ t, share }]. run: the command as [cmd, ...args]; design: the 1x size (1920x1080 by default).
 */
export function scaleCheck({ run, times, design = { width: 1920, height: 1080 }, limit = 0.002, contrast = 40, scaleEnv = 'CARD_SCALE', stillsEnv = 'CW_STILLS', env = {}, cwd = process.cwd() }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-scale-check-'))
  try {
    const draw = scale => {
      const dir = path.join(tmp, `x${scale}`)
      fs.mkdirSync(dir)
      // the same clock at both scales: a card that warps time or sets its own frame rate is told not to
      const e = { ...process.env, ...env, [scaleEnv]: String(scale), [stillsEnv]: dir, CARD_WARP: '0' }
      delete e.CARD_FPS
      const [cmd, ...args] = run
      const r = spawnSync(cmd, [...args, '--still', times.join(',')], { cwd, env: e, encoding: 'utf8' })
      if (r.status !== 0) throw new Error(`the card script failed at scale ${scale}: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' | ')}`)
      return dir
    }
    const lo = draw(1)
    const hi = draw(2)
    const bad = []
    for (const t of times) {
      const name = stillName(t)
      for (const d of [lo, hi]) if (!fs.existsSync(path.join(d, name))) throw new Error(`the card script wrote no ${name} into ${scaleEnv}=${d === lo ? 1 : 2}'s folder`)
      const share = stillShare(path.join(lo, name), path.join(hi, name), { design, contrast })
      if (share > limit) bad.push({ t, share })
    }
    return bad
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

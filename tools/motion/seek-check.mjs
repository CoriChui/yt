import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { FF_THREADS } from '../core/lib/ffthreads.mjs'
import { hfVersions, snapshotFrames } from './lib/hf.mjs'
import { main as prepare, openList } from './render.mjs'

export const USAGE = 'usage: yt motion seek-check <motion.json> --only <shot> [--at <seconds,...>] [--out <folder>]'

function pixels(file, { width, height }) {
  const result = spawnSync('ffmpeg', [
    '-v', 'error', '-threads', String(FF_THREADS), '-i', file, '-frames:v', '1',
    '-pix_fmt', 'rgba', '-threads', String(FF_THREADS), '-f', 'rawvideo', '-',
  ], { maxBuffer: 64 * 1024 * 1024 })
  if (result.status !== 0 || result.stdout?.length !== width * height * 4) {
    throw new Error(`could not read a ${width}x${height} snapshot at ${file}`)
  }
  return result.stdout
}

/** Ignore minor rasterization noise and hidden RGB in fully transparent pixels. */
export function changedShare(a, b) {
  let changed = 0
  for (let i = 0; i < a.length; i += 4) {
    const diff = Math.abs(a[i + 3] - b[i + 3]) > 24
      || ((a[i + 3] || b[i + 3]) && (Math.abs(a[i] - b[i]) > 24
        || Math.abs(a[i + 1] - b[i + 1]) > 24 || Math.abs(a[i + 2] - b[i + 2]) > 24))
    if (diff) changed++
  }
  return changed / (a.length / 4)
}

export function checkProject(file, frame, requested, evidence) {
  const last = (Math.round(frame.seconds * frame.fps) - 1) / frame.fps
  if (last <= 0) throw new Error('seek-check needs a shot with at least two frames')
  const times = [...new Set(requested ?? [0, 0.2, 0.5, 0.8, 1].map(p => Math.round(last * frame.fps * p) / frame.fps))].sort((a, b) => a - b)
  if (times.some(t => !Number.isFinite(t) || t < 0 || t >= frame.seconds)) {
    throw new Error(`--at needs times inside the ${frame.seconds} s shot`)
  }
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-seek-check-'))
  try {
    const reverse = times.toReversed().flatMap(t => [t < last / 2 ? last : 0, t])
    const forwardFrames = snapshotFrames(path.dirname(file), times, path.join(scratch, 'forward'))
    const backFrames = snapshotFrames(path.dirname(file), reverse, path.join(scratch, 'reverse')).filter((_, i) => i % 2).reverse()
    let failed = 0
    for (const [i, t] of times.entries()) {
      const a = forwardFrames[i], b = backFrames[i]
      if (fs.readFileSync(a).equals(fs.readFileSync(b))) continue
      const share = changedShare(pixels(a, frame), pixels(b, frame))
      if (share <= 0.0005) continue
      fs.mkdirSync(evidence, { recursive: true })
      const prefix = path.join(evidence, `at-${t}`)
      fs.copyFileSync(a, `${prefix}-forward.png`)
      fs.copyFileSync(b, `${prefix}-reverse.png`)
      console.log(`FLAG ${t} s into the shot: ${(100 * share).toFixed(2)}% of pixels differ; ${prefix}-forward.png and ${prefix}-reverse.png`)
      failed++
    }
    console.log(failed ? `${failed}/${times.length} sampled frames differ by seek order` : `${times.length} sampled frames agree across seek orders`)
    return failed === 0
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true })
  }
}

export async function main(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { only: { type: 'string' }, at: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean' } },
  })
  if (values.help) {
    console.log(USAGE)
    return true
  }
  const [file] = positionals
  if (positionals.length !== 1 || !values.only?.trim()) throw new Error(USAGE)
  const requested = values.at?.split(',').map(t => t.trim() ? Number(t) : NaN)
  if (requested?.some(t => !Number.isFinite(t) || t < 0)) throw new Error('--at needs nonnegative comma-separated numbers')
  const evidence = values.out ? path.resolve(values.out) : path.join(openList(path.resolve(file)).out, 'seek-check', path.basename(values.only))
  hfVersions()
  return prepare([file, '--only', values.only], { inspect: (index, frame) => checkProject(index, frame, requested, evidence) })
}

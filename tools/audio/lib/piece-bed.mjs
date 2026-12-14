// A bed made of per-cue pieces: each cue is rendered alone from time 0 to a cached wav (named by a hash of its chain and
// its source), then the pieces are laid at their start times and mixed. Moving or changing one cue renders that cue only;
// the lay-down of the others is a cheap delay and mix of files that are already there.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { capThreads } from '../../core/lib/ffthreads.mjs'

const sha = (x) => crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 16)

/**
 * One cue rendered alone: `chain` is an ffmpeg filter chain from [0:a] (no label), src its file. Cached in dir as
 * <name>-<hash>.wav; full ignores the cache. stats: { rebuilt, reused } is counted. Returns the piece's file.
 */
export function renderPiece({ chain, src, dir, name, full = false, stats }) {
  const hash = sha([chain, src, fs.statSync(src).mtimeMs])
  const out = path.join(dir, `${name}-${hash}.wav`)
  fs.mkdirSync(dir, { recursive: true })
  if (full || !fs.existsSync(out)) {
    const part = `${out}.part.wav`
    const r = spawnSync('ffmpeg', capThreads(['-v', 'error', '-y', '-i', src, '-filter_complex', `[0:a]${chain}[m]`, '-map', '[m]', '-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2', part]), { encoding: 'utf8' })
    if (r.error || r.status !== 0) throw new Error(`ffmpeg (cue ${name}): ${(r.stderr || String(r.error)).trim().split('\n').slice(-3).join('\n')}`)
    fs.renameSync(part, out)
    if (stats) stats.rebuilt++
  } else if (stats) stats.reused++
  return out
}

/** The graph that delays each piece to its start and mixes them into one stereo track totalSec long, as [bed]. */
export function layFilter(starts, totalSec) {
  const parts = starts.map((s, i) => {
    const ms = Math.round(s * 1000)
    return `[${i}:a]adelay=${ms}|${ms},asetpts=N/SR/TB[p${i}]`
  })
  const mix = starts.length > 1 ? `${starts.map((_, i) => `[p${i}]`).join('')}amix=inputs=${starts.length}:normalize=0:dropout_transition=0,` : '[p0]anull,'
  return `${parts.join(';')};${mix}apad=whole_dur=${totalSec.toFixed(3)},atrim=duration=${totalSec.toFixed(3)}[bed]`
}

/**
 * Lays pieces [{ file, startSec }] into `out` (48 kHz stereo 16-bit). The stamp beside it names the pieces, their
 * starts and the length, so an unchanged bed is not laid again. Returns true when it was laid.
 */
export function layPieces(pieces, totalSec, out, { full = false, head = [] } = {}) {
  const stamp = JSON.stringify([...head, pieces.map((p) => [path.basename(p.file), Math.round(p.startSec * 1000)]), +totalSec.toFixed(3)])
  if (!full && fs.existsSync(out) && fs.existsSync(`${out}.json`) && fs.readFileSync(`${out}.json`, 'utf8') === stamp) return false
  const args = ['-v', 'error', '-y']
  for (const p of pieces) args.push('-i', p.file)
  args.push('-filter_complex', layFilter(pieces.map((p) => p.startSec), totalSec), '-map', '[bed]', '-c:a', 'pcm_s16le', '-ar', '48000', `${out}.part.wav`)
  const r = spawnSync('ffmpeg', capThreads(args), { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffmpeg (bed): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`)
  fs.renameSync(`${out}.part.wav`, out)
  fs.writeFileSync(`${out}.json`, stamp)
  return true
}

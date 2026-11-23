// Studies one video that is not ours: how it is cut. The numbers are the ones `yt cut story` reads off our own cut, so the two
// can be set side by side: the cut count, the median and spread of shot lengths, the share of shots under 2 s, the long holds.
//
//   shotStats    pure: shot lengths from the cut times and the duration, then the numbers
//   sceneCuts    ffmpeg scene detection on a low resolution copy (scene score above 0.3, as done by hand before this tool)
//   contactSheet one picture of evenly spaced frames
//   fetchVideo   yt-dlp at 480p or less into the output area
// Nothing here writes into a git repo: the work folder is under the output base, and a --out inside a repo is refused.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { FF_THREADS, heavyCmd } from '../../core/lib/ffthreads.mjs'

export const DEFAULTS = { scene: 0.3, underSec: 2, holdSec: 20, minShotSec: 0.1, height: 480, cols: 6, rows: 4 }

const median = (sorted) => {
  const n = sorted.length
  return n === 0 ? 0 : n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2
}
// linear-interpolated quantile of a sorted list
const quantile = (sorted, q) => {
  if (!sorted.length) return 0
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}
const r2 = (n) => Math.round(n * 100) / 100

/**
 * The shots of a video from its cut times (seconds) and its length: [{ start, len }]. Cuts closer than minShotSec to the one
 * before, or outside the video, are dropped (a flash or a fade is one change, not two).
 */
export function shotsFromCuts(cuts, duration, { minShotSec = DEFAULTS.minShotSec } = {}) {
  const kept = []
  let prev = 0
  for (const t of [...cuts].sort((a, b) => a - b)) {
    if (t <= 0 || t >= duration || t - prev < minShotSec) continue
    kept.push(t)
    prev = t
  }
  const edges = [0, ...kept, duration]
  return edges.slice(1).map((end, i) => ({ start: edges[i], len: end - edges[i] }))
}

/**
 * The numbers: { cuts, shots, durationSec, medianShotSec, meanShotSec, p25ShotSec, p75ShotSec, minShotSec, maxShotSec, underShare,
 * underSec, holds: [{ start, len }], holdSec }. underShare is the share of shots shorter than underSec (0 to 1).
 */
export function shotStats(shots, duration, { underSec = DEFAULTS.underSec, holdSec = DEFAULTS.holdSec } = {}) {
  const lens = shots.map((s) => s.len).sort((a, b) => a - b)
  const n = lens.length
  return {
    cuts: Math.max(0, n - 1),
    shots: n,
    durationSec: r2(duration),
    medianShotSec: r2(median(lens)),
    meanShotSec: r2(n ? lens.reduce((a, b) => a + b, 0) / n : 0),
    p25ShotSec: r2(quantile(lens, 0.25)),
    p75ShotSec: r2(quantile(lens, 0.75)),
    minShotSec: r2(lens[0] ?? 0),
    maxShotSec: r2(lens[n - 1] ?? 0),
    underSec,
    underShare: n ? r2(lens.filter((l) => l < underSec).length / n) : 0,
    holdSec,
    holds: shots.filter((s) => s.len > holdSec).map((s) => ({ start: r2(s.start), len: r2(s.len) })),
  }
}

const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

/** The report as lines of plain text, for the terminal. */
export function formatStudy(name, st, { sheet = null } = {}) {
  const out = [
    `${name}  ${mmss(st.durationSec)}`,
    `cuts ${st.cuts}  shots ${st.shots}`,
    `median shot ${st.medianShotSec} s  (middle half ${st.p25ShotSec} to ${st.p75ShotSec} s, shortest ${st.minShotSec}, longest ${st.maxShotSec}, mean ${st.meanShotSec})`,
    `under ${st.underSec} s: ${Math.round(st.underShare * 100)}% of shots`,
    st.holds.length ? `holds over ${st.holdSec} s: ${st.holds.length}  (${st.holds.map((h) => `${mmss(h.start)} for ${h.len} s`).join(', ')})` : `holds over ${st.holdSec} s: none`,
  ]
  if (sheet) out.push(`contact sheet: ${sheet}`)
  return out.join('\n')
}

/** The pts_time of every frame the scene filter let through, from ffmpeg's showinfo log. */
export function cutsFromLog(text) {
  const out = []
  for (const line of String(text).split('\n')) {
    if (!line.includes('Parsed_showinfo')) continue
    const m = /pts_time:([\d.]+)/.exec(line)
    if (m) out.push(Number(m[1]))
  }
  return out
}

const ff = (cmd, args, opts = {}) => {
  const [c, a] = heavyCmd(cmd, cmd === 'ffmpeg' ? ['-v', 'info', '-nostats', '-threads', String(FF_THREADS), ...args] : args)
  return spawnSync(c, a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts })
}

/** The length of a file in seconds. */
export function durationOf(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const d = Number(r.stdout)
  if (!(d > 0)) throw new Error(`ffprobe could not read the length of ${file}`)
  return d
}

/** The cut times of a file: scene score above `scene`, read from a copy no taller than `height`. */
export function sceneCuts(file, { scene = DEFAULTS.scene, height = DEFAULTS.height } = {}) {
  const r = ff('ffmpeg', ['-i', file, '-an', '-vf', `scale=-2:'min(${height},ih)',select='gt(scene,${scene})',showinfo`, '-f', 'null', '-'])
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${(r.stderr || '').trim().split('\n').slice(-2).join(' | ')}`)
  return cutsFromLog(r.stderr)
}

/** One picture of cols x rows frames, evenly spaced over the video: writes `out` (a jpg). */
export function contactSheet(file, out, duration, { cols = DEFAULTS.cols, rows = DEFAULTS.rows } = {}) {
  const n = cols * rows
  // a frame from the middle of each of n equal parts
  const r = ff('ffmpeg', ['-i', file, '-an', '-vf', `fps=${n}/${duration},scale=320:-2:flags=area,tile=${cols}x${rows}:padding=4:margin=4:color=black`, '-frames:v', '1', '-q:v', '3', '-y', out])
  if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`the contact sheet could not be made: ${(r.stderr || '').trim().split('\n').slice(-2).join(' | ')}`)
  return out
}

/** Whether dir, or a folder above it, is a git work tree. */
export function insideGit(dir) {
  let d = path.resolve(dir)
  for (;;) {
    if (fs.existsSync(path.join(d, '.git'))) return true
    const up = path.dirname(d)
    if (up === d) return false
    d = up
  }
}

export const isUrl = (s) => /^https?:\/\//i.test(s)

/**
 * Downloads the video at 480p or less into `${base}/%(id)s/` with yt-dlp (the binary in $YT_DLP, else yt-dlp): returns
 * { file, dir }. The URL goes after `--`, so it can never be read as an option.
 */
export function fetchVideo(url, base, { height = DEFAULTS.height, bin = process.env.YT_DLP || 'yt-dlp' } = {}) {
  fs.mkdirSync(base, { recursive: true })
  const args = ['--no-playlist', '--no-warnings', '-f', `bv*[height<=${height}]+ba/b[height<=${height}]/bv*[height<=${height}]`, '--merge-output-format', 'mp4',
    '-o', path.join(base, '%(id)s', 'video.%(ext)s'), '--print', 'after_move:filepath', '--', url]
  const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw new Error(`could not run ${bin} (brew install yt-dlp, or set YT_DLP): ${r.error.message}`)
  const file = (r.stdout || '').trim().split('\n').filter(Boolean).pop()
  if (r.status !== 0 || !file || !fs.existsSync(file)) throw new Error(`${bin} did not download ${url}: ${(r.stderr || '').trim().split('\n').slice(-2).join(' | ')}`)
  return { file, dir: path.dirname(file) }
}

/**
 * Studies one video. source: a URL or a local file. base: where work goes (never inside a git repo).
 * Returns { name, file, dir, stats, shots, sheet } and writes study.json and contact.jpg into dir.
 */
export function study(source, { base, recording = () => false, opts = {}, fetch = fetchVideo } = {}) {
  if (recording()) throw new Error('OBS is recording; this downloads and scans video with ffmpeg and would make the recording stutter. Run it after yt rec stop.')
  const o = { ...DEFAULTS, ...opts }
  if (insideGit(base)) throw new Error(`${base} is inside a git repo; reference videos go in the output area, never in a repo`)
  let file, dir, name
  if (isUrl(source)) {
    ;({ file, dir } = fetch(source, base, o))
    name = path.basename(dir)
  } else {
    file = path.resolve(source)
    if (!fs.existsSync(file)) throw new Error(`${source} does not exist`)
    name = path.basename(file, path.extname(file))
    dir = path.join(base, name.replace(/[^A-Za-z0-9._-]+/g, '-'))
    fs.mkdirSync(dir, { recursive: true })
  }
  const duration = durationOf(file)
  const shots = shotsFromCuts(sceneCuts(file, o), duration, o)
  const stats = shotStats(shots, duration, o)
  const sheet = contactSheet(file, path.join(dir, 'contact.jpg'), duration, o)
  fs.writeFileSync(path.join(dir, 'study.json'), JSON.stringify({ name, source: isUrl(source) ? source : file, scene: o.scene, stats, shots: shots.map((s) => ({ start: r2(s.start), len: r2(s.len) })) }, null, 2) + '\n')
  return { name, file, dir, stats, shots, sheet }
}

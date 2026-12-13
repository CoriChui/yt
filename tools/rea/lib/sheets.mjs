// Overview sheets for a reader: frames with their time printed on each tile.
// Ideas from rea-video (Apache-2.0, github.com/JuneYaooo/rea-video, rea_video/survey.py): sample frames by how much the
// picture changes, not only evenly. No code is copied.
//
//   pickSheetTimes  pure: which times to show, half evenly spaced, half just after the biggest changes
//   sheetPlan       pure: the times split into sheets, with 1-based tile numbers (the "s:01-07" evidence refs)
//   makeSheets      ffmpeg: one jpg per sheet, each tile labelled with its time
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { FF_THREADS, heavyCmd } from '../../core/lib/ffthreads.mjs'

const r2 = (n) => Math.round(n * 100) / 100
export const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

/** How many sheets a video of this length gets: about one per `minutes`, at least one. */
export const sheetCount = (duration, minutes = 4) => Math.max(1, Math.ceil(duration / (minutes * 60)))

/**
 * The times of the tiles: `total` of them, `changeShare` of them just after the biggest changes, the rest evenly spaced.
 * shots: [{ start, len }] (from yt study). A cut is "big" by the length of the shot it opens: a long shot after a cut is a new
 * scene settling in, a run of quick cuts is one change shown many times. Tiles closer than minGap to one already picked are
 * skipped and the next candidate is used. Returns sorted times in seconds.
 */
export function pickSheetTimes(duration, shots, { total = 24, changeShare = 0.5, minGap = 1.5, afterCut = 0.3 } = {}) {
  if (!(duration > 0) || total < 1) return []
  const nChange = Math.min(Math.round(total * changeShare), Math.max(0, shots.length - 1))
  const nEven = total - nChange
  const clamp = (t) => Math.min(Math.max(t, 0), Math.max(0, duration - 0.05))
  const picked = []
  const far = (t) => picked.every((p) => Math.abs(p - t) >= minGap)
  // the biggest changes first, so the evenly spaced ones fill the gaps
  const cuts = shots.slice(1).map((s) => ({ t: s.start, w: s.len })).sort((a, b) => b.w - a.w || a.t - b.t)
  for (const c of cuts) {
    if (picked.length >= nChange) break
    const t = clamp(c.t + Math.min(afterCut, c.w / 2))
    if (far(t)) picked.push(t)
  }
  for (let i = 0; i < nEven; i++) {
    let t = clamp(((i + 0.5) * duration) / nEven)
    // nudge off a taken spot rather than lose the tile
    for (let k = 1; !far(t) && k < 8; k++) t = clamp(((i + 0.5) * duration) / nEven + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * minGap)
    picked.push(t)
  }
  return picked.map(r2).sort((a, b) => a - b)
}

/** The times in order, split into `sheets` runs: [{ sheet, file, tiles: [{ n, t }] }]. n counts from 1 within the sheet. */
export function sheetPlan(times, sheets) {
  const per = Math.ceil(times.length / sheets) || 1
  const out = []
  for (let s = 0; s * per < times.length; s++) {
    out.push({ sheet: s + 1, file: `overview-${String(s + 1).padStart(2, '0')}.jpg`, tiles: times.slice(s * per, (s + 1) * per).map((t, i) => ({ n: i + 1, t })) })
  }
  return out
}

/** The evidence ref of one tile: "s:01-07". */
export const tileRef = (sheet, n) => `s:${String(sheet).padStart(2, '0')}-${String(n).padStart(2, '0')}`

/** Whether a ref "s:SS-NN" names a tile of this plan. */
export function tileExists(plan, ref) {
  const m = /^s:(\d+)-(\d+)$/.exec(ref)
  return !!m && plan.some((s) => s.sheet === Number(m[1]) && s.tiles.some((t) => t.n === Number(m[2])))
}

/** Whether this ffmpeg can print text (it needs the drawtext filter). */
export function hasDrawtext() {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' })
  return /\bdrawtext\b/.test(r.stdout || '')
}

/**
 * Writes one jpg per sheet into dir. Each tile is `tileWidth` wide with "NN  m:ss" printed on it (the number is the tile's
 * number on its sheet, so a reader can cite it). One ffmpeg call per sheet, one fast seek per tile.
 * Returns { plan, labelled }.
 */
export function makeSheets(file, dir, plan, { cols = 6, rows = 4, tileWidth = 320, font = null } = {}) {
  fs.mkdirSync(dir, { recursive: true })
  const labelled = hasDrawtext() && !!font && fs.existsSync(font)
  for (const sh of plan) {
    const inputs = sh.tiles.flatMap((t) => ['-ss', String(t.t), '-i', file])
    const label = (t, i) => {
      const text = `${String(t.n).padStart(2, '0')}  ${mmss(t.t)}`.replace(/:/g, '\\:')
      const draw = labelled ? `,drawtext=fontfile='${font}':text='${text}':x=6:y=6:fontsize=${Math.round(tileWidth / 12)}:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=4` : ''
      return `[${i}:v]scale=${tileWidth}:-2:flags=area,setsar=1,fps=1,trim=end_frame=1,setpts=PTS-STARTPTS${draw}[v${i}]`
    }
    const graph = [...sh.tiles.map(label), `${sh.tiles.map((_, i) => `[v${i}]`).join('')}concat=n=${sh.tiles.length}:v=1:a=0,tile=${cols}x${rows}:padding=4:margin=4:color=black[out]`].join(';')
    const out = path.join(dir, sh.file)
    const [c, a] = heavyCmd('ffmpeg', ['-v', 'error', '-nostats', '-threads', String(FF_THREADS), '-y', ...inputs, '-filter_complex', graph, '-map', '[out]', '-frames:v', '1', '-q:v', '3', out])
    const r = spawnSync(c, a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`sheet ${sh.file} could not be made: ${(r.stderr || '').trim().split('\n').slice(-2).join(' | ')}`)
  }
  return { plan, labelled }
}

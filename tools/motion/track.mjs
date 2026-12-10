// yt motion track <media> --from S --to S (--seed x,y,w,h | --point x,y --size w,h) [--id name] [--out dir]
//   [--smooth 2] [--work-width 1920] [--max-jump 1.5] [--min-score 0.25]
// Follow one object through a clip. Writes <out>/<id>.json (one box per frame, docs/how-to/track-an-object.md) and
// <out>/<id>.sheet.png (frames with the box drawn). Exit 0 on a full track, 1 on an error or when the object is lost
// (the file still holds the good frames and says where and why). <out> is tracks/ in the video folder, else the folder you run it in.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { findProjectRoot } from '../core/lib/project.mjs'
import { TRACK_FIX, TRACK_PYTHON, parseSeed } from './lib/track.mjs'

const SCRIPT = path.join(FOUNDATION_ROOT, 'tools', 'motion', 'py', 'track.py')
export const USAGE = 'usage: yt motion track <media> --from S --to S (--seed x,y,w,h | --point x,y --size w,h) [--id name] [--out dir] [--smooth 2] [--work-width 1920] [--max-jump 1.5] [--min-score 0.25]'
const VALUE = ['from', 'to', 'seed', 'point', 'size', 'id', 'out', 'smooth', 'work-width', 'max-jump', 'min-score']

export function parseArgs(argv) {
  const pos = [], opt = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { pos.push(a); continue }
    if (!VALUE.includes(a.slice(2))) throw new Error(`unknown option ${a}. ${USAGE}`)
    if (argv[i + 1] === undefined) throw new Error(`${a} needs a value`)
    opt[a.slice(2)] = argv[++i]
  }
  return { pos, opt }
}

export async function main(argv, { out = console.log, err = console.error } = {}) {
  const { pos, opt } = parseArgs(argv)
  if (pos.length !== 1 || opt.from === undefined || opt.to === undefined) throw new Error(USAGE)
  const media = path.resolve(pos[0])
  if (!fs.existsSync(media)) throw new Error(`${media} does not exist`)
  const from = Number(opt.from), to = Number(opt.to)
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from) throw new Error('--from and --to are seconds in the media, with --to after --from')
  const seed = parseSeed(opt)
  const py = TRACK_PYTHON()
  if (!fs.existsSync(py)) throw new Error(`the tracker's Python is not set up (${py}). Set it up once:\n  ${TRACK_FIX}`)
  const root = findProjectRoot(process.cwd())
  const dir = path.resolve(opt.out ?? (root ? path.join(root, 'tracks') : process.cwd()))
  fs.mkdirSync(dir, { recursive: true })
  const id = opt.id ?? `${path.basename(media).replace(/\.[^.]+$/, '')}-${from}`
  if (!/^[\w.-]+$/.test(id)) throw new Error('--id is letters, digits, dots, dashes and underscores')
  const file = path.join(dir, `${id}.json`), sheet = path.join(dir, `${id}.sheet.png`)
  const extra = ['smooth', 'work-width', 'max-jump', 'min-score'].filter((k) => opt[k] !== undefined).flatMap((k) => [`--${k}`, opt[k]])
  const r = spawnSync(py, ['-I', SCRIPT, media, String(from), String(to), ...seed.map(String), file, sheet, '--id', id, ...extra], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw new Error(`could not start ${py}: ${r.error.message}`)
  if (r.status !== 0 && r.status !== 3) throw new Error((r.stderr || r.stdout).trim().split('\n').at(-1) || `the tracker failed (exit ${r.status})`)
  const res = JSON.parse(r.stdout.trim().split('\n').at(-1))
  out(`${res.ok ? 'tracked' : 'LOST'} ${res.frames} frames: ${file}\ncheck sheet: ${sheet}`)
  if (!res.ok) {
    err(`yt motion track: the object was lost at ${res.lost.t} s into the range (media time ${(from + res.lost.t).toFixed(2)} s): ${res.lost.reason}. The file holds the ${res.frames} good frames. Look at the sheet (the red tile is the failing frame), then seed again at a later time, a tighter box, or a smaller --max-jump.`)
    return false
  }
  return true
}

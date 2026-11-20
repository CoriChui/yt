// yt motion render --chain: the shots of one part (or --only a,b,c), each rendered by the normal path, joined in order
// into one silent mp4, plus a contact sheet with a frame on either side of every join and a few warnings about the joins.
// A quick chain (the default) is 640x360 at 30 fps: a test of the motion, never an input to a build or a final.
// The picking, the checks and the ffmpeg calls live here; render.mjs does the rendering and hands the results over.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { transitionProblems } from './kit/transition-math.mjs'
import { MotionError } from './errors.mjs'

/** The quick size: a sixth of the 3840x2160 timeline, at half the timeline rate. */
export const QUICK_FPS = 30
/** Provisional join limits (0 to 255 per channel): a change of the whole frame's mean brightness, or of one colour channel. */
export const JUMP = { luma: 40, channel: 60 }

/** The part names in a motion list, in the order they first appear. */
export const knownParts = shots => [...new Set(shots.map(s => s.part).filter(p => typeof p === 'string' && p))]

/** A shot's `part` must be a non-empty string when it is there. Returns sentences, empty when fine. */
export const partProblems = shots => shots
  .filter(s => s.part !== undefined && !(typeof s.part === 'string' && s.part.trim()))
  .map(s => `${s.name}: part must be a non-empty word like "intro"`)

/**
 * The shots in the order of the cut: by the cut-list beat each one draws (`beatOf(shot)` is its 0-based index, or -1 / undefined when
 * it has none). A shot with no beat keeps its place in the list after the ones that have one. Sorting is stable.
 */
export function cutOrder(shots, beatOf = () => -1) {
  const at = s => { const i = beatOf(s); return Number.isInteger(i) && i >= 0 ? i : Infinity }
  return shots.map((s, n) => ({ s, n, b: at(s) })).sort((x, y) => (x.b === y.b ? x.n - y.n : x.b - y.b)).map(x => x.s)
}

/**
 * The shots a chain joins, in cut order: those with `part`, or those named by `only`. An unknown part lists the known ones; an unknown
 * shot name stops too, since a chain with a hole in it would join the wrong thing.
 */
export function selectShots(shots, { part = null, only = null, beatOf } = {}) {
  let picked
  if (part) {
    picked = shots.filter(s => s.part === part)
    if (!picked.length) {
      const known = knownParts(shots)
      throw new MotionError(`no shot has part "${part}"; ${known.length ? `known parts: ${known.join(', ')}` : 'no shot in this list has a part yet (add "part": "intro" to its shots)'}`)
    }
    if (only) picked = picked.filter(s => only.includes(s.name))
  } else if (only) {
    const missing = only.filter(n => !shots.some(s => s.name === n))
    if (missing.length) throw new MotionError(`no shot named ${missing.join(', ')}; the shots are ${shots.map(s => s.name).join(', ')}`)
    picked = shots.filter(s => only.includes(s.name))
  } else picked = shots
  return cutOrder(picked, beatOf)
}

/** The colour a shot sits on, as one comparable string: the stage and backdrop of the look it draws with. */
export const backdropSig = props => JSON.stringify([props?.theme?.stage ?? null, props?.theme?.backdrop ?? null])

const lumaOf = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/**
 * Warnings about the joins. `items` are the shots in order: { name, backdrop, transition, first, last } where first and last are the mean
 * [r, g, b] of the shot's first and last frame (or null when unknown). `budget` is the video's transition budget. Warnings, never errors.
 */
export function joinWarnings(items, { budget = 3 } = {}) {
  const out = []
  for (let i = 0; i + 1 < items.length; i++) {
    const a = items[i]
    const b = items[i + 1]
    const at = `${a.name} -> ${b.name}`
    if (a.backdrop !== b.backdrop) out.push({ join: at, kind: 'backdrop', text: `${at}: the backdrop changes (one backdrop for the whole video; a change is a story beat the owner approved)` })
    if (a.last && b.first) {
      const dl = Math.abs(lumaOf(a.last) - lumaOf(b.first))
      const dc = Math.max(...a.last.map((v, k) => Math.abs(v - b.first[k])))
      if (dl > JUMP.luma) out.push({ join: at, kind: 'brightness', text: `${at}: brightness jumps by ${Math.round(dl)} of 255 across the cut` })
      else if (dc > JUMP.channel) out.push({ join: at, kind: 'colour', text: `${at}: the colour jumps by ${Math.round(dc)} of 255 across the cut` })
    }
  }
  // transitions live inside a shot, so a join is a hard cut; the chain only counts them against the budget (this part alone is a lower bound for the video)
  for (const text of transitionProblems(items.map(i => ({ name: i.name, transition: i.transition })), budget)) out.push({ join: null, kind: 'transitions', text })
  return out
}

const rgbOf = ({ status, stdout }) => (status === 0 && stdout?.length >= 3 ? [...stdout.subarray(0, 3)] : null)

/** The mean [r, g, b] of a picture, by ffmpeg scaling it to one pixel; null when it can't be read. */
export function meanColour(file, { run = spawnSync } = {}) {
  const r = run('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=1:1:flags=area', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 20 })
  return rgbOf(r)
}

/** The ffmpeg call that joins same-size clips (listed in `listFile`) into one silent mp4, copying the picture. */
export const concatArgs = (listFile, out) => ['-v', 'error', '-threads', '8', '-f', 'concat', '-safe', '0', '-i', listFile, '-an', '-c:v', 'copy', '-movflags', '+faststart', '-y', out]

/** The line a concat list file holds for a clip (single quotes in the path are escaped the way ffmpeg reads them). */
export const concatLine = file => `file '${path.resolve(file).replace(/'/g, "'\\''")}'`

/**
 * Joins `files` (one per shot, in order) into `out`, and writes `sheet`: one row per join, the last frame of the shot before on the left and the
 * first frame of the shot after on the right. Returns { out, sheet, stills: [{ last, first }...] (PNG paths), stats: [{ first, last }] per shot }.
 * `run` stands in for spawnSync (tests).
 */
export function joinClips(files, { out, sheet, dir, run = spawnSync }) {
  const ff = (args, what) => {
    const r = run('ffmpeg', args, { encoding: 'utf8' })
    if (r.status !== 0) throw new MotionError(`chain: ${what} failed: ${String(r.stderr ?? '').trim().split('\n').slice(-3).join('\n')}`)
  }
  fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const list = path.join(dir, 'chain.txt')
  fs.writeFileSync(list, files.map(concatLine).join('\n') + '\n')
  const part = out.replace(/\.mp4$/, '.part.mp4')
  ff(concatArgs(list, part), 'the join')
  fs.renameSync(part, out)
  // the stills at each end of every shot (the last decoded frame of the final 0.3 s), then the sheet
  const ends = files.map((f, i) => {
    const first = path.join(dir, `s${i}-first.png`)
    const last = path.join(dir, `s${i}-last.png`)
    ff(['-v', 'error', '-i', f, '-frames:v', '1', '-y', first], `the first frame of ${path.basename(f)}`)
    ff(['-v', 'error', '-sseof', '-0.3', '-i', f, '-update', '1', '-y', last], `the last frame of ${path.basename(f)}`)
    return { first, last }
  })
  const stats = ends.map(e => ({ first: meanColour(e.first, { run }), last: meanColour(e.last, { run }) }))
  let sheetFile = null
  if (files.length > 1) {
    // the rows in reading order: last of shot i, first of shot i+1
    const seq = []
    for (let i = 0; i + 1 < files.length; i++) seq.push(ends[i].last, ends[i + 1].first)
    seq.forEach((f, n) => fs.copyFileSync(f, path.join(dir, `j-${String(n).padStart(3, '0')}.png`)))
    ff(['-v', 'error', '-framerate', '1', '-i', path.join(dir, 'j-%03d.png'), '-vf', `tile=2x${files.length - 1}`, '-frames:v', '1', '-y', sheet], 'the contact sheet')
    sheetFile = sheet
  }
  return { out, sheet: sheetFile, stats }
}

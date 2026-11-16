// Which motion shot draws which beat, and where a cut's motion list lives. A shot names its beat by
// number (1-based) or by the start of its label, the way the motion tool reads it (tools/motion/lib/shots.mjs). A shot with no
// beat is found by its output: the beat whose media file is <name>.mp4 or <name>.draft.mp4 (the cut's media map is needed for that).
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

import { shortOf } from '../../core/lib/short.mjs'

/**
 * Map of beat number to the motion shot that draws it. beats: raw or read beats; `n` is used when a beat has it. media: the cut's
 * media map ({ key: path }); with it, a shot that names no beat is linked to the beat whose media file is its output file.
 */
export function shotsByBeat(shots, beats, media = null) {
  const out = new Map()
  for (const s of shots ?? []) {
    const i = shotBeatIndex(s, beats, media)
    const b = beats[i]
    const n = b?.n ?? i + 1
    if (b && !out.has(n)) out.set(n, s)
  }
  return out
}

/**
 * The 0-based index in `beats` of the beat a shot draws: its number (1-based), the start of a label, or with no beat its output
 * file (the beat whose media file is <name>.mp4 or <name>.draft.mp4, which needs the cut's media map). -1 when none.
 */
export function shotBeatIndex(s, beats, media = null) {
  if (s?.beat === undefined) {
    if (typeof s?.name !== 'string' || !media) return -1
    return beats.findIndex((x) => typeof media[x?.src] === 'string' && ['.mp4', '.draft.mp4'].some((e) => basename(media[x.src]) === `${s.name}${e}`))
  }
  if (typeof s.beat === 'number') return Number.isInteger(s.beat) && s.beat >= 1 && s.beat <= beats.length ? s.beat - 1 : -1
  return beats.findIndex((x) => String(x?.label ?? '').startsWith(s.beat ?? '\u0000'))
}

/**
 * The motion.json a cut reads, or null: the one next to the cut file, else the video folder's. A Short
 * reads only its own folder's, never the long video's.
 */
export function motionFileFor(cutFile, root) {
  const own = join(dirname(resolve(cutFile)), 'motion.json')
  const short = root ? shortOf(cutFile, root) : null
  const files = short ? [own] : [own, root && join(root, 'motion.json')].filter(Boolean)
  return files.find((f) => existsSync(f)) ?? null
}

/**
 * The motion list for a cut (motionFileFor). Returns { file, list } or null when there is none or it
 * does not parse (the motion tool reports that).
 */
export function motionListFor(cutFile, root) {
  const file = motionFileFor(cutFile, root)
  if (!file) return null
  try {
    const list = JSON.parse(readFileSync(file, 'utf8'))
    return list && typeof list === 'object' ? { file, list } : null
  } catch {
    return null
  }
}

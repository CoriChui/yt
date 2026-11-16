// The lint rules that only apply to a Short (shorts/<name>/cut.json) or to a portrait cut. A Short is one
// moment of the long video: every beat with a source names the long beat it comes from, and plays only the
// exact seconds that long beat used (owner, 2026-11-16). The first beat is the hook, with its line as voice.
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { shortOf } from '../../core/lib/short.mjs'
import { readCut } from './cut.mjs'
import { rawPlacer } from './lint.mjs'
import { cutStampOf } from './stamp.mjs'

const SLACK = 1e-3
const LONG = '../../cut.json'
const num = (x) => String(Math.round(x * 1000) / 1000)
const hasSource = (b) => b && b.src !== undefined && b.placeholder === undefined

/** { problems, warnings } for a Short or a portrait cut; nothing for any other list. */
export function shortLint(raw, { config, root, file, readLong = (p) => JSON.parse(fs.readFileSync(p, 'utf8')) }) {
  const problems = []
  const warnings = []
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const where = rawPlacer(raw, config)

  // plan 1 has no reframe yet: a 16:9 picture in a portrait frame shows with bars
  const width = raw?.width ?? config.timeline.width
  const height = raw?.height ?? config.timeline.height
  if (height > width) beats.forEach((b, i) => { if (hasSource(b)) warnings.push(`${where(i)}: no reframe yet, so this 16:9 picture shows with bars in the 9:16 frame`) })

  let short = null
  try { short = file && root ? shortOf(file, root) : null } catch { /* a bad folder name is refused before lint runs */ }
  if (!short) {
    if (raw?.short) problems.push('a list with a short object must sit at shorts/<name>/cut.json')
    return { problems, warnings }
  }

  const sh = config.shorts
  const fps = raw?.fps ?? config.timeline.fps
  if (width !== sh.size.width || height !== sh.size.height || fps !== sh.fps) {
    problems.push(`a Short is ${sh.size.width}x${sh.size.height} at ${sh.fps} fps (config shorts); this list is ${width}x${height} at ${fps}`)
  }
  if (raw?.story?.thresholds) problems.push('a Short takes its story thresholds from config shorts.story; remove story.thresholds')
  beats.forEach((b, i) => {
    if ((i === 0) !== (b?.hookEnd === true)) problems.push(`${where(i)}: the first beat is the hook: it alone has hookEnd: true`)
    if (b?.synthetic !== undefined) problems.push(`${where(i)}: a Short has no synthetic media (the owner reads every line, no cloned voice)`)
  })
  if (beats.length && !String(beats[0]?.voice ?? '').trim()) problems.push(`${where(0)}: the hook beat needs its hook line as voice`)

  if (!raw.short) {
    problems.push(`a Short needs a top-level short object: { "from": "${LONG}", "fromStamp": "<the long cut's stamp>" }`)
    return { problems, warnings }
  }
  problems.push(...fromProblems(raw, { config, root, file, short, readLong, where, warnings }))
  return { problems, warnings }
}

// The checks of short.from, short.fromStamp and every beat's from against the long cut as it is now.
function fromProblems(raw, { config, root, file, readLong, where, warnings }) {
  const longCut = path.join(path.resolve(root), 'cut.json')
  const from = raw.short.from
  if (typeof from !== 'string' || path.resolve(path.dirname(path.resolve(file)), from) !== longCut) {
    return [`short.from must be the long cut ${LONG} (it points at ${String(from)})`]
  }
  let longRaw
  try {
    longRaw = readLong(longCut)
  } catch (e) {
    const why = e?.code === 'ENOENT' ? 'there is no cut.json in the video folder' : `it does not read: ${String(e?.message ?? e).split('\n')[0]}`
    return [`short.from must be the long cut ${LONG} (${why})`]
  }
  // the long cut is read with the video's own config (its meme folder, its timeline), exactly as its own lint reads it
  let long
  try {
    long = readCut(longRaw, { config: config.short?.video ?? config })
  } catch (e) {
    const why = String(e?.message ?? e).split('\n').map((x) => x.trim()).filter(Boolean).join('; ')
    return [`the long cut ${LONG} has problems, so the beats' from cannot be checked; run yt cut lint on it first (${why})`]
  }
  let read
  try {
    read = readCut(raw, { config })
  } catch {
    // the Short's own read problems are named by lint itself
    return []
  }
  const now = cutStampOf({ raw: longRaw, file: longCut, root })
  if (raw.short.fromStamp !== now) warnings.push(`the long cut changed since this Short was planned (stamp ${String(raw.short.fromStamp).slice(0, 8)} then, ${now.slice(0, 8)} now); check every from`)

  const media = (cut, key) => (cut.media?.[key] === undefined ? null : path.resolve(root, expandHome(String(cut.media[key]))))
  const problems = []
  raw.beats.forEach((b, i) => {
    if (!hasSource(b)) return
    const at = where(i)
    if (!b.from) {
      problems.push(`${at}: every footage beat of a Short needs from: { "beat": <long beat number>, "label": "<its label>" }`)
      return
    }
    const n = b.from.beat
    const lb = longRaw.beats?.[n - 1]
    if (!lb) {
      problems.push(`${at}: from names long beat ${n} "${b.from.label}", but the long cut has only ${longRaw.beats?.length ?? 0} beats`)
      return
    }
    if (String(lb.label ?? '') !== b.from.label) {
      problems.push(`${at}: from names long beat ${n} "${b.from.label}", but long beat ${n} is now "${lb.label ?? ''}"`)
      return
    }
    const lr = long.beats[n - 1]
    if (lr.kind !== 'clip') {
      problems.push(`${at}: from names long beat ${n}, which is a placeholder with no footage`)
      return
    }
    const mine = media(raw, b.src)
    const theirs = media(longRaw, lb.src)
    if (mine !== theirs) {
      problems.push(`${at}: this beat plays ${mine}, but long beat ${n} plays ${theirs}`)
      return
    }
    const r = read.beats[i]
    const [a, z] = [r.inSec, r.inSec + r.durSec]
    const [c, d] = [lr.inSec, lr.inSec + lr.durSec]
    if (a < c - SLACK || z > d + SLACK) {
      problems.push(`${at}: this beat runs ${num(a)} to ${num(z)} s of the recording, but long beat ${n} used only ${num(c)} to ${num(d)} s (a Short uses only the exact seconds the long cut used)`)
    }
  })
  return problems
}

// The lint rules that only apply to a Short (shorts/<name>/cut.json) or to a portrait cut. A Short is one
// moment of the long video: every beat with a source names the long beat it comes from. It may play more of that
// recording, or another real recording of the same moment, when it says which moment in reach (owner, 2026-11-17).
// The beats keep real order, and every file is an original recording or a render from real code. The first beat is
// the hook, with its line as voice.
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { shortOf } from '../../core/lib/short.mjs'
import { readCut } from './cut.mjs'
import { portraitTextProblems } from '../../motion/lib/portrait.mjs'
import { NO_STYLE, styleProblems } from '../../motion/lib/short-style.mjs'
import { probeCreation } from './creation-time.mjs'
import { rawPlacer } from './lint.mjs'
import { mediaOutside, outsideText } from './qa-shorts.mjs'
import { labelProblems } from '../../motion/lib/short-label.mjs'
import { cropProblems, fitProblems, viewBoxes } from './reframe.mjs'
import { cutStampOf } from './stamp.mjs'
import { shotsByBeat } from './shot-beats.mjs'
import { parseTime } from './timeline.mjs'

const SLACK = 1e-3
const LONG = '../../cut.json'
const num = (x) => String(Math.round(x * 1000) / 1000)
const hasSource = (b) => b && b.src !== undefined && b.placeholder === undefined

/**
 * The view a frame fills, in frame pixels: the full frame, or the top or bottom panel of a stack (lib/reframe.mjs viewBoxes).
 */
export function viewSize(raw, config, panel = 'full') {
  const frame = { width: raw?.width ?? config.timeline.width, height: raw?.height ?? config.timeline.height }
  const v = viewBoxes(frame, panel === 'full' ? 'crop' : 'stack', config.shorts.look)
  return { w: v[panel].w, h: v[panel].h }
}

/** W / H of the full frame or of a stack panel ('top' or 'bottom'). */
export function viewAspect(raw, config, panel = 'full') {
  const v = viewSize(raw, config, panel)
  return v.w / v.h
}

// The words of a voice line, lower case, without punctuation at either end.
export const voiceWords = (line) => String(line ?? '').split(/\s+/).map((w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean)

// The problems of one crop rect against the view it fills (aspect within 1%, even sizes). Bounds need the recording size: yt cut focus.
const cropAspectProblems = (crop, raw, config, panel) => cropProblems(crop, null, viewSize(raw, config, panel))

const PORTRAIT_COMPS = new Set(['Card', 'Lines'])
const MENU = "draw this beat with the Short scene (skills/shorts/SKILL.md)"

/**
 * A Short's transition count (Ruling 31): its follow moves, the depth moves of its Short shot, and 1 when the shot has a
 * spine (a repeated spine move counts once), against shorts.transitions.budget, else motion.transitions.budget. over is the warning text, or null.
 */
export function transitionCount({ follow = 0, shot = null }, config) {
  const beats = shot?.props?.beats ?? {}
  const depth = Object.values(beats).filter((b) => b && typeof b === 'object' && b.depth !== undefined).length
  const spine = shot?.props?.spine ? 1 : 0
  const total = follow + depth + spine
  const budget = config.shorts?.transitions?.budget ?? config.motion.transitions.budget
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`
  const parts = [n(follow, 'follow move', 'follow moves'), n(depth, 'depth move', 'depth moves')]
  const said = spine ? `${parts.join(', ')} and the spine` : parts.join(' and ')
  const over = total > budget ? `shorts-follow-moves: ${said} count ${total} transitions, over the budget of ${budget}` : null
  return { follow, depth, spine, total, budget, over }
}

// The portrait rules: every footage beat fills the frame with frame; what a portrait cut cannot draw yet is refused.
// In a Short the designed beats come from its one Short shot (Ruling 30); a portrait list outside shorts/ keeps Card and Lines.
function portraitProblems(raw, { config, where, motion, inShort }) {
  const problems = []
  const beats = raw.beats
  const shots = shotsByBeat(motion ?? [], beats)
  beats.forEach((b, i) => {
    if (!b || typeof b !== 'object') return
    const at = where(i)
    if (b.meme !== undefined) problems.push(`${at}: memes are not in a portrait cut`)
    if (hasSource(b) && !b.frame) problems.push(`${at}: a footage beat in a portrait cut needs frame (follow, crop, fit or stack), or its 16:9 picture shows with bars`)
    const f = b.frame
    if (f && typeof f === 'object') {
      const fx = b.fx ?? {}
      if (fx.zoom !== undefined || fx.stage !== undefined || fx.drift !== undefined) problems.push(`${at}: frame replaces fx.zoom, fx.stage and fx.drift in a portrait cut`)
      const ownTarget = fx.target !== undefined || (b.verify !== undefined && [].concat(b.verify).length > 0)
      if (f.mode === 'follow' && !ownTarget) problems.push(`${at}: follow needs a target: fx.target or a verify text`)
      if (f.mode === 'crop' && Array.isArray(f.crop)) problems.push(...cropAspectProblems(f.crop, raw, config, 'full').map((m) => `${at}: ${m}`))
      if (f.mode === 'fit' && Array.isArray(f.crop)) problems.push(...fitProblems(f.crop, null, { width: raw.width ?? config.timeline.width, height: raw.height ?? config.timeline.height }).map((m) => `${at}: ${m}`))
      problems.push(...labelProblems(f).map((m) => `${at}: ${m}`))
      if (f.mode === 'stack') {
        for (const panel of ['top', 'bottom']) {
          const p = f[panel]
          if (Array.isArray(p?.crop)) problems.push(...cropAspectProblems(p.crop, raw, config, panel).map((m) => `${at}: ${m}`))
        }
        if (f.top?.follow && !f.top.follow.target && !ownTarget) problems.push(`${at}: follow needs a target: fx.target or a verify text`)
        if (f.bottom?.src !== undefined && !(f.bottom.src in (raw.media ?? {}))) problems.push(`${at}: the stack bottom's src "${f.bottom.src}" is not in media`)
      }
    }
    if (b.emphasis !== undefined && !voiceWords(b.voice).includes(String(b.emphasis).toLowerCase())) problems.push(`${at}: emphasis "${b.emphasis}" is not a word of this beat's voice line`)
    const shot = shots.get(i + 1)
    if (shot && inShort) {
      const comp = shot.composition ?? 'Card'
      if (PORTRAIT_COMPS.has(comp)) problems.push(`${at}: Card and Lines are not in a Short's drafting menu; ${MENU}`)
      else if (comp !== 'Short') problems.push(`${at}: ${comp} is not in a Short's drafting menu; ${MENU}`)
    } else if (shot) {
      const comp = shot.composition ?? 'Card'
      if (!PORTRAIT_COMPS.has(comp)) {
        problems.push(`${at}: ${comp} has no portrait layout yet; use footage with a frame, a Card or Lines`)
      } else {
        problems.push(...portraitTextProblems(shot.props ?? {}, comp).map((m) => `${at}: ${m}`))
      }
    }
  })
  return problems
}

// A recording time that names the time of day, as a Date; a day-only date (or none) cannot tell a moment, so null.
function momentOf(stamp) {
  if (typeof stamp !== 'string' || !/\d{1,2}:\d{2}/.test(stamp)) return null
  const t = new Date(stamp)
  return Number.isNaN(t.getTime()) ? null : t
}

/**
 * When each panel of a stack beat really starts: its recording's creation_time plus its in, as Dates; null when the
 * recording has no time of day. Also the two files. probe(file) returns the creation_time text (creation-time.mjs).
 */
export function stackTimes(raw, beat, { probe = probeCreation, root = '.' } = {}) {
  const file = (key) => (raw.media?.[key] === undefined ? null : path.resolve(root, expandHome(String(raw.media[key]))))
  const at = (key, inValue, pad = 0) => {
    const f = file(key)
    let t = null
    try { t = f ? momentOf(probe(f)) : null } catch { t = null }
    if (!t) return null
    let s
    try { s = Math.max(0, parseTime(inValue, 'in') - (pad ? parseTime(pad, 'pad') : 0)) } catch { return null }
    return new Date(t.getTime() + s * 1000)
  }
  const bottom = beat.frame.bottom
  return { top: at(beat.src, beat.in, beat.pad), bottom: at(bottom.src, bottom.in), topFile: file(beat.src), bottomFile: file(bottom.src) }
}

const clock = (d) => d.toISOString().slice(11, 19)

/** { warnings, notes } of one stack beat: its panels must show the same moment, or say why in frame.apart (Ruling 17). */
export function stackWarnings(raw, beat, at, { config, probe = probeCreation, root = '.' } = {}) {
  if (beat?.frame?.apart) return { warnings: [], notes: [`${at}: stack panels apart on purpose: ${beat.frame.apart}`] }
  const t = stackTimes(raw, beat, { probe, root })
  if (!t.top || !t.bottom) {
    const missing = [!t.top && t.topFile, !t.bottom && t.bottomFile].filter(Boolean).map((f) => path.basename(f))
    return { warnings: [`${at}: cannot tell whether the stack panels show the same moment (no recording time on ${[...new Set(missing)].join(' and ')}); check by eye, or say why in frame.apart`], notes: [] }
  }
  const apart = Math.abs(t.top - t.bottom) / 1000
  if (apart <= config.shorts.reframe.stackSyncSec) return { warnings: [], notes: [] }
  return { warnings: [`${at}: the stack panels are ${Math.round(apart)} s apart in real time (top ${clock(t.top)}, bottom ${clock(t.bottom)}); both should show the same moment, or say why in frame.apart`], notes: [] }
}

/** { problems, warnings } for a Short or a portrait cut; nothing for any other list. motion: the motion list's shots. */
export function shortLint(raw, { config, root, file, motion = null, probe = probeCreation, readLong = (p) => JSON.parse(fs.readFileSync(p, 'utf8')) }) {
  const problems = []
  const warnings = []
  const notes = []
  const beats = Array.isArray(raw?.beats) ? raw.beats : []
  const where = rawPlacer(raw, config)

  const width = raw?.width ?? config.timeline.width
  const height = raw?.height ?? config.timeline.height
  let short = null
  try { short = file && root ? shortOf(file, root) : null } catch { /* a bad folder name is refused before lint runs */ }
  if (height > width) {
    problems.push(...portraitProblems({ ...raw, beats }, { config, where, motion, inShort: !!short }))
    beats.forEach((b, i) => {
      if (b?.frame?.mode !== 'stack' || !b.frame.bottom || !(b.frame.bottom.src in (raw.media ?? {}))) return
      const s = stackWarnings(raw, b, where(i), { config, probe, root })
      warnings.push(...s.warnings)
      notes.push(...s.notes)
    })
  } else beats.forEach((b, i) => { if (b?.frame !== undefined) problems.push(`${where(i)}: frame is for a portrait cut; this cut is ${width}x${height}`) })

  if (!short) {
    if (raw?.short) problems.push('a list with a short object must sit at shorts/<name>/cut.json')
    return { problems, warnings, notes }
  }

  const sh = config.shorts
  const fps = raw?.fps ?? config.timeline.fps
  if (width !== sh.size.width || height !== sh.size.height || fps !== sh.fps) {
    problems.push(`a Short is ${sh.size.width}x${sh.size.height} at ${sh.fps} fps (config shorts); this list is ${width}x${height} at ${fps}`)
  }
  // the look is the video's own (spec section 4): no style, no Short
  if (sh.style === undefined || sh.style === null) problems.push(NO_STYLE)
  else problems.push(...styleProblems(sh.style))
  if (raw?.story?.thresholds) problems.push('a Short takes its story thresholds from config shorts.story; remove story.thresholds')
  beats.forEach((b, i) => {
    if ((i === 0) !== (b?.hookEnd === true)) problems.push(`${where(i)}: the first beat is the hook: it alone has hookEnd: true`)
  })
  if (beats.length && !String(beats[0]?.voice ?? '').trim()) problems.push(`${where(0)}: the hook beat needs its hook line as voice`)
  // one Short shot draws the whole Short (Ruling 28); its moves count against the transition budget (Ruling 31)
  const shortShots = (motion ?? []).filter((m) => m?.composition === 'Short')
  if (shortShots.length > 1) problems.push(`a Short's motion list holds one Short shot; this one has ${shortShots.length} (${shortShots.map((m) => m.name).join(', ')})`)
  // follow moves are counted on the real renders by QA (shorts-follow-moves); lint counts what the motion list says
  const count = transitionCount({ follow: 0, shot: shortShots[0] ?? null }, config)
  if (count.over) warnings.push(count.over)

  if (!raw.short) {
    problems.push(`a Short needs a top-level short object: { "from": "${LONG}", "fromStamp": "<the long cut's stamp>" }`)
    return { problems, warnings, notes }
  }
  problems.push(...mediaOutside(raw, { root, config }).map(outsideText))
  problems.push(...fromProblems(raw, { config, root, file, short, readLong, where, warnings }))
  return { problems, warnings, notes }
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
  const ctx = { longRaw, long, raw, media }
  let last = null
  raw.beats.forEach((b, i) => {
    if (!hasSource(b)) return
    const at = where(i)
    const r = read.beats[i]
    const own = spanProblem({ src: b.src, inSec: r.inSec, durSec: r.durSec, from: b.from, reach: b.reach }, ctx, 'this beat')
    if (own) problems.push(`${at}: ${own}`)
    const n = b.from?.beat
    if (Number.isInteger(n)) {
      if (last !== null && n < last) {
        // a flashback is allowed only with the owner's own words in from.waive.order; it stays visible as a warning
        const words = typeof b.from.waive?.order === 'string' ? b.from.waive.order.trim() : ''
        if (words) warnings.push(`${at}: goes back to long beat ${n} after long beat ${last} on the owner's waiver ("${words}")`)
        else problems.push(`${at}: from goes back to long beat ${n} after long beat ${last}; a Short keeps real order`)
      }
      last = Math.max(last ?? n, n)
    }
    const bottom = b.frame?.mode === 'stack' ? b.frame.bottom : null
    if (bottom && bottom.src in (raw.media ?? {})) {
      let inSec = null
      try { inSec = parseTime(bottom.in, 'in') } catch (e) { problems.push(`${at}: the stack bottom's ${e.message}`) }
      if (inSec !== null) {
        const p = bottom.from
          ? spanProblem({ src: bottom.src, inSec, durSec: r.durSec, from: bottom.from, reach: bottom.reach }, ctx, 'the stack bottom')
          : 'the stack bottom needs from: { "beat": <long beat number>, "label": "<its label>" }'
        if (p) problems.push(`${at}: ${p}`)
      }
    }
  })
  return problems
}

const REACH = 'say which moment it shows in reach: { "moment": "..." }'
const hasReach = (reach) => typeof reach?.moment === 'string' && reach.moment.trim() !== ''

// Why one span of a Short (a beat, or a stack's bottom panel) does not fit its long beat, or null. A span that plays
// another file or seconds past the long beat's needs reach with the moment it shows. who: 'this beat' or 'the stack
// bottom', the subject of the sentence.
function spanProblem({ src, inSec, durSec, from, reach }, { longRaw, long, raw, media }, who) {
  if (!from) return 'every footage beat of a Short needs from: { "beat": <long beat number>, "label": "<its label>" }'
  const n = from.beat
  const lb = longRaw.beats?.[n - 1]
  if (!lb) return `from names long beat ${n} "${from.label}", but the long cut has only ${longRaw.beats?.length ?? 0} beats`
  if (String(lb.label ?? '') !== from.label) return `from names long beat ${n} "${from.label}", but long beat ${n} is now "${lb.label ?? ''}"`
  const lr = long.beats[n - 1]
  if (lr.kind !== 'clip') return `from names long beat ${n}, which is a placeholder with no footage`
  if (hasReach(reach)) return null
  const mine = media(raw, src)
  const theirs = media(longRaw, lb.src)
  if (mine !== theirs) return `${who} plays ${mine}, not long beat ${n}'s ${theirs}; ${REACH}`
  const [a, z] = [inSec, inSec + durSec]
  const [c, d] = [lr.inSec, lr.inSec + lr.durSec]
  if (a < c - SLACK || z > d + SLACK) return `${who} runs ${num(a)} to ${num(z)} s of ${mine}, past long beat ${n}'s ${num(c)} to ${num(d)} s; ${REACH}`
  return null
}

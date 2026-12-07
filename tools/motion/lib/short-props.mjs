// What the one Short shot of a Short's motion list gets before it renders (Ruling 28): each beat's start and length on
// the Short timeline, each footage beat's vertical render (its privacy patches and reframe already in it), the video's
// style and the kit's geometry. The scene reads only its props, never the cut list or config.
import { bandBox } from '../../roughcut/lib/reframe.mjs'
import { beatFrames, rawSpan } from '../../roughcut/lib/timeline.mjs'
import { labelsOf } from './short-label.mjs'
import { kitOf, styleOf } from './short-style.mjs'

const PIECES = ['type', 'counter', 'standIn', 'hero', 'depth', 'block']
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v)
const isFootage = (b) => b?.src !== undefined && b?.placeholder === undefined

/** [{ beat, start, dur }] in seconds, from each beat's whole frames (read the way the timeline reads the cut list). */
export function shortTiming(raw, fps = raw.fps ?? 30) {
  let frames = 0
  return raw.beats.map((b, i) => {
    const span = rawSpan(b)
    if (!span) throw new Error(`beat ${i + 1} "${b.label ?? ''}" has no length the cut list can read`)
    const n = beatFrames(span, fps)
    const out = { beat: i + 1, start: frames / fps, dur: n / fps }
    frames += n
    return out
  })
}

/**
 * The props the motion tool fills for a Short shot: { seconds, timing, heroes, labels, style, kit, safe }. heroFile(i) is the
 * vertical render of 0-based beat i (yt cut focus), or null when there is none yet. A footage beat always has a hero:
 * every Short beat fills the frame.
 */
export function shortProps({ raw, config, shot, heroFile }) {
  const style = styleOf(config)
  const fps = raw.fps ?? config.timeline.fps
  const timing = shortTiming(raw, fps)
  const heroes = {}
  raw.beats.forEach((b, i) => {
    if (!isFootage(b)) return
    const file = heroFile(i)
    if (!file) throw new Error(`${shot.name}: beat ${i + 1} "${b.label ?? ''}" has no vertical render yet; run yt cut focus`)
    // a fit frame is a band wider than 9:16: the hero is that band alone, so the Short's own backdrop shows above and below
    const band = b.frame?.mode === 'fit' ? bandBox(b.frame.crop, { width: raw.width ?? 1080, height: raw.height ?? 1920 }) : undefined
    heroes[i + 1] = { file: `file:${file}`, sharp: raw.screens?.[b.src]?.sharp === true, ...(band ? { band } : {}) }
  })
  // the panel labels of each stack beat, drawn by the scene on the page
  const labels = {}
  raw.beats.forEach((b, i) => {
    const l = labelsOf(b.frame, { style, safe: config.shorts.safeBox, look: config.shorts.look })
    if (l.length) labels[i + 1] = l
  })
  const last = timing.at(-1)
  return { seconds: last ? Math.round((last.start + last.dur) * fps) / fps : 0, timing, heroes, labels, style, kit: kitOf(config), safe: config.shorts.safeBox }
}

/** Every problem of a Short shot's props, as sentences (the motion tool prefixes the composition). */
export function shortShotProblems(p) {
  const out = []
  if (!isObj(p.beats)) return ['needs beats: { "<Short beat number>": { type, counter, standIn, hero, depth, block } }']
  const n = Array.isArray(p.timing) ? p.timing.length : null
  for (const [k, beat] of Object.entries(p.beats)) {
    const num = Number(k)
    if (!Number.isInteger(num) || num < 1) { out.push(`beats key "${k}" is not a beat number`); continue }
    if (n !== null && num > n) out.push(`beat ${num} is not a beat of the Short (it has ${n})`)
    if (!isObj(beat)) { out.push(`beat ${num}: an object of kit pieces`); continue }
    for (const piece of Object.keys(beat)) if (!PIECES.includes(piece)) out.push(`beat ${num}: "${piece}" is not a kit piece (${PIECES.join(', ')})`)
    if (beat.type !== undefined && !(Array.isArray(beat.type) && beat.type.every((l) => isObj(l) && typeof l.text === 'string'))) out.push(`beat ${num}: type is a list of { text, at, accent? }`)
    // accent: the punch words the text block draws in the accent role (shorts.style.text accent "marked"), words of the line
    for (const l of Array.isArray(beat.type) ? beat.type : []) {
      if (l?.accent === undefined) continue
      const words = String(l.text).split(/\s+/).map((w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
      if (!Array.isArray(l.accent) || l.accent.some((a) => typeof a !== 'string' || !words.includes(a.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')))) out.push(`beat ${num}: the type line "${l.text}" has accent ${JSON.stringify(l.accent)}; it is a list of words of that line`)
    }
    // block: this beat's own place for the text block: { top?, size?, avoid?: [{ x, y, w, h, what? }] } in design pixels
    if (beat.block !== undefined) {
      const b = beat.block
      const box = (r) => isObj(r) && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(r[k])) && r.w > 0 && r.h > 0
      if (!isObj(b) || (b.top !== undefined && !Number.isFinite(b.top)) || (b.size !== undefined && !(Number.isFinite(b.size) && b.size >= 60 && b.size <= 220)) || (b.avoid !== undefined && !(Array.isArray(b.avoid) && b.avoid.every(box)))) out.push(`beat ${num}: block is { top, size (60 to 220), avoid: [{ x, y, w, h, what }] } in pixels`)
    }
    if (beat.depth !== undefined && !(isObj(beat.depth?.cause) && Number.isFinite(beat.depth.cause.x) && Number.isFinite(beat.depth.cause.y))) out.push(`beat ${num}: a depth move needs a cause ({ "cause": { "x": .., "y": .. } }, the point in the beat before that becomes this one)`)
    if (beat.depth !== undefined && num === 1) out.push('beat 1: a depth move needs a beat before it')
    if (beat.hero !== undefined && !['full', 'under'].includes(typeof beat.hero === 'string' ? beat.hero : beat.hero?.box)) out.push(`beat ${num}: hero is "full", "under" or { "box": "full" | "under", "page", "focus", "scale" }`)
  }
  if (p.spine !== undefined) {
    const s = p.spine?.steps
    const ok = Array.isArray(s) && s.length > 0 && s.every((x, i) => Number.isInteger(x) && x >= 1 && (n === null || x <= n) && (i === 0 || x > s[i - 1]))
    if (!ok) out.push('spine steps end on beats in order, each once ({ "steps": [2, 4, 6] }: the beat each step ends on)')
  }
  return out
}

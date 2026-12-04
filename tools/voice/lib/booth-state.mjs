// The booth's working state, <output>/audio/booth.json: { version: 1, lines, segments, approved, picked, cleared } (the format
// lib/assemble.mjs reads; approved, picked and cleared are keyed by the line's slug). Takes are files in voice.booth.takes.
// Nothing here deletes one; dropOldTakes only names the takes the booth deletes when voice.booth.keepOldTakes is false.
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { assignTakes } from './lines.mjs'

export const boothFile = (config) => path.join(config.paths.output, 'audio', 'booth.json')
export const takesDir = (config, root) => path.resolve(root, expandHome(config.voice?.booth?.takes ?? 'voice/takes'))

const num = (x) => +x.toFixed(3)

/** The state as saved, or null when there is none. Throws a plain sentence for a file that cannot be read. */
export function readBooth(file) {
  if (!fs.existsSync(file)) return null
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'))
    return { version: 1, lines: [], segments: [], approved: {}, picked: {}, cleared: {}, ...s }
  } catch (e) {
    throw new Error(`could not read the booth state ${file}: ${e.message}`)
  }
}

/** Writes the state in one step (a half-written file is never seen). */
export function writeBooth(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(state, null, 1)}\n`)
  fs.renameSync(`${file}.part`, file)
}

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/**
 * The saved state against the cut's lines as they are now. The snapshot of lines is replaced by the new ones. A line whose text
 * changed since it was recorded forgets its takes and approval (a take of old words must never read the new ones; the audio
 * stays on disk), so yt voice assemble names it as missing. A line whose slot moved is only noted: its take may no longer fit.
 * Returns { state, notes: [plain sentences] }.
 */
export function refreshLines(old, lines) {
  const state = old ? { ...old, approved: { ...old.approved }, picked: { ...old.picked }, cleared: { ...old.cleared } } : { version: 1, lines: [], segments: [], approved: {}, picked: {}, cleared: {} }
  const notes = []
  const was = new Map((old?.lines ?? []).map((l) => [l.slug, l]))
  for (const l of lines) {
    const o = was.get(l.slug)
    if (!o) continue
    if (oneLine(o.text) !== oneLine(l.text)) {
      delete state.approved[l.slug]
      delete state.picked[l.slug]
      state.cleared[l.slug] = state.segments.length
      notes.push(`line ${l.n} (${l.slug}) changed since it was recorded: its takes are set aside, record it again`)
    } else if (Math.abs(o.slotStart - l.slotStart) > 0.05 || Math.abs(o.slotEnd - l.slotEnd) > 0.05) {
      notes.push(`line ${l.n} (${l.slug}) moved from ${o.slotStart.toFixed(1)} s to ${l.slotStart.toFixed(1)} s: its take was recorded at the old time, check it`)
    }
  }
  state.lines = lines.map(({ n, label, slug, text, slotStart, slotEnd }) => ({ n, label, slug, text, slotStart, slotEnd }))
  return { state, notes }
}

/** The next free take name in the folder: after every seg-NNNN.wav there, so a reset list never reuses one. */
export function nextTakeName(dir) {
  const used = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => Number(/^seg-(\d+)\.wav$/.exec(f)?.[1] ?? 0)) : []
  return `seg-${String(Math.max(0, ...used) + 1).padStart(4, '0')}.wav`
}

/** A saved take as a segment of the state. */
export const segmentOf = ({ file, offset, dur, voiced, at = new Date().toISOString() }) => ({ file, offset: num(offset), dur: num(dur), voiced, at })

/**
 * The older takes a new take makes old (voice.booth.keepOldTakes false). The new take becomes the take of every line it covers:
 * those lines drop their pick and approval. An older take of one of those lines is dropped unless it is still the take of
 * another line. Returns { state: the state without the dropped segments (a reset line's count is moved so it still points
 * just past its reset), drop: [file] }; the state passed in is not changed. The caller deletes the files.
 */
export function dropOldTakes(state, file) {
  const before = assignTakes(state.lines, state.segments, state.approved, state.cleared, state.picked)
  const covered = state.lines.filter((l) => before[l.n]?.takes.includes(file))
  const out = { ...state, approved: { ...state.approved }, picked: { ...state.picked }, cleared: { ...state.cleared } }
  if (!covered.length) return { state: out, drop: [] }
  for (const l of covered) {
    delete out.approved[l.slug]
    delete out.picked[l.slug]
  }
  const after = assignTakes(out.lines, out.segments, out.approved, out.cleared, out.picked)
  const used = new Set(Object.values(after).map((a) => a.file))
  const older = new Set(covered.flatMap((l) => before[l.n].takes).filter((f) => f !== file))
  const drop = out.segments.map((g) => g.file).filter((f) => older.has(f) && !used.has(f))
  const gone = new Set(drop)
  for (const [slug, k] of Object.entries(out.cleared)) out.cleared[slug] = k - out.segments.slice(0, k).filter((g) => gone.has(g.file)).length
  out.segments = out.segments.filter((g) => !gone.has(g.file))
  return { state: out, drop }
}

/**
 * keepOldTakes false, the reset buttons: the takes leave the list for good and are named in drop (the caller deletes
 * the files after writing the list). slug: reset that line; its takes go, except one another line still uses (that one is
 * set aside for this line only). slug null: reset all, every take goes.
 */
export function resetTakes(state, slug) {
  if (slug == null) return { state: { ...state, segments: [], approved: {}, picked: {}, cleared: {} }, drop: state.segments.map((g) => g.file) }
  const before = assignTakes(state.lines, state.segments, state.approved, state.cleared, state.picked)
  const line = state.lines.find((l) => l.slug === slug)
  const out = { ...state, approved: { ...state.approved }, picked: { ...state.picked }, cleared: { ...state.cleared } }
  delete out.approved[slug]
  delete out.picked[slug]
  const mine = new Set(line && before[line.n] ? before[line.n].takes : [])
  const others = new Set(state.lines.filter((l) => l.slug !== slug).flatMap((l) => before[l.n]?.takes ?? []))
  const gone = new Set([...mine].filter((f) => !others.has(f)))
  for (const [s, k] of Object.entries(out.cleared)) out.cleared[s] = k - out.segments.slice(0, k).filter((g) => gone.has(g.file)).length
  out.segments = out.segments.filter((g) => !gone.has(g.file))
  out.cleared[slug] = out.segments.length
  return { state: out, drop: [...gone] }
}

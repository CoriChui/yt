// What the stage reader reads: files, their times, content hashes, and where a video's beats are. No stage logic here.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'

import { statePaths } from '../../rec/lib/state.mjs'
import { lastStop } from '../../moments/lib/stale.mjs'
import { cutHash } from '../../roughcut/lib/cut-hash.mjs'
import { motionListFor } from '../../roughcut/lib/shot-beats.mjs'
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs'
import { flowOf } from './config.mjs'

export const sha = (v) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v ?? null)).digest('hex').slice(0, 16)

/** The file's time in ms, or 0 when there is none. */
export const mtime = (file) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0

/** A file that is there and cannot be read: the reader turns it into an owner stage that names it. */
export class BrokenFile extends Error {}

/** The parsed file, null when there is none; throws BrokenFile naming it when it does not parse. */
export function readJson(file) {
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new BrokenFile(`${basename(file)} cannot be read (${e.message})`)
  }
}

/** The file's text, or '' when there is none or it cannot be read as one. */
export function readText(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

/** The video's output folder, absolute. */
export function outputOf(root, config) {
  const out = config?.paths?.output
  return typeof out === 'string' && out ? (isAbsolute(out) ? out : resolve(root, out)) : null
}

/** When a recording last stopped, in ms, or null. Read from the log file, never from yt rec status. */
export function recordedAt(root, config) {
  return outputOf(root, config) ? lastStop(statePaths(config, root).dir) : null
}

/** The picked hook, or null. */
export const readPick = (root) => readJson(join(root, 'hook', 'pick.json'))

/**
 * Was this video's plan recorded: a recording stopped after the hook pick, or one whose moments are mined already (so picking
 * the hook again after a recording does not undo it). Returns the stop's time, or null.
 */
export function recordedPlan(root, config) {
  const stop = recordedAt(root, config)
  if (stop === null) return null
  let at = NaN
  try { at = Date.parse(readPick(root)?.at ?? '') } catch { /* the hook stage names the broken file */ }
  if (!Number.isFinite(at) || stop > at) return stop
  return mtime(join(root, 'moments', 'moments.json')) > stop ? stop : null
}

/** A planned beat's voice is a written line or a mark: "no" for none, "owner" for the owner's own words, "yes" for a line to write. */
function plannedVoice(v) {
  const t = line(v === true ? 'yes' : v === false ? 'no' : v)
  const mark = t.toLowerCase()
  if (['no', 'none', ''].includes(mark)) return { voice: '', quiet: mark !== '' }
  return { voice: mark === 'owner' ? '' : t, quiet: false }
}

const line = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()

/**
 * Where the beats are now: { kind: 'planned' | 'cut' | 'none', file, raw, beats: [{ label, text, voice, quiet }], hash, stamp }.
 * hash is the fingerprint of everything in them; text leaves the voice line out, so putting a picked line in does not count
 * as a new beat. voice on a planned beat is "" when nothing is to be written for it. quiet: a beat that takes no line of its own. stamp is the cut's own fingerprint (null for a planned file).
 */
export function beatsSource(root, config) {
  const flow = flowOf(config)
  const cutFile = join(root, 'cut.json')
  const stop = recordedPlan(root, config)
  const real = !flow?.beats || (stop !== null && mtime(cutFile) > stop)
  if (!real) {
    const file = resolve(root, flow.beats)
    const raw = readJson(file)
    const list = Array.isArray(raw) ? raw : raw?.beats
    if (!Array.isArray(list) || !list.length) return { kind: 'none', file, raw, beats: [], hash: sha(''), stamp: null }
    const beats = list.map((b, i) => ({
      label: line(b?.label) || line(b?.title) || `beat ${i + 1}`,
      text: line([b?.change, b?.scene, b?.note, b?.why].filter(Boolean).join(' ')),
      ...plannedVoice(b?.voice), ...(b?.ownSound === true ? { quiet: true } : {}),
    }))
    return { kind: 'planned', file, raw, beats, hash: sha(readText(file)), stamp: null }
  }
  const raw = readJson(cutFile)
  const list = raw?.beats
  if (!Array.isArray(list) || !list.length) return { kind: 'none', file: cutFile, raw, beats: [], hash: sha(''), stamp: null }
  const runs = voiceRuns(list)
  const beats = list.map((b, i) => ({
    label: line(b?.label), text: line([b?.scene, b?.note].filter(Boolean).join(' ')), voice: line(b?.voice),
    quiet: b?.ownSound === true || (runs.owner[i] >= 0 && runs.owner[i] !== i),
  }))
  const stamp = stampOf(raw, { root, config, file: cutFile })
  return { kind: 'cut', file: cutFile, raw, beats, hash: stamp, stamp }
}

/** The cut's fingerprint as every other tool takes it, or a hash of its text when the cut is too broken to fingerprint. */
export function stampOf(raw, { root, config, file = join(root, 'cut.json') }) {
  try {
    return cutHash(raw, { motion: motionListFor(file, root)?.list ?? null, fps: config?.timeline?.fps ?? null })
  } catch {
    return sha(raw)
  }
}

/** The text of every hook/outliers*\/outliers.md, joined, or '' when there is none. */
export function outliersText(root) {
  const dir = join(root, 'hook')
  if (!existsSync(dir)) return ''
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith('outliers'))
    .map((d) => readText(join(dir, d.name, 'outliers.md')))
    .filter(Boolean)
    .join('\n')
}

/** The last yt build line of the long cut, or null. */
export function lastBuild(output) {
  const lines = readText(join(output, 'build', 'timings.jsonl')).split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const j = JSON.parse(lines[i])
      if (j?.kind === 'build' && j.cut === 'cut') return j
    } catch { /* a blank or half-written line */ }
  }
  return null
}

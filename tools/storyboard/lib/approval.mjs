// The owner's storyboard verdict, kept in the video folder (storyboard/approvals.jsonl, tracked: it is the
// owner's call) with their words and the cut's fingerprint. Lines are never removed: a clear voids the
// newest approval. A cut whose fingerprint changed since is stale, and the beats that changed are named
// by timeline time. yt build --final needs a current approval; a rough build only says so.
// An approval needs a storyboard made for the cut as it is now (the sidecar record yt storyboard writes),
// so a yes is never recorded for a cut nobody saw.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { beatHashes, cutHash, musicHash } from '../../roughcut/lib/cut-hash.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { fmtTimeline, rawStarts } from '../../roughcut/lib/timeline.mjs'

const fileOf = (root) => join(root, 'storyboard', 'approvals.jsonl')
const PROBLEMS = 'the cut list has problems: run yt cut lint to see them'

function entries(root) {
  const f = fileOf(root)
  if (!existsSync(f)) return []
  return readFileSync(f, 'utf8').split('\n').flatMap((l) => {
    try {
      return [JSON.parse(l)]
    } catch {
      return []
    }
  })
}

function liveApprovals(root) {
  const live = []
  for (const e of entries(root)) {
    if (e.cleared) live.pop()
    else if (e.hash) live.push(e)
  }
  return live
}

/** The newest approval no clear voided, or null. */
export const liveApproval = (root) => liveApprovals(root).at(-1) ?? null

const append = (root, e) => {
  mkdirSync(join(root, 'storyboard'), { recursive: true })
  appendFileSync(fileOf(root), JSON.stringify(e) + '\n')
}

/** The sidecar yt storyboard writes next to its page: <out>/storyboard/<cut>-storyboard.json. */
export const sheetRecordFile = (config, cutFile) => join(config.paths.output, 'storyboard', `${basename(cutFile, '.json')}-storyboard.json`)

export function writeSheetRecord(file, hash, { now = () => new Date() } = {}) {
  writeFileSync(file, JSON.stringify({ hash, at: now().toISOString() }, null, 2) + '\n')
}

/** The sidecar record ({ hash, at }), or null. */
export function readSheetRecord(file) {
  try {
    const r = JSON.parse(readFileSync(file, 'utf8'))
    return typeof r?.hash === 'string' ? r : null
  } catch {
    return null
  }
}

/** Null when the cut reads, else what is wrong. */
function cutProblem(cut, config) {
  if (!Array.isArray(cut?.beats) || !cut.beats.length) return 'the cut list has no beats'
  try {
    readCut(cut, { config })
    return null
  } catch {
    return PROBLEMS
  }
}

/**
 * Records the owner's yes. record: the storyboard sidecar ({ hash }) the owner was shown. Throws when the cut
 * has no beats or problems, or when no storyboard was made for the cut as it is now. night: the night folder, for an
 * overnight build's approval of the cut it finished under the owner's standing words; it needs a live approval of the
 * owner's own before it, and the owner's next approval replaces it.
 */
export function approve(root, cut, words, { config, motion = null, record = null, night = null, now = () => new Date() }) {
  const problem = cutProblem(cut, config)
  if (problem) throw new Error(problem)
  // a night approval finishes a story the owner already approved: it is never the first yes (owner, 2026-12-13)
  if (night && !liveApprovals(root).some((e) => !e.night)) throw new Error('a night approval needs the owner\'s own storyboard approval first: the story is theirs to approve')
  const fps = config?.timeline?.fps ?? null
  const hash = cutHash(cut, { motion, fps })
  if (record?.hash !== hash) throw new Error('the storyboard on disk is not for the cut as it is now: make the storyboard with yt storyboard and show it first')
  const e = { at: now().toISOString(), hash, beats: beatHashes(cut, { motion }), music: musicHash(cut, { fps }), words, ...(night ? { night: String(night) } : {}) }
  append(root, e)
  return e
}

/** Voids the newest live approval; returns it, or null (writing nothing) when there is none. */
export function clearApproval(root, { now = () => new Date() } = {}) {
  const live = liveApproval(root)
  if (!live) return null
  append(root, { at: now().toISOString(), cleared: live.hash })
  return live
}

/**
 * { state: 'approved' | 'stale' | 'none' | 'broken', approval, changed: ['beat 2 at 0:01.0', ...], message? }.
 * It never throws on a cut list with problems: that is 'broken', and lint names the problems.
 */
export function approvalStatus(root, cut, { config, motion = null }) {
  const approval = liveApproval(root)
  const problem = cutProblem(cut, config)
  if (problem) return { state: 'broken', approval, changed: [], message: problem }
  if (!approval) return { state: 'none', approval: null, changed: [] }
  const tfps = config?.timeline?.fps ?? null
  if (approval.hash === cutHash(cut, { motion, fps: tfps })) return { state: 'approved', approval, changed: [] }
  const now = beatHashes(cut, { motion })
  // the same forgiving clock lint uses
  const fps = Number.isInteger(cut.fps) && cut.fps > 0 ? cut.fps : config.timeline?.fps ?? 60
  const starts = rawStarts(cut.beats, fps)
  const at = (i) => `beat ${i + 1} at ${fmtTimeline(starts[i].start)}`
  const changed = []
  now.forEach((h, i) => {
    if (i >= (approval.beats ?? []).length) changed.push(`${at(i)} is new`)
    else if (h !== approval.beats[i]) changed.push(at(i))
  })
  const gone = (approval.beats ?? []).length - now.length
  if (gone > 0) changed.push(`${gone} beat${gone === 1 ? '' : 's'} removed from the end`)
  if (approval.music && approval.music !== musicHash(cut, { fps: tfps })) changed.push('the music')
  // an approval made before the fingerprint read the cut this way matches no beat
  if (!changed.length) changed.push('the cut as a whole')
  return { state: 'stale', approval, changed }
}

/** For yt build: { ok, message }. final: a render for real, which needs the owner's current approval. */
export function storyboardGate(root, cut, { config, final, motion = null }) {
  const s = approvalStatus(root, cut, { config, motion })
  // lint, the build's first step, names the problems and stops the build before anything renders
  if (s.state === 'approved' && s.approval.night) return { ok: true, message: `the storyboard was approved by an overnight build (${s.approval.night}) under the owner's standing words, not by the owner looking: show them the storyboard in the morning` }
  if (s.state === 'approved' || s.state === 'broken') return { ok: true, message: null }
  const message = s.state === 'none'
    ? 'the storyboard is not approved: run yt storyboard, show it to the owner, and record their yes with yt storyboard approve --words "<their words>"'
    : `the storyboard changed since the owner approved it: ${s.changed.join(', ')}. Show the new one and record their yes again`
  return { ok: !final, message }
}

// yt refs status: what the study holds, what is stale, and the one-line warning yt flow prints.
import fs from 'node:fs'
import path from 'node:path'

import { staleIds } from './coder.mjs'
import { buildQueries, queriesHash } from './inputs.mjs'
import { libraryDir, studyDir } from './paths.mjs'
import { loadRubric, readRecord } from './records.mjs'

const STUDY_FILES = ['queries.json', 'candidates.json', 'concept.json', 'set.json', 'report.json']
const LIBRARY_FILES = ['snapshot.json', 'transcript.json', 'measures.json', 'coded.json', 'deep.json']

const idsOf = (set) => ['proven', 'trending', 'controls'].flatMap((k) => (set?.[k] ?? []).map((r) => r.id))
const fold = (q) => String(q).trim().replace(/\s+/g, ' ').toLowerCase()
const mtime = (file) => { try { return fs.statSync(file).mtimeMs } catch { return null } }
const safeRead = (file, kind) => { try { return readRecord(file, { kind }) } catch { return null } }

/** True when queries.json no longer matches what the front doors give now. false when it cannot be told (no pitch, a failed read). */
function queriesChanged(dir, root, config, readers = {}) {
  try {
    const old = safeRead(path.join(dir, 'queries.json'), 'queries')
    if (!old?.hash || !Array.isArray(old.queries)) return false
    const format = old.format ?? 'long'
    const owner = old.queries.filter((x) => x.from === 'owner').map((x) => x.q)
    const lane = old.queries.some((x) => x.from === 'lane')
    const now = buildQueries({ root, config, owner, lane, format, ...readers })
    // findRun appends the finder's own queries from earlier rounds (after the front doors, deduped); do the same.
    const seen = new Set(now.queries.map((x) => fold(x.q)))
    const all = [...now.queries]
    for (const x of old.queries) if (x.from === 'finder' && !seen.has(fold(x.q))) { seen.add(fold(x.q)); all.push(x) }
    return queriesHash(all, format) !== old.hash
  } catch { return false }
}

/** The counts and the stale fields of one study. Reads only; a missing file counts as nothing. */
export function statusOf({ root = null, out = null, config }) {
  const dir = studyDir({ root, out })
  const rubric = loadRubric()
  const hand = new Set()
  const note = (file, rec) => { if (rec?.hand_made) hand.add(file) }

  const study = {}
  for (const f of STUDY_FILES) {
    study[f] = safeRead(path.join(dir, f), f.replace('.json', ''))
    note(path.join(dir, f), study[f])
  }
  const { 'queries.json': queries, 'candidates.json': cand, 'set.json': set } = study

  const s = {
    lane: queries ? `${queries.channel ?? '?'}, ${queries.format ?? 'long'}` : 'none',
    queries: queries?.queries?.length ?? 0,
    candidates: cand?.rows?.length ?? 0,
    set: { proven: set?.proven?.length ?? 0, trending: set?.trending?.length ?? 0, controls: set?.controls?.length ?? 0 },
    fetched: 0, coded: 0, stale: [], deep: 0, transcripts: {}, hand_made: [], reportStale: false,
  }
  const sources = [...new Set((queries?.queries ?? []).map((q) => q.from))]
  if (sources.length) s.lane += ` (queries from ${sources.join(', ')})`

  for (const id of idsOf(set)) {
    let vdir
    try { vdir = libraryDir(config, id) } catch { continue }
    const rec = {}
    for (const f of LIBRARY_FILES) {
      rec[f] = safeRead(path.join(vdir, f), f.replace('.json', ''))
      note(path.join(vdir, f), rec[f])
    }
    if (!rec['snapshot.json']) continue
    s.fetched++
    const src = rec['transcript.json']?.source
    if (src) s.transcripts[src] = (s.transcripts[src] ?? 0) + 1
    if (rec['deep.json']) s.deep++
    // stale = a stored field whose v is not the rubric's v (measures), or a model field the coded.json lacks at the rubric's v (the coder's own rule)
    const fields = []
    for (const [fid, e] of Object.entries(rec['measures.json']?.fields ?? {})) {
      const rf = rubric.fields.find((x) => x.id === fid)
      if (rf && e?.v !== rf.v) fields.push(fid)
    }
    if (rec['coded.json']) {
      s.coded++
      fields.push(...staleIds(rubric, rec['coded.json']))
    }
    if (fields.length) s.stale.push({ id, fields })
  }
  s.hand_made = [...hand].sort()
  const r = mtime(path.join(dir, 'report.json'))
  const st = mtime(path.join(dir, 'set.json'))
  s.reportStale = r !== null && st !== null && r < st
  return s
}

/** statusOf as short lines for the terminal. */
export function statusLines(s) {
  const lines = [
    `lane: ${s.lane}`,
    `queries ${s.queries}, candidates ${s.candidates}`,
    `set: ${s.set.proven} proven, ${s.set.trending} trending, ${s.set.controls} controls`,
    `fetched ${s.fetched}, coded ${s.coded}, deep-read ${s.deep}`,
    `transcripts: ${Object.entries(s.transcripts).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`,
  ]
  lines.push(s.stale.length ? `stale (rubric moved on): ${s.stale.length} videos` : 'stale: none')
  for (const x of s.stale.slice(0, 10)) lines.push(`  ${x.id}: ${x.fields.join(', ')}`)
  if (s.stale.length > 10) lines.push(`  and ${s.stale.length - 10} more`)
  if (s.hand_made.length) lines.push(`hand made (no schema_version): ${s.hand_made.join(', ')}`)
  if (s.reportStale) lines.push('report.json is older than set.json: run yt refs report')
  return lines
}

/** One line for yt flow, or null when the video has no refs/. Never throws, never changes a stage. */
/** readers: { readPitch, readIdea, readLane } handed to buildQueries (tests). */
export function flowWarning(root, config, readers = {}) {
  try {
    if (!root || !fs.existsSync(path.join(root, 'refs'))) return null
    const s = statusOf({ root, config })
    let line = `refs: ${s.fetched} fetched, ${s.deep} deep-read`
    if (s.reportStale) line += ', report older than the set'
    if (queriesChanged(path.join(root, 'refs'), root, config, readers)) line += ', queries changed since the set'
    return line
  } catch { return null }
}

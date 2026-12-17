// The files a fact ref is checked against: the moments, the outlier results and tags, and the pitch's evidence.
// Shared by the hook CLI and the packaging candidates check, so a ref means the same in both. Every loader throws
// an Error whose message is what the CLI prints; callers turn it into their own failure.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { findPitch } from '../../init/lib/pitch.mjs'
import { configSource } from '../../init/lib/source.mjs'
import { pitchRefs } from './score.mjs'
import { readRecord } from '../../refs/lib/records.mjs'

export function readJson(file, what) {
  if (!existsSync(file)) return { missing: true }
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) }
  } catch (e) {
    throw new Error(`${file}: ${what} is not valid JSON (${e.message})`)
  }
}

// The ids in moments/moments.json, or null when there is no such file yet.
export function readMomentIds(root, { required = false } = {}) {
  const file = join(root, 'moments', 'moments.json')
  const doc = readJson(file, 'the moments file')
  if (doc.missing) {
    if (required) throw new Error(`${file} does not exist; run /yt:moments first, then check the hook`)
    return null
  }
  if (!Array.isArray(doc.value) || !doc.value.every(m => typeof m?.id === 'string' && m.id)) throw new Error(`${file} must be an array of moments, each with a string id`)
  return new Set(doc.value.map(m => m.id))
}

export function readPitch(config, fixture) {
  try {
    const fixturePath = fixture ? resolve(fixture) : config.scout.fixture
    return findPitch(config.pitch.id, { dbPath: configSource(config, { fixture: Boolean(fixturePath) }).dbPath, fixturePath })
  } catch (e) {
    throw new Error(`could not read pitch ${config.pitch?.id}, so its evidence can't be checked: ${e.message}`)
  }
}

// A list of rows, each an object with an id, or an empty list when the file isn't there yet.
function readRows(file, what, fix) {
  const doc = readJson(file, what)
  if (doc.missing) return []
  if (!Array.isArray(doc.value)) throw new Error(`${file}: ${what} must be a list (a JSON array); ${fix}`)
  const i = doc.value.findIndex(r => !r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id)
  if (i >= 0) throw new Error(`${file}: ${what} must hold rows that are each an object with an id; entry ${i + 1} is not. ${fix}`)
  return doc.value
}

export const readOutliers = root => readRows(join(root, 'hook', 'outliers', 'outliers.json'), 'the outlier results', 'run yt outliers search again to rewrite it')
export const readTags = root => readRows(join(root, 'hook', 'outlier-tags.json'), 'the outlier tags', 'the agent writes it from outliers.json (see /yt:hook)')

// The reference study's facts, from <root>/refs/report.json (or the set's proven rows before a report exists). A missing
// file is normal: the sets are empty and a refs: fact fails with the fix. setRows feed the family stats only.
export function readRefsReport(root) {
  const dir = join(root, 'refs')
  let report = null
  let set = null
  try {
    report = readRecord(join(dir, 'report.json'), { kind: 'the reference report' })
    if (!report) set = readRecord(join(dir, 'set.json'), { kind: 'the reference set' })
  } catch (e) {
    throw new Error(`${join(dir, 'report.json')}: the reference report is not readable (${e.message})`)
  }
  const refsLines = new Set((report?.lines ?? []).map(l => l?.ref).filter(r => typeof r === 'string'))
  const refsVideos = new Set(Array.isArray(report?.videos) ? report.videos : [])
  const setRows = report
    ? Object.entries(report.multiples ?? {}).map(([id, score]) => ({ id, score }))
    : (set?.proven ?? []).filter(p => p?.id && Number.isFinite(p.multiple)).map(p => ({ id: p.id, score: p.multiple }))
  return { refsLines, refsVideos, setRows }
}

// What factProblems checks a ref against: the pitch's evidence, the outlier ids, and the moment ids (null before moments exist).
export function factRefs({ root, config, fixture = null, momentsRequired = false }) {
  const refs = pitchRefs(readPitch(config, fixture))
  for (const o of readOutliers(root)) if (o?.id) refs.outlierIds.add(o.id)
  const { refsLines, refsVideos } = readRefsReport(root)
  return { ...refs, refsLines, refsVideos, momentIds: readMomentIds(root, { required: momentsRequired }) }
}

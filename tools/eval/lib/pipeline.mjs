// The golden run's pure parts: which steps run, how step output is cleaned of volatile text, the shape of a run's result,
// and the compare of two results. Times are timeline times (m:ss.s).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { fmtTimeline } from '../../roughcut/lib/timeline.mjs'

// Light: no focus renders, captions, times, preview or qa. (The timeline step writes the FCPXML and may render slates, retimes
// and music with ffmpeg the first time; verify reads frames and OCR, nothing is encoded. picture without --draft only checks.)
export const LIGHT_STEPS = ['lint', 'story', 'coverage', 'verify', 'honesty', 'picture', 'timeline']
export const FULL_STEPS = [...LIGHT_STEPS, 'preview', 'qa']

/**
 * The steps of an eval run: buildSteps output filtered by name, in its order. The packaging check goes last when the snapshot
 * has packaging/upload.json. Its argv starts with the yt entry (the first step's), like the others.
 */
export function evalSteps(allSteps, { full = false, packaging = false } = {}) {
  const want = new Set(full ? FULL_STEPS : LIGHT_STEPS)
  // a review copy: 720p is enough to judge it by, and cheaper than the 1080p default
  const steps = allSteps.filter((s) => want.has(s.name)).map((s) => (s.name === 'preview' && !s.argv.includes('--height') ? { ...s, argv: [...s.argv, '--height', '720'] } : s))
  if (packaging) {
    const first = allSteps[0]?.argv ?? []
    steps.push({ name: 'packaging', argv: [first[0], 'packaging', 'check', first.at(-1)] })
  }
  return steps
}

/**
 * Step output as comparable lines: ISO times, the date and time in a timeline name, "in 1.2 s" style durations and the snapshot and
 * run folder paths are dropped; lines are trimmed and empty ones dropped. `roots` are extra absolute folders to drop (the run folder).
 */
export function normalize(text, { roots = [] } = {}) {
  let t = String(text)
  for (const r of [...roots].sort((a, b) => b.length - a.length)) if (r) t = t.split(r).join('<run>')
  t = t
    .replace(/\S*\/_eval\/[a-z0-9-]+\/runs\/[0-9TZ-]+/g, '<run>')
    .replace(/\S*\/_eval\/[a-z0-9-]+/g, '<snapshot>')
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?/g, '')
    .replace(/\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d)?/g, '')
    .replace(/\b(?:in|took|after) \d+(?:\.\d+)?\s?(?:ms|s|sec|seconds|min)\b(?: \d\d s)?/g, '')
    .replace(/\(\d+(?:\.\d+)?\s?(?:ms|s|sec)\)/g, '')
  return t.split('\n').map((l) => l.replace(/[ \t]{2,}/g, ' ').trim()).filter(Boolean)
}

/** One run's result. steps: [{ name, ok, lines }]; findings: [{ rule, beat, level, at? }]; clips: [{ name, offset, start, duration }]; gate: 'pass' | 'fail' | null. */
export function runResult({ steps = [], findings = [], clips = [], gate = null, fps = 60, replays = [] }) {
  return { fps, steps, findings, clips, gate, replays }
}

/** How many other heavy jobs a run may start beside. */
export const MAX_OTHER_HEAVY = 1

/**
 * The refusal line for a run, or null. recording: OBS is recording; heavy: the processes heavyOutsiders found
 * ([{ pid, comm }]). Every eval run is guarded, light too: the timeline step can run ffmpeg. Two heavy jobs may run at
 * once, so one other is fine and a second refuses.
 */
export function heavyGuard({ recording = false, heavy = [] } = {}) {
  if (recording) return 'OBS is recording: a run reads the recordings and may encode. Stop the recording first.'
  if (heavy.length >= MAX_OTHER_HEAVY + 1) return `two heavy jobs are already running (${heavy.map((p) => `${p.comm.split('/').pop()} ${p.pid}`).join(', ')}): wait for one to end, two heavy jobs at a time.`
  return null
}

/**
 * The escape replays of a snapshot, from <snapshot>/replays.json: an array (or { replays: [...] }) of
 * { id, cutFile, beats: [n], expectRule, preview? } (preview: a render in the snapshot to check, for a replay with its own cut; a replay on the run's own cut uses the preview the run made). A missing or empty file means none. Anything else that is wrong is an error.
 */
export function readReplays(snapshotDir) {
  const file = join(snapshotDir, 'replays.json')
  if (!existsSync(file)) return []
  const text = readFileSync(file, 'utf8')
  if (!text.trim()) return []
  let json
  try { json = JSON.parse(text) } catch (e) { throw new Error(`replays.json is not valid JSON: ${e.message}`) }
  const list = Array.isArray(json) ? json : json?.replays ?? []
  const seen = new Set()
  for (const r of list) {
    if (seen.has(r?.id)) throw new Error(`replays.json: duplicate replay id "${r.id}"`)
    seen.add(r?.id)
    if (!/^[a-z0-9][a-z0-9-]*$/.test(r?.id ?? '') || typeof r.cutFile !== 'string' || !r.cutFile || !Array.isArray(r.beats) || !r.beats.length || !r.beats.every(Number.isInteger) || typeof r.expectRule !== 'string' || !r.expectRule || (r.preview !== undefined && (typeof r.preview !== 'string' || !r.preview))) {
      throw new Error(`replays.json: each replay needs id (lowercase, digits, dashes), cutFile, beats (whole numbers) and expectRule (preview is optional); bad entry: ${JSON.stringify(r)}`)
    }
  }
  return list
}

/** One replay's verdict from the QA report it produced ({ flags }, or null when there is none): its rule must fire on one of its beats. */
export function replayVerdict(replay, report) {
  const list = replay.beats.join(' or ')
  if (!report || !Array.isArray(report.flags)) return { id: replay.id, pass: false, why: `no QA report for the replay (${replay.expectRule} expected on beat ${list})` }
  const hit = report.flags.filter((f) => f.rule === replay.expectRule && replay.beats.includes(Number(f.beat)))
  if (!hit.length) return { id: replay.id, pass: false, why: `${replay.expectRule} did not fire on beat ${list}` }
  return { id: replay.id, pass: true, why: `${replay.expectRule} fired on beat ${[...new Set(hit.map((f) => f.beat))].join(', ')}` }
}

const keyOf = (f) => `${f.rule}|${f.beat ?? ''}`
const named = (f) => `${f.rule}${f.beat ? ` at beat "${f.beat}"` : ''}`
const sec = (n) => `${n.toFixed(3)} s`

function lineChanges(a, b) {
  const count = (arr) => arr.reduce((m, l) => m.set(l, (m.get(l) ?? 0) + 1), new Map())
  const left = count(b)
  const gone = []
  for (const l of a) {
    if (left.get(l) > 0) left.set(l, left.get(l) - 1)
    else gone.push(l)
  }
  const right = count(a)
  const added = []
  for (const l of b) {
    if (right.get(l) > 0) right.set(l, right.get(l) - 1)
    else added.push(l)
  }
  return { gone, added }
}

/** Every difference between the saved good run and this one, steps first (a step that stopped passing leads), then the gate, findings and clips. */
export function compareRuns(baseline, current) {
  const diffs = []
  const bSteps = new Map(baseline.steps.map((s) => [s.name, s]))
  const cSteps = new Map(current.steps.map((s) => [s.name, s]))
  for (const s of current.steps) {
    const b = bSteps.get(s.name)
    if (b?.ok && !s.ok) diffs.push({ kind: 'step', what: `${s.name} passed in the baseline and failed now` })
  }
  for (const s of current.steps) {
    const b = bSteps.get(s.name)
    if (!b) {
      diffs.push({ kind: 'step', what: `${s.name} is a new step (not in the baseline)` })
      continue
    }
    if (!b.ok && s.ok) diffs.push({ kind: 'step', what: `${s.name} failed in the baseline and passes now` })
    const { gone, added } = lineChanges(b.lines ?? [], s.lines ?? [])
    if (gone.length || added.length) {
      const shown = [...gone.slice(0, 3).map((l) => `- ${l}`), ...added.slice(0, 3).map((l) => `+ ${l}`)]
      const more = gone.length + added.length - shown.length
      diffs.push({ kind: 'step', what: `${s.name} output changed: ${shown.join(' / ')}${more > 0 ? ` (and ${more} more lines)` : ''}` })
    }
  }
  // a replay that passed in the saved good run and fails now; a new replay that fails is a difference too
  const bR = new Map((baseline.replays ?? []).map((r) => [r.id, r]))
  const cR = new Map((current.replays ?? []).map((r) => [r.id, r]))
  for (const r of current.replays ?? []) {
    const b = bR.get(r.id)
    const times = (r.at ?? []).join(', ')
    if (r.pass === false && b?.pass !== false) diffs.push({ kind: 'replay', what: `replay "${r.id}" ${b ? 'passed in the baseline and fails now' : 'fails (not in the baseline)'}: ${r.why}${times ? ` (beats at ${times})` : ''}`, ...(r.at?.length ? { at: r.at[0] } : {}) })
    else if (r.pass === null && b?.pass === true) diffs.push({ kind: 'replay', what: `replay "${r.id}" passed in the baseline and did not run now: ${r.why}`, ...(b.at?.length ? { at: b.at[0] } : {}) })
  }
  for (const [id, b] of bR) if (b.pass === true && !cR.has(id)) diffs.push({ kind: 'replay', what: `replay "${id}" passed in the baseline and is missing now`, ...(b.at?.length ? { at: b.at[0] } : {}) })
  for (const s of baseline.steps) if (!cSteps.has(s.name)) diffs.push({ kind: 'step', what: `${s.name} did not run (it did in the baseline)` })

  if ((baseline.gate ?? null) !== (current.gate ?? null)) diffs.push({ kind: 'gate', what: `the gate was ${baseline.gate ?? 'not run'} and is now ${current.gate ?? 'not run'}` })

  const bF = new Map(baseline.findings.map((f) => [keyOf(f), f]))
  const cF = new Map(current.findings.map((f) => [keyOf(f), f]))
  for (const [k, f] of cF) {
    const b = bF.get(k)
    if (!b) diffs.push({ kind: 'finding', what: `new ${f.level} finding: ${named(f)}`, ...(f.at ? { at: f.at } : {}) })
    else if (b.level !== f.level) diffs.push({ kind: 'finding', what: `${named(f)} went from ${b.level} to ${f.level}`, ...(f.at ? { at: f.at } : {}) })
  }
  for (const [k, f] of bF) if (!cF.has(k)) diffs.push({ kind: 'finding', what: `finding gone: ${named(f)} (${f.level})`, ...(f.at ? { at: f.at } : {}) })

  // clips by name and the order they repeat in; a difference is more than three quarters of a frame
  const fps = current.fps ?? baseline.fps ?? 60
  const tol = 0.75 / fps
  const keyed = (clips) => {
    const seen = new Map()
    return new Map(clips.map((c) => {
      const n = (seen.get(c.name) ?? 0) + 1
      seen.set(c.name, n)
      return [`${c.name}#${n}`, c]
    }))
  }
  const bC = keyed(baseline.clips)
  const cC = keyed(current.clips)
  for (const [k, c] of cC) {
    const b = bC.get(k)
    if (!b) {
      diffs.push({ kind: 'clip', what: `new clip "${c.name}"`, at: fmtTimeline(c.offset) })
      continue
    }
    const parts = []
    for (const f of ['offset', 'start', 'duration']) if (Math.abs(c[f] - b[f]) > tol) parts.push(`${f} ${sec(b[f])} -> ${sec(c[f])}`)
    if (parts.length) diffs.push({ kind: 'clip', what: `clip "${c.name}": ${parts.join(', ')}`, at: fmtTimeline(c.offset) })
  }
  for (const [k, b] of bC) if (!cC.has(k)) diffs.push({ kind: 'clip', what: `clip gone: "${b.name}"`, at: fmtTimeline(b.offset) })
  return diffs
}

export function formatDiff(diffs) {
  if (!diffs.length) return 'no difference from the baseline'
  return diffs.map((d) => `${d.at ? `${d.at}  ` : ''}[${d.kind}] ${d.what}`).join('\n')
}

/** Findings from `yt cut story --json` output: one per finding and beat, keyed by rule and beat label, at the beat's timeline time. */
export function storyFindings(json) {
  const out = []
  for (const f of json?.findings ?? []) {
    const beats = f.beats?.length ? f.beats : [null]
    for (const b of beats) out.push({ rule: f.rule, beat: b?.label || null, level: f.level, ...(b && Number.isFinite(b.start) ? { at: fmtTimeline(b.start) } : {}) })
  }
  return out
}

/** Findings from the QA report file (result.flags), one per flag, rule prefixed "qa:". The beat is named by its label. */
export function qaFindings(json) {
  return (json?.flags ?? []).map((f) => {
    const label = /beat \d+ "([^"]*)"/.exec(f.where ?? '')?.[1]
    return { rule: `qa:${f.rule}`, beat: label || (f.beat ? `beat ${f.beat}` : null), level: f.severity, ...(f.at ? { at: f.at } : {}) }
  })
}

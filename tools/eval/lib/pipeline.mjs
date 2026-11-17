// The golden run's pure parts: which steps run, how step output is cleaned of volatile text, the shape of a run's result,
// and the compare of two results. Times are timeline times (m:ss.s).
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
  const steps = allSteps.filter((s) => want.has(s.name))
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
export function runResult({ steps = [], findings = [], clips = [], gate = null, fps = 60 }) {
  return { fps, steps, findings, clips, gate }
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

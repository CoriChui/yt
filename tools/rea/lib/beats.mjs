// The reader's beats.json: the rules it must follow, and the story sheet made from it.
// The role set follows rea-video (Apache-2.0, github.com/JuneYaooo/rea-video, rea_video/narrative.py), trimmed to eight roles.
// No code is copied.
import { mmss, tileExists } from './sheets.mjs'

export const ROLES = ['hook', 'context', 'info', 'proof', 'turn', 'payoff', 'cta', 'mood']
const r1 = (n) => Math.round(n * 10) / 10

/**
 * Checks beats against the package. pkg: { duration, transcript: [{ at }], plan: sheetPlan, hints: [{ id }] }.
 * limits: { firstBeatBySec, overlapSec, endSlackSec }. Returns { errors: [string], warnings: [string] }.
 */
export function validateBeats(beats, pkg, { firstBeatBySec = 30, overlapSec = 1, endSlackSec = 0.5 } = {}) {
  const errors = []
  const warnings = []
  if (!Array.isArray(beats)) return { errors: ['beats.json must be an array of beats'], warnings }
  if (!beats.length) return { errors: ['beats.json has no beats'], warnings }
  const at = new Set(pkg.transcript.map((l) => r1(l.at)))
  let prev = null
  beats.forEach((b, i) => {
    const id = `beat ${i + 1}`
    if (!b || typeof b !== 'object') return errors.push(`${id}: not an object`)
    if (!ROLES.includes(b.role)) errors.push(`${id}: role "${b.role}" is not one of ${ROLES.join(', ')}`)
    const num = Number.isFinite(b.start) && Number.isFinite(b.end)
    if (!num) errors.push(`${id}: start and end must be numbers (seconds)`)
    else {
      if (!(b.start < b.end)) errors.push(`${id}: start ${b.start} is not before end ${b.end}`)
      if (b.start < 0 || b.end > pkg.duration + endSlackSec) errors.push(`${id}: ${b.start} to ${b.end} s is outside the video (0 to ${r1(pkg.duration)} s)`)
      if (prev) {
        if (b.start < prev.start) errors.push(`${id}: starts at ${b.start} s, before the beat above it (${prev.start} s); beats go in order`)
        else if (prev.end - b.start > overlapSec) errors.push(`${id}: overlaps the beat above it by ${r1(prev.end - b.start)} s (more than ${overlapSec} s)`)
      }
      prev = b
    }
    if (typeof b.what !== 'string' || !b.what.trim()) errors.push(`${id}: "what" is empty`)
    const ev = Array.isArray(b.evidence) ? b.evidence : []
    if (!ev.length) errors.push(`${id}: no evidence; a beat needs a transcript line (t:12.4), a sheet tile (s:01-07) or a hint (h:3)`)
    for (const ref of ev) {
      const s = String(ref)
      if (/^t:\d+(\.\d+)?$/.test(s)) {
        if (!at.has(r1(Number(s.slice(2))))) errors.push(`${id}: evidence ${s} does not exist in the package`)
      } else if (/^s:\d+-\d+$/.test(s)) {
        if (!tileExists(pkg.plan, s)) errors.push(`${id}: evidence ${s} does not exist in the package`)
      } else if (/^h:\d+$/.test(s)) {
        if (!pkg.hints.some((h) => h.id === Number(s.slice(2)))) errors.push(`${id}: evidence ${s} does not exist in the package`)
      } else errors.push(`${id}: evidence "${s}" is not t:<sec>, s:<sheet>-<tile> or h:<id>`)
    }
  })
  const first = beats.find((b) => b && Number.isFinite(b.start))
  if (first && first.start >= firstBeatBySec) errors.push(`the first beat starts at ${first.start} s; it must start before ${firstBeatBySec} s`)
  const last = [...beats].reverse().find((b) => b && Number.isFinite(b.end))
  if (last && pkg.duration - last.end > 30) warnings.push(`the last beat ends at ${mmss(last.end)}, ${Math.round(pkg.duration - last.end)} s before the end of the video`)
  if (!beats.some((b) => b?.role === 'hook')) warnings.push('no beat has the role hook')
  return { errors, warnings }
}

/** Share of runtime per role: [{ role, sec, share }] for the roles in use, biggest first. share is 0 to 1 of `duration`. */
export function roleShares(beats, duration) {
  const by = new Map()
  for (const b of beats) by.set(b.role, (by.get(b.role) ?? 0) + Math.max(0, b.end - b.start))
  return [...by].map(([role, sec]) => ({ role, sec: r1(sec), share: Math.round((sec / duration) * 1000) / 1000 })).sort((a, b) => b.sec - a.sec)
}

/** video/story.md: the beat sheet, the share of runtime per role, where the turns and payoffs fall. */
export function storyMd(beats, { name, duration }) {
  const pct = (sec) => `${Math.round((sec / duration) * 100)}%`
  const peaks = beats.filter((b) => b.role === 'turn' || b.role === 'payoff')
  const lines = [
    `# Story of ${name}`,
    '',
    `${beats.length} beats over ${mmss(duration)}. Written by the reader (beats.json), checked by yt rea check.`,
    '',
    '## Beat sheet',
    '',
    ...beats.map((b, i) => `${i + 1}. ${mmss(b.start)} to ${mmss(b.end)} (${r1(b.end - b.start)} s) ${b.role}: ${b.what.trim()}  [${b.evidence.join(' ')}]`),
    '',
    '## Share of runtime',
    '',
    ...roleShares(beats, duration).map((r) => `- ${r.role}: ${Math.round(r.share * 100)}% (${r.sec} s)`),
    '',
    '## Turns and payoffs',
    '',
    ...(peaks.length ? peaks.map((b) => `- ${b.role} at ${mmss(b.start)} (${pct(b.start)} in): ${b.what.trim()}`) : ['- none marked']),
    '',
  ]
  const gaps = peaks.map((b) => b.start)
  const marks = [0, ...gaps, duration]
  const widest = marks.slice(1).map((m, i) => ({ from: marks[i], to: m })).sort((a, b) => b.to - b.from - (a.to - a.from))[0]
  lines.push(`Longest stretch with no turn or payoff: ${mmss(widest.from)} to ${mmss(widest.to)} (${Math.round(widest.to - widest.from)} s).`, '')
  return lines.join('\n')
}

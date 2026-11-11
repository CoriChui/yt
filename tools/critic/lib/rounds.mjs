// Critic rounds: check one round against the schema and the cut, store it, compare it with the last one.
// Pure functions here; critic.mjs reads and writes the files. Nothing in this folder calls a model.
import { validate } from '../../core/lib/validate.mjs'

// The rubric's weights (skills/story-principles/rubric.md), total 100. A test keeps them equal to the table.
export const WEIGHTS = { hook: 12, artifact: 14, peaks: 14, presence: 12, explanations: 10, clarity: 10, voice: 8, honesty: 10, pacing: 6, packaging: 4 }

/** Sum of score x weight / 10, out of 100, one decimal. */
export function rubricTotal(dimensions) {
  const sum = Object.entries(WEIGHTS).reduce((t, [k, w]) => t + (dimensions[k] ?? 0) * w, 0)
  return Math.round(sum) / 10
}

/**
 * Problems with a round, as short lines. cutLabels: the labels of the cut's beats when there is a cut.
 * Unknown labels are problems; beats of the cut the round skipped are warnings.
 */
export function checkRound(round, { cutLabels = null, templateVersion = null } = {}) {
  const problems = validate('critic-round', round).map((m) => m.replace(/^critic-round\.json: /, ''))
  const warnings = []
  if (problems.length) return { problems, warnings }
  const seen = new Set()
  for (const b of round.beats) {
    if (seen.has(b.label)) problems.push(`beat label "${b.label}" is in the round twice; rounds are matched by label, so give each beat its own`)
    seen.add(b.label)
  }
  if (cutLabels) {
    for (const b of round.beats) if (!cutLabels.includes(b.label)) problems.push(`beat "${b.label}" is not in cut.json`)
    for (const l of round.leaves) if (!cutLabels.includes(l.beat)) problems.push(`leave point beat "${l.beat}" is not in cut.json`)
    const missing = cutLabels.filter((l) => !seen.has(l))
    if (missing.length) warnings.push(`no score for ${missing.map((l) => `"${l}"`).join(', ')}`)
  }
  if (templateVersion && round.template !== templateVersion) warnings.push(`round used template ${round.template}, the file is at ${templateVersion}`)
  return { problems, warnings }
}

/** The row that goes in the store. */
export function storedRound(round, { n, date, cut = null }) {
  return { round: n, date, cut, total: rubricTotal(round.dimensions), ...round }
}

/**
 * What changed from the previous round to this one. Beats match by label. A leave point matches by the beat
 * it is in: a new leave is a beat the viewer now leaves in that they did not before.
 */
export function compareRounds(prev, cur) {
  const before = new Map(prev.beats.map((b) => [b.label, b]))
  const after = new Map(cur.beats.map((b) => [b.label, b]))
  const up = []
  const down = []
  const same = []
  const added = []
  for (const b of cur.beats) {
    const p = before.get(b.label)
    if (!p) added.push(b)
    else if (b.score > p.score) up.push({ ...b, from: p.score })
    else if (b.score < p.score) down.push({ ...b, from: p.score })
    else same.push(b)
  }
  const removed = prev.beats.filter((b) => !after.has(b.label))
  const leaveBeats = (r) => new Set(r.leaves.map((l) => l.beat))
  const was = leaveBeats(prev)
  const now = leaveBeats(cur)
  const newLeaves = cur.leaves.filter((l) => !was.has(l.beat))
  const goneLeaves = prev.leaves.filter((l) => !now.has(l.beat))
  const dims = Object.keys(WEIGHTS).map((k) => ({ k, from: prev.dimensions[k], to: cur.dimensions[k] })).filter((d) => d.from !== d.to)
  return { from: prev.round, to: cur.round, totalFrom: prev.total, totalTo: cur.total, up, down, same, added, removed, newLeaves, goneLeaves, dims, cutChanged: prev.cut !== cur.cut }
}

const sign = (n) => (n > 0 ? `+${n}` : `${n}`)
const num = (n) => String(Math.round(n * 10) / 10)

export function formatComparison(c) {
  const out = [`round ${c.to} against round ${c.from}: total ${num(c.totalFrom)} to ${num(c.totalTo)} (${sign(Math.round((c.totalTo - c.totalFrom) * 10) / 10)})`]
  if (c.dims.length) out.push(`  dimensions: ${c.dims.map((d) => `${d.k} ${d.from} to ${d.to}`).join(', ')}`)
  const beat = (word, b) => `${word} ${b.time} beat ${b.n} "${b.label}": ${b.from} to ${b.score}. ${b.why}`
  for (const b of c.up) out.push(beat('up  ', b))
  for (const b of c.down) out.push(beat('down', b))
  if (c.same.length) out.push(`same ${c.same.map((b) => `"${b.label}" ${b.score}`).join(', ')}`)
  for (const b of c.added) out.push(`new beat ${b.time} "${b.label}": ${b.score}. ${b.why}`)
  for (const b of c.removed) out.push(`gone beat "${b.label}" (was ${b.score})`)
  for (const l of c.newLeaves) out.push(`new leave point ${l.time} in "${l.beat}": ${l.why}`)
  for (const l of c.goneLeaves) out.push(`leave point gone: "${l.beat}" (was ${l.time})`)
  if (!c.up.length && !c.down.length && !c.added.length && !c.removed.length && !c.newLeaves.length && !c.goneLeaves.length) out.push('no beat or leave point changed')
  if (!c.cutChanged) out.push('the cut is the same as in the last round, so a change here is the critic, not the edit')
  return out.join('\n')
}

/** The store is one JSON row per line. */
export function parseStore(text) {
  return text.split('\n').filter((l) => l.trim()).map((l, i) => {
    try { return JSON.parse(l) } catch { throw new Error(`rounds.jsonl line ${i + 1} is not JSON`) }
  })
}

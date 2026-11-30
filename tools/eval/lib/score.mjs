// Scoring for the agent-step eval set. No judge model: every kind is a plain check on the helper's output.
// An output that is missing or has the wrong shape scores no-output; nothing here throws.

import { isDeepStrictEqual } from 'node:util'

const norm = (s) => String(s ?? '').trim().toLowerCase()
const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o)

function scoreCritic(expect, out) {
  if (!isObj(out) || !Array.isArray(out.beats) || !Array.isArray(out.leaves ?? [])) return null
  const beats = out.beats.filter((b) => isObj(b) && typeof b.label === 'string' && Number.isFinite(b.score))
  if (!beats.length) return null
  const lowest = [...beats].sort((a, b) => a.score - b.score).slice(0, expect.within).map((b) => b.label)
  const leaves = new Set((out.leaves ?? []).filter(isObj).map((l) => l.beat))
  for (const label of expect.beats) {
    if (lowest.includes(label)) return { pass: true, why: `"${label}" is among the ${expect.within} lowest scores` }
    if (leaves.has(label)) return { pass: true, why: `"${label}" is named in leaves` }
  }
  return { pass: false, why: `none of ${expect.beats.map((l) => `"${l}"`).join(', ')} is among the ${expect.within} lowest scores or in leaves` }
}

// Seconds on the timeline: source seconds over the beat's speed, so a beat that is only sped up counts as shorter.
const length = (b) => {
  const speed = Number(b.speed) > 0 ? Number(b.speed) : 1
  if (Number.isFinite(Number(b.dur)) && b.dur !== '' && b.dur !== null) return Number(b.dur) / speed
  const [i, o] = [Number(b.in), Number(b.out)]
  return Number.isFinite(i) && Number.isFinite(o) ? (o - i) / speed : null
}
const sameBeat = (a, b) => isDeepStrictEqual(a, b)

function scoreEditor(expect, out, { before, checksOk }) {
  if (!isObj(out) || !Array.isArray(out.beats) || !isObj(before) || !Array.isArray(before.beats)) return null
  const after = new Map(out.beats.filter((b) => isObj(b)).map((b) => [b.label, b]))
  const idx = before.beats.findIndex((b) => b.label === expect.beat)
  if (idx < 0) return { pass: false, why: `beat "${expect.beat}" is not in the cut before` }
  const was = before.beats[idx]
  const now = after.get(expect.beat)
  let changed
  if (expect.change === 'removed') changed = !now
  else if (!now) changed = false
  else if (expect.change === 'shorter') { const [a, b] = [length(was), length(now)]; changed = a !== null && b !== null && b < a }
  else changed = ['src', 'in', 'out'].some((k) => was[k] !== now[k])
  if (!changed) return { pass: false, why: `beat "${expect.beat}" was not ${expect.change}` }
  for (let i = 0; i < before.beats.length; i++) {
    if (Math.abs(i - idx) <= expect.reach) continue
    const b = before.beats[i]
    const n = after.get(b.label)
    if (!n || !sameBeat(b, n)) return { pass: false, why: `beat "${b.label}" changed, ${Math.abs(i - idx)} away from "${expect.beat}" (reach ${expect.reach})` }
  }
  if (!checksOk) return { pass: false, why: `beat "${expect.beat}" was ${expect.change}, but the checks failed` }
  return { pass: true, why: `beat "${expect.beat}" was ${expect.change}` }
}

function problemsFor(text, lineProblems) {
  const list = Array.isArray(lineProblems) ? lineProblems : []
  return list.filter((p) => isObj(p) && norm(p.text) === norm(text)).map((p) => p.error ?? p.message ?? 'line problem')
}

function scoreRanked(expect, out, { lineProblems }, packaging) {
  if (!isObj(out) || !Array.isArray(out.ranked) || !out.ranked.length) return null
  const top = out.ranked.slice(0, expect.within).map((r) => String(r))
  if (!top.some((r) => norm(r) === norm(expect.pick))) return { pass: false, why: `"${expect.pick}" is not in the first ${expect.within}` }
  if (packaging) {
    for (const r of top) {
      const errs = problemsFor(r, lineProblems)
      if (errs.length) return { pass: false, why: `"${r}" is in the top ${expect.within} and fails the line check: ${errs.join('; ')}` }
    }
  }
  return { pass: true, why: `"${expect.pick}" is in the first ${expect.within}` }
}

/** outputs: one entry per helper output, null when it was missing or unparsable. A case passes when any output passes. */
export function scoreCase(kase, outputs, ctx = {}) {
  const c = { before: null, checksOk: false, lineProblems: [], ...ctx }
  const results = outputs.map((out, i) => {
    let r = null
    try {
      if (kase.kind === 'critic') r = scoreCritic(kase.expect, out)
      else if (kase.kind === 'editor') r = scoreEditor(kase.expect, out, c)
      else if (kase.kind === 'hook') r = scoreRanked(kase.expect, out, c, false)
      else if (kase.kind === 'packaging') r = scoreRanked(kase.expect, out, c, true)
    } catch { r = null }
    return { output: i + 1, ...(r ?? { pass: false, why: 'no-output' }) }
  })
  return { pass: results.some((r) => r.pass), results }
}

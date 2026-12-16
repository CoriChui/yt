// Marks on a designed shot: rings, brackets, tags, labels and pings that point at a thing on the footage.
// Default is no marks. A mark stays only where it is unclear what or whose a thing is, and it says so in its `why`
// (owner, 2026-12-15: "make corner frame highlights when you show units instead of round pulse across the video, round
// circles only for buildings"; C351 "keep a mark only where unclear what/whose"; 2026-12-14: "we have too much
// unnecessary labels, show only when it's not clear").
//
// A mark is an entry of props.marks (kind: ring | bracket | tag | label | ping) or of props.events (k: the same kinds).
// markProblems() warns on a mark with no `why` and on a ring on a unit. To drop the marks from a beat, `yt cut unmark`
// swaps it to the raw clip under the render.

export const MARK_KINDS = ['ring', 'bracket', 'tag', 'label', 'ping']

const isMark = (kind) => MARK_KINDS.includes(kind)
const kindOf = (m, key) => m?.[key]

/** Every mark in the props: [{ list, i, kind, mark }]. */
export function marksOf(props) {
  const out = []
  ;(Array.isArray(props?.marks) ? props.marks : []).forEach((m, i) => { if (m && isMark(kindOf(m, 'kind'))) out.push({ list: 'marks', i, kind: m.kind, mark: m }) })
  ;(Array.isArray(props?.events) ? props.events : []).forEach((m, i) => { if (m && isMark(kindOf(m, 'k'))) out.push({ list: 'events', i, kind: m.k, mark: m }) })
  return out
}

const moves = (rows) => {
  let m = 0
  for (const r of rows) if (Array.isArray(r) && r.length >= 3) m = Math.max(m, Math.hypot(r[1] - rows[0][1], r[2] - rows[0][2]))
  return m
}

/** A ring sits on a unit when the mark says so (on, meta.on or meta.unit) or its track moves more than 40 px. */
export function ringOnUnit(m) {
  if (m.kind !== 'ring') return false
  const mk = m.mark
  const on = mk.on ?? mk.meta?.on
  if (on === 'unit' || mk.meta?.unit === true || mk.unit === true) return true
  if (on === 'building' || mk.meta?.still === true) return false
  return Array.isArray(mk.track) && moves(mk.track) > 40
}

/** Sentences for the marks of one shot: [{ rule, evidence }]. Warnings only. */
export function markProblems(shot) {
  const props = shot?.props ?? {}
  const out = []
  for (const m of marksOf(props)) {
    const at = `${shot.name} ${m.list}[${m.i}] ${m.kind}`
    if (typeof m.mark.why !== 'string' || !m.mark.why.trim()) out.push({ rule: 'mark-without-why', evidence: `${at}: add a why (what is unclear without it), or take the mark out` })
    if (ringOnUnit(m)) out.push({ rule: 'ring-on-unit', evidence: `${at}: a ring on a unit. Units get corner brackets, rings are for buildings only` })
  }
  return out
}

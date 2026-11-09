// Guard 3: every owner-approved decision in the scratchpad's Decisions list maps to a
// beat (beat.decisions) or to an explicit cut (cut.cuts, with the reason it was cut).

/** The Decisions section of scratchpad.md: lines like "- D1 (2026-11-09 10:00): what was decided". */
export function decisionsFrom(text) {
  const out = []
  let inside = false
  for (const line of String(text ?? '').split('\n')) {
    if (/^##\s/.test(line)) { inside = /^##\s+Decisions\s*$/i.test(line); continue }
    if (!inside) continue
    const m = line.match(/^\s*-\s*(D\d+)\s*\(([^)]*)\):\s*(.+?)\s*$/)
    if (m) out.push({ id: m[1], at: m[2], text: m[3] })
  }
  return out
}

/** { uncovered: [decision], unknown: [{ id, beat }] } where beat is 1-based, or 0 for an explicit cut. */
export function coverage(decisions, cut) {
  const known = new Set(decisions.map(d => d.id))
  const named = new Set()
  const unknown = []
  ;(cut.beats ?? []).forEach((b, i) => {
    for (const id of b?.decisions ?? []) {
      named.add(id)
      if (!known.has(id)) unknown.push({ id, beat: i + 1 })
    }
  })
  for (const c of cut.cuts ?? []) {
    named.add(c.decision)
    if (!known.has(c.decision)) unknown.push({ id: c.decision, beat: 0 })
  }
  return { uncovered: decisions.filter(d => !named.has(d.id)), unknown }
}

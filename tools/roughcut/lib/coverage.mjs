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

/** List lines in the Decisions section that start like a decision (a D-number after the bullet) but that decisionsFrom does not read, so a decision is never dropped in silence: [{ line, text }], line 1-based. Other list lines there (a dated glitch note, say) are not decisions and are skipped. */
export function unreadDecisionLines(text) {
  const out = []
  let inside = false
  String(text ?? '').split('\n').forEach((line, i) => {
    if (/^##\s/.test(line)) { inside = /^##\s+Decisions\s*$/i.test(line); return }
    if (!inside || !/^\s*(?:[-*+]|\d+[.)])\s+[^\w\s]*D\d+\b/.test(line)) return
    if (!/^\s*-\s*(D\d+)\s*\(([^)]*)\):\s*(.+?)\s*$/.test(line)) out.push({ line: i + 1, text: line.trim() })
  })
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

// The approved voice list: the voice lines of a frozen base cut with every owner-approved change applied in
// order. The result is { beat label: line }. The QA rule voice-approved compares every beat's voice with it, so
// an approved line cannot silently revert and an unapproved line cannot slip in. Pure functions, no file access.
// The shapes of the changes are in schema/voice-changes.schema.json.

/** { label: line } from the voice of a base cut's beats. */
export function baseLines(beats) {
  const out = {}
  for (const b of beats ?? []) if (b?.voice && String(b.voice).trim()) out[b.label] = String(b.voice).trim()
  return out
}

/**
 * Applies the changes in order to the base lines. Throws on a change that matches nothing, a relabel of a label
 * with no line, or an add for a label that already has one. Returns { approved, applied }.
 */
export function applyChanges(base, changes) {
  const approved = { ...base }
  changes.forEach((c, i) => {
    const at = `change ${i + 1}`
    if (c.relabel) {
      if (!(c.relabel.from in approved)) throw new Error(`${at}: relabel: no approved line for "${c.relabel.from}"`)
      if (c.relabel.to in approved) throw new Error(`${at}: relabel: "${c.relabel.to}" already has a line`)
      approved[c.relabel.to] = approved[c.relabel.from]
      delete approved[c.relabel.from]
      return
    }
    if (c.add) {
      if (c.label in approved) throw new Error(`${at}: add: "${c.label}" already has a line`)
      approved[c.label] = c.to
      return
    }
    let n = 0
    for (const [label, v] of Object.entries(approved)) {
      if (c.label !== undefined && c.cut && label !== c.label) continue
      if (c.sub ? v.includes(c.from) : v === c.from) {
        if (c.cut) delete approved[label]
        else approved[label] = c.sub ? v.replace(c.from, c.to) : c.to
        n++
      }
    }
    if (!n) throw new Error(`${at}: matches no approved line: "${c.from.slice(0, 60)}"`)
  })
  return { approved, applied: changes.length }
}

/** Problems with the changes that the schema cannot say, as plain lines. */
export function changeProblems(changes) {
  const out = []
  changes.forEach((c, i) => {
    if (c.to !== undefined && c.from !== undefined && c.to === c.from && !c.cut) out.push(`change ${i + 1}: "from" and "to" are the same`)
  })
  return out
}

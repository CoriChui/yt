// Guard 3: every owner-approved decision in the scratchpad's Decisions list maps to a
// beat (beat.decisions) or to an explicit cut (cut.cuts, with the reason it was cut).
// The Changes list may name the capture card of each request (- C4 (2026-11-25, R3): ...); a card id there must be
// a real card, so the link from the request to its before and after never breaks in silence.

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

/**
 * The Changes section of scratchpad.md: lines like "- C4 (2026-11-25): what was asked, small" or, with the capture
 * card of the request, "- C4 (2026-11-25, R3): ...". Returns [{ id, at, cards: ['R3'], text, line }], line 1-based.
 */
export function changesFrom(text) {
  const out = []
  let inside = false
  String(text ?? '').split('\n').forEach((line, i) => {
    if (/^##\s/.test(line)) { inside = /^##\s+Changes\s*$/i.test(line); return }
    if (!inside) return
    const m = line.match(/^\s*-\s*(C\d+)\s*\(([^)]*)\):\s*(.+?)\s*$/)
    if (!m) return
    const parts = m[2].split(',').map(p => p.trim()).filter(Boolean)
    const cards = parts.filter(p => /^R\d+$/.test(p))
    out.push({ id: m[1], at: parts.filter(p => !/^R\d+$/.test(p)).join(', '), cards, text: m[3], line: i + 1 })
  })
  return out
}

/** Changes rows that name a card id that is not one of the capture cards: [{ id, card, line }]. Rows with no card id are fine. */
export function unknownChangeCards(changes, cardIds) {
  const known = new Set(cardIds)
  return changes.flatMap(c => c.cards.filter(r => !known.has(r)).map(card => ({ id: c.id, card, line: c.line })))
}

// words too common in decisions to point at a beat
const COMMON = new Set(['about', 'after', 'again', 'also', 'and', 'back', 'beat', 'beats', 'before', 'cut', 'each', 'every', 'from', 'goes', 'have', 'here', 'into', 'just', 'keep', 'kept', 'line', 'lines', 'more', 'next', 'once', 'only', 'over', 'owner', 'same', 'scene', 'scenes', 'shot', 'shots', 'some', 'than', 'that', 'the', 'their', 'them', 'then', 'there', 'they', 'this', 'what', 'when', 'where', 'with', 'your', 'yes', 'none', 'stays', 'made', 'make', 'new'])
const SHOT = /\b[a-z]{1,4}\d+(?:-\d+)?[a-z]?\b/g
const words = (s) => {
  const t = String(s ?? '').toLowerCase()
  const ids = t.match(SHOT) ?? []
  const plain = t.replace(SHOT, ' ').split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !COMMON.has(w))
  return new Set([...ids, ...plain])
}

/**
 * Where a decision that maps to no beat likely belongs, from the words of its text: { scenes: [{ scene, first, last, hits }],
 * beats: [{ n, label, hits }] } (1-based beats, hits the shared words), best first, at most `max` of each. A scene counts
 * by the words of its name and its id ("S04"), a beat by the words of its label found in 3 labels at most (a shot id "S04-02", a rare framing). Words
 * found in more than half the scenes say nothing and are dropped. It only suggests; nothing is edited.
 */
export function suggestBeats(decision, beats, { max = 3 } = {}) {
  const list = Array.isArray(beats) ? beats : []
  const said = words(decision?.text)
  const scenes = []
  list.forEach((b, i) => {
    const name = String(b?.scene ?? '')
    const last = scenes.at(-1)
    if (last && last.scene === name) last.last = i + 1
    else scenes.push({ scene: name, first: i + 1, last: i + 1 })
  })
  const sceneWords = scenes.map((s) => words(s.scene))
  const spread = (w) => sceneWords.filter((x) => x.has(w)).length
  const rare = (w) => spread(w) <= Math.max(1, Math.floor(scenes.length / 2))
  const sceneHits = scenes
    .map((s, k) => ({ ...s, hits: [...sceneWords[k]].filter((w) => said.has(w) && rare(w)) }))
    .filter((s) => s.scene && s.hits.length)
    .sort((a, b) => b.hits.length - a.hits.length || a.first - b.first)
  const labelCount = new Map()
  for (const b of list) for (const w of words(b?.label)) labelCount.set(w, (labelCount.get(w) ?? 0) + 1)
  const beatHits = list
    .map((b, i) => ({ n: i + 1, label: b?.label ?? '', hits: [...words(b?.label)].filter((w) => said.has(w) && labelCount.get(w) <= 3) }))
    .filter((b) => b.hits.length)
    .sort((a, b) => b.hits.length - a.hits.length || a.n - b.n)
  return { scenes: sceneHits.slice(0, max), beats: beatHits.slice(0, max) }
}

/** The suggestion as words for the coverage message, or '' when nothing in the text points anywhere. */
export function suggestionText(s) {
  const parts = [
    ...s.scenes.map((x) => `scene "${x.scene}" (beats ${x.first}${x.last > x.first ? ` to ${x.last}` : ''}; ${x.hits.join(', ')})`),
    ...s.beats.map((x) => `beat ${x.n} "${x.label}" (${x.hits.join(', ')})`),
  ]
  return parts.length ? `; by its words it may belong to ${parts.join(' or ')}` : ''
}

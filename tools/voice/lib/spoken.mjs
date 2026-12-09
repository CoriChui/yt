// The spoken-rate check (docs/how-to/draft-the-voice.md, "The spoken pass"): the small words a person says in talk, counted per
// 1,000 words over the draft's lines in order and held to the style's own rates (its lexicon.json, measured by yt voice measure).
// Written lines read stiff when they have too few of them, and a rewrite that adds them overdoes it, so a script counts and caps
// them; the writer does not judge its own rate. um and uh are never scripted: the creators cut most of them in the edit.
import { saidIn } from './draft.mjs'
import { tokens } from './measure.mjs'

/** The lexicon groups that are spoken markers. person, tense, connectors and progress are how a story is told, not how it is said. */
export const SPOKEN_GROUPS = ['softeners', 'talk', 'pointing']
export const DEFAULTS = { low: 0.5, high: 1.5, single: 2, minWords: 100 }
const FILLER = /\b(?:um+|uh+|uhm|erm)\b/i
const round1 = (x) => Math.round(x * 10) / 10

/** The first filler a line has ("um", "uh"), or null. */
export const fillerIn = (text) => String(text ?? '').match(FILLER)?.[0].toLowerCase() ?? null

/**
 * What a style's spoken check holds a draft to: { groups: { name: { rate, markers: { marker: per 1,000 } } }, low, high, single, minWords }.
 * lexicon: a style's lexicon.json. spoken: the style's `spoken` block (groups, low, high, single, minWords), all optional.
 * null when the lexicon has none of the groups: no check.
 */
export function spokenTargets(lexicon, spoken = {}) {
  const names = spoken?.groups ?? SPOKEN_GROUPS
  const groups = {}
  for (const g of names) {
    const markers = lexicon?.markers?.[g]
    if (!markers || !Object.keys(markers).length) continue
    groups[g] = { rate: round1(Object.values(markers).reduce((a, b) => a + b, 0)), markers }
  }
  if (!Object.keys(groups).length) return null
  return { groups, low: spoken?.low ?? DEFAULTS.low, high: spoken?.high ?? DEFAULTS.high, single: spoken?.single ?? DEFAULTS.single, minWords: spoken?.minWords ?? DEFAULTS.minWords }
}

/**
 * The lines the check reads, in cut order: [{ label, beat, version, text, own }]. The line the owner picked, as edited, else the
 * version the writer suggests, else the first. own: the owner's words (an edited pick, or a version that is their draft with its
 * grammar fixed), which the spoken pass never touches. A beat with no version is silent and left out.
 */
export function trackLines(draft, beats) {
  const at = new Map(beats.map((b) => [b.label, b.beat]))
  const out = []
  for (const d of draft.beats) {
    if (!d.versions.length || !at.has(d.label)) continue
    const picked = d.picked === undefined ? null : d.versions.find((v) => v.id === d.picked)
    const v = picked ?? d.versions.find((x) => x.id === d.suggest) ?? d.versions[0]
    const text = d.picked === undefined ? v.text : saidIn(d) ?? v.text
    out.push({ label: d.label, beat: at.get(d.label), version: d.picked ?? v.id, text, own: d.picked !== undefined && (d.edited !== undefined || v?.bank === 'owner') })
  }
  return out.sort((a, b) => a.beat - b.beat)
}

const countPhrase = (ws, phrase) => {
  const p = phrase.split(' ')
  let n = 0
  for (let i = 0; i + p.length <= ws.length; i++) if (p.every((w, k) => ws[i + k] === w)) n++
  return n
}
const sentencesOf = (text) => String(text).split(/[.!?…]+|\n/).map((s) => s.trim()).filter(Boolean)

/** The spoken markers a piece of text has: [{ group, marker, n }], only those found. */
function marksIn(text, targets) {
  const ws = tokens(text)
  const out = []
  for (const [group, g] of Object.entries(targets.groups)) for (const marker of Object.keys(g.markers)) {
    const n = countPhrase(ws, marker)
    if (n) out.push({ group, marker, n })
  }
  return out
}

/** Over the lines joined in order: { words, markers: { group: { marker: n } }, groups: { group: n }, perLine: [{ line, marks, crowded }] }. */
export function spokenCount(lines, targets) {
  const markers = Object.fromEntries(Object.entries(targets.groups).map(([g, v]) => [g, Object.fromEntries(Object.keys(v.markers).map((m) => [m, 0]))]))
  const perLine = lines.map((line) => {
    const marks = marksIn(line.text, targets)
    for (const m of marks) markers[m.group][m.marker] += m.n
    const crowded = sentencesOf(line.text).map((s) => marksIn(s, targets)).filter((ms) => ms.reduce((a, m) => a + m.n, 0) >= 2)
    return { line, marks, crowded }
  })
  const groups = Object.fromEntries(Object.entries(markers).map(([g, m]) => [g, Object.values(m).reduce((a, b) => a + b, 0)]))
  return { words: tokens(lines.map((l) => l.text).join(' ')).length, markers, groups, perLine }
}

/** What the field's rate comes to over this many words. */
const expected = (rate, words) => (rate * words) / 1000
const fx = (x) => x.toFixed(1)

/** Lint warnings: [{ id, beat, version, detail }]. spoken-low, spoken-high, spoken-marker over the whole track; spoken-crowded per line. */
export function spokenFindings(lines, targets) {
  const c = spokenCount(lines, targets)
  const out = []
  for (const p of c.perLine) {
    if (p.line.own) continue
    for (const ms of p.crowded) out.push({ id: 'spoken-crowded', beat: p.line.label, version: p.line.version, detail: `${ms.map((m) => `"${m.marker}"`).join(', ')} in one sentence; one spoken marker a sentence at most` })
  }
  if (c.words < targets.minWords) return out
  for (const [g, v] of Object.entries(targets.groups)) {
    const want = expected(v.rate, c.words)
    const n = c.groups[g]
    const field = `${n} against about ${fx(want)} for these ${c.words} words (the style's rate is ${v.rate} per 1,000)`
    if (n < targets.low * want && want - n >= 1) out.push({ id: 'spoken-low', beat: null, version: null, detail: `${g}: ${field}; add some where a person would say it` })
    else if (n > targets.high * want && n - want >= 1) out.push({ id: 'spoken-high', beat: null, version: null, detail: `${g}: ${field}; cut some` })
    for (const [m, rate] of Object.entries(v.markers)) {
      const k = c.markers[g][m]
      const w = expected(rate, c.words)
      if (k > targets.single * w && k - w >= 2) out.push({ id: 'spoken-marker', beat: null, version: null, detail: `"${m}" ${k} times against about ${fx(w)} (the style's ${rate} per 1,000); cut some` })
    }
  }
  return out
}

/** The plain report of `yt voice spoken`: the target counts for this draft's length, the counts now, the beats with none. */
export function spokenReport(lines, targets, { style }) {
  const c = spokenCount(lines, targets)
  const out = [`spoken markers, ${style}: ${c.words} words in ${lines.length} line${lines.length === 1 ? '' : 's'}, targets are the style's rate per 1,000 words over this length`]
  if (c.words < targets.minWords) out.push(`too short to hold to a rate (under ${targets.minWords} words): the one-sentence rule still applies`)
  const num = (x) => fx(x).padStart(5)
  for (const [g, v] of Object.entries(targets.groups)) {
    out.push('', `${g}: target ${fx(expected(v.rate, c.words))}, now ${c.groups[g]} (rate ${v.rate} per 1,000)`)
    for (const [m, rate] of Object.entries(v.markers)) out.push(`  ${m.padEnd(14)} target ${num(expected(rate, c.words))}   now ${c.markers[g][m]}`)
  }
  const bare = c.perLine.filter((p) => !p.line.own && !p.marks.length).map((p) => p.line.label)
  const crowded = c.perLine.filter((p) => !p.line.own && p.crowded.length).map((p) => p.line.label)
  const own = lines.filter((l) => l.own).map((l) => l.label)
  out.push('', `no marker: ${bare.join(', ') || 'none'}`)
  if (crowded.length) out.push(`two markers in one sentence: ${crowded.join(', ')}`)
  if (own.length) out.push(`owner's own lines left alone: ${own.join(', ')}`)
  return out.join('\n')
}

// The owner's picks in voice-draft.json, as plain data: what the pick page shows per beat, and one answer put into a draft.
import { ownWords } from './sheet.mjs'

/** What goes in `words` when the owner picked on the page and typed nothing. It is not a quote. */
export const PICKED_ON_PAGE = '(picked on the page)'

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** What the page shows, in the order of the cut. beats: sheetBeats. found: lintDraft. A drafted beat the cut lost comes last. */
export function pickView(draft, beats, found = []) {
  const drafted = new Map(draft.beats.map((d) => [d.label, d]))
  const tile = (d, b) => ({
    label: d.label, n: b?.beat ?? null, start: b?.start ?? null, sec: b?.sec ?? null, maxWords: b?.maxWords ?? null,
    note: b?.note ?? '', now: b?.voice ?? '', gone: !b, silent: d.versions.length === 0,
    facts: (b?.facts ?? []).map((f) => ({ id: f.id, text: f.text, owner: ownWords(f) })),
    versions: d.versions.map((v) => ({ id: v.id, text: v.text, facts: v.facts, warnings: found.filter((w) => w.beat === d.label && w.version === v.id).map((w) => `${w.id}: ${w.detail}`) })),
    picked: d.picked ?? null, edited: d.edited ?? null, words: d.words && d.words !== PICKED_ON_PAGE ? d.words : '',
  })
  const seen = new Set(beats.map((b) => b.label))
  return [
    ...beats.filter((b) => drafted.has(b.label)).map((b) => tile(drafted.get(b.label), b)),
    ...draft.beats.filter((d) => !seen.has(d.label)).map((d) => tile(d, null)),
  ]
}

/**
 * A copy of the draft with one answer in it. pick: { label, picked, seen, line, words }. picked null takes the answer back.
 * seen is the version's text as the page showed it: a draft the writer changed since is refused. line is the owner's line
 * (the version's own text means no edit). Throws one line for an answer that can't be written.
 */
export function withPick(draft, pick) {
  const out = structuredClone(draft)
  const d = out.beats.find((b) => b.label === pick?.label)
  if (!d) throw new Error(`no beat "${pick?.label}" in the draft; reload the page`)
  if (pick.picked === null) {
    delete d.picked
    delete d.edited
    delete d.words
    return out
  }
  const v = d.versions.find((x) => x.id === pick.picked)
  if (!v || v.text !== pick.seen) throw new Error('the draft changed since this page was loaded; reload it')
  const line = clean(pick.line ?? v.text)
  if (!line) throw new Error('the line is empty; pick a version or write one')
  if (/\[[^\]]+\]/.test(line)) throw new Error('the line still has an open [...]; fill it in first')
  d.picked = v.id
  d.words = clean(pick.words) || PICKED_ON_PAGE
  if (line === clean(v.text)) delete d.edited
  else d.edited = line
  return out
}

/** How many beats have an answer: { picked, silent, open }. */
export function pickCount(draft) {
  const silent = draft.beats.filter((b) => !b.versions.length).length
  const picked = draft.beats.filter((b) => b.picked !== undefined).length
  return { picked, silent, open: draft.beats.length - silent - picked }
}

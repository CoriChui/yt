// The owner's picks in voice-draft.json, as plain data: what the pick page shows per beat, and one answer put into a draft.
import { scriptedIn } from '../../core/lib/speech.mjs'
import { NOW, lineWarnings } from './draft.mjs'
import { ownWords } from './sheet.mjs'

/** What goes in `words` when the owner picked on the page and typed nothing. It is not a quote. */
export const PICKED_ON_PAGE = '(picked on the page)'

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** What the page shows, in the order of the cut. beats: sheetBeats. found: lintDraft. A drafted beat the cut lost comes last. */
export function pickView(draft, beats, found = [], { speech, terms } = {}) {
  const drafted = new Map(draft.beats.map((d) => [d.label, d]))
  const tile = (d, b) => ({
    label: d.label, n: b?.beat ?? null, start: b?.start ?? null, sec: b?.sec ?? null, maxWords: b?.maxWords ?? null,
    note: b?.note ?? '', now: b?.voice ?? '', gone: !b, silent: d.versions.length === 0,
    facts: (b?.facts ?? []).map((f) => ({ id: f.id, text: f.text, owner: ownWords(f) })),
    nowMarks: scriptedIn(b?.voice, speech), nowWarnings: b?.voice ? lineWarnings(b.voice, { speech, terms, picture: b.picture }).map((w) => `${w.id}: ${w.detail}`) : [],
    suggest: d.suggest ?? null, none: d.none ?? null,
    versions: d.versions.map((v) => ({ id: v.id, text: v.text, note: v.note ?? '', marks: scriptedIn(v.text, speech), facts: v.facts, warnings: found.filter((w) => w.beat === d.label && w.version === v.id).map((w) => `${w.id}: ${w.detail}`) })),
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
 * (the version's own text means no edit). picked "now" keeps the cut's line, whose full text goes in `edited`. { label, none:
 * true, comment, exact } takes no version. beats: the cut's beats (sheetBeats). Throws one line for an answer that can't be written.
 */
export function withPick(draft, pick, beats = []) {
  const out = structuredClone(draft)
  const d = out.beats.find((b) => b.label === pick?.label)
  if (!d) throw new Error(`no beat "${pick?.label}" in the draft; reload the page`)
  if (pick.picked === null || pick.none === true) {
    for (const k of ['picked', 'edited', 'words', 'none']) delete d[k]
    if (pick.none === true) d.none = { comment: clean(pick.comment), exact: pick.exact === true }
    return out
  }
  const cut = pick.picked === NOW ? beats.find((b) => b.label === pick.label)?.voice : null
  const text = pick.picked === NOW ? clean(cut) || undefined : d.versions.find((x) => x.id === pick.picked)?.text
  if (text === undefined || clean(text) !== clean(pick.seen)) throw new Error('the draft changed since this page was loaded; reload it')
  const line = clean(pick.line ?? text)
  if (!line) throw new Error('the line is empty; pick a version or write one')
  if (/\[[^\]]+\]/.test(line)) throw new Error('the line still has an open [...]; fill it in first')
  // an owner's draft kept as it is stays on the beat, so lint knows why it has one version
  if (d.none && !d.none.answered) delete d.none
  d.picked = pick.picked
  d.words = clean(pick.words) || PICKED_ON_PAGE
  if (pick.picked !== NOW && line === clean(text)) delete d.edited
  else d.edited = line
  return out
}

/** How many beats have an answer: { picked, silent, open, none } (none: no version taken, the writer's turn). */
export function pickCount(draft) {
  const silent = draft.beats.filter((b) => !b.versions.length).length
  const picked = draft.beats.filter((b) => b.picked !== undefined).length
  const none = draft.beats.filter((b) => b.versions.length && b.picked === undefined && b.none && !b.none.answered).length
  return { picked, silent, open: draft.beats.length - silent - picked - none, none }
}

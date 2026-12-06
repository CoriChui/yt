// A pass over the whole script (voice-pass.json, schema/voice-pass.schema.json), as plain data: what the page shows, one answer
// put in, a word swapped everywhere, and the answered lines written into the draft and the cut. A pass only proposes.
import { NOW, lineWarnings, saidIn } from './draft.mjs'

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
/** What goes in `words` when the owner answered on the page and typed nothing. It is not a quote. */
export const ANSWERED_ON_PAGE = '(answered on the page)'

/** Problems the schema can't see, as plain lines. lines: talkLines. */
export function passProblems(pass, lines) {
  const now = new Map(lines.map((l) => [l.label, l.text]))
  const seen = new Set()
  return pass.lines.flatMap((l) => {
    const out = []
    if (seen.has(l.label)) out.push(`"${l.label}" is in the pass twice`)
    seen.add(l.label)
    if (!now.has(l.label)) out.push(`"${l.label}" has no line`)
    else if (clean(l.from) !== now.get(l.label)) out.push(`"${l.label}" changed since the pass was written: it is now "${now.get(l.label)}"`)
    if (clean(l.from) === clean(l.to)) out.push(`"${l.label}": from and to are the same`)
    return out
  })
}

/** What the page shows: the pass's lines in the order of the talk, the owner's own words last. */
export function passView(pass, lines, beats, { speech, terms } = {}) {
  const at = new Map(lines.map((l, i) => [l.label, i]))
  const beat = new Map(beats.map((b) => [b.label, b]))
  return pass.lines
    .map((l) => ({ ...l, own: lines[at.get(l.label)]?.own ?? false, start: lines[at.get(l.label)]?.start ?? null, i: at.get(l.label) ?? Infinity,
      warnings: lineWarnings(l.to, { speech, terms, picture: beat.get(l.label)?.picture }).map((w) => `${w.id}: ${w.detail}`),
      words: l.words && l.words !== ANSWERED_ON_PAGE ? l.words : '' }))
    .sort((a, b) => a.own - b.own || a.i - b.i)
}

/** A copy of the pass with one answer in it: { label, answer: new | keep | null, seen, line, words }. Throws one line when it can't be. */
export function withAnswer(pass, a) {
  const out = structuredClone(pass)
  const l = out.lines.find((x) => x.label === a?.label)
  if (!l || clean(a.seen) !== clean(l.to)) throw new Error('the pass changed since this page was loaded; reload it')
  for (const k of ['answer', 'line', 'words']) delete l[k]
  if (a.answer === null) return out
  if (!['new', 'keep'].includes(a.answer)) throw new Error('answer new or keep')
  l.answer = a.answer
  l.words = clean(a.words) || ANSWERED_ON_PAGE
  const line = clean(a.line ?? l.to)
  if (a.answer === 'new' && !line) throw new Error('the line is empty')
  if (a.answer === 'new' && line !== clean(l.to)) l.line = line
  return out
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `from` swapped for `to` in a text, whole words only; a capital at the start stays a capital. */
export function swapIn(text, from, to) {
  return String(text).replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(from)}(?![\\p{L}\\p{N}])`, 'giu'), (m) => (/^\p{Lu}/u.test(m) ? to[0].toUpperCase() + to.slice(1) : to))
}

/** The pass that swaps a word or a phrase over every line. */
export function swapPass(lines, from, to) {
  const changed = lines.map((l) => ({ label: l.label, from: l.text, to: swapIn(l.text, from, to), why: `"${from}" is "${to}"` })).filter((l) => l.from !== l.to)
  return { version: 1, kind: 'swap', swap: { from, to }, lines: changed }
}

/**
 * The answered lines put in. draft: voice-draft.json or null. raw: the cut. Returns copies { draft, raw } with
 * done: [{ label, from, to, words, where }] and skipped: [{ label, why }]. The cut's line changes only when it is still the
 * line the pass was made from; a swap also goes into the draft's versions, so the pick page says the new word too.
 */
export function applyPass({ pass, draft, raw }) {
  const d = draft && structuredClone(draft)
  const cut = structuredClone(raw)
  const done = []
  const skipped = []
  const put = (l) => {
    const to = clean(l.line ?? l.to)
    const where = []
    const x = d?.beats.find((b) => b.label === l.label)
    const said = x && saidIn(x)
    if (said !== undefined && clean(said) !== clean(l.from)) return skipped.push({ label: l.label, why: 'the picked line changed since the pass' })
    if (said !== undefined) {
      const v = x.versions.find((y) => y.id === x.picked)
      if (x.picked !== NOW && v && clean(v.text) === to) delete x.edited
      else x.edited = to
      where.push('the draft')
    }
    const b = cut.beats.find((y) => y.label === l.label)
    if (b && clean(b.voice) === clean(l.from)) {
      b.voice = to
      where.push('the cut')
    }
    if (!where.length) return skipped.push({ label: l.label, why: 'no pick, and the cut says something else' })
    done.push({ label: l.label, from: clean(l.from), to, words: l.words, where })
  }
  for (const l of pass.lines) if (l.answer === 'new') put(l)
  if (pass.kind === 'swap' && pass.swap && done.length && d) for (const b of d.beats) {
    const kept = pass.lines.some((l) => l.label === b.label && l.answer !== 'new')
    if (kept) continue
    for (const v of b.versions) v.text = swapIn(v.text, pass.swap.from, pass.swap.to)
    if (b.edited !== undefined && b.versions.find((v) => v.id === b.picked)?.text === b.edited) delete b.edited
  }
  return { draft: d, raw: cut, done, skipped }
}

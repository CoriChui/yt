// The owner's picks in voice-draft.json, as plain data: what the pick page shows per beat, and one answer put into a draft.
import { scriptedIn } from '../../core/lib/speech.mjs'
import { NOW, coveredBy, draftSilent, lineWarnings, nightSaidIn, saidIn } from './draft.mjs'
import { ownWords } from './sheet.mjs'
import { offStyle, ownerBeat } from './provenance.mjs'

/** What goes in `words` when the owner picked on the page and typed nothing. It is not a quote. */
export const PICKED_ON_PAGE = '(picked on the page)'

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** "covers 3 beats: a, b, c" for a live line over several beats, or '' for any other. */
export const spanSentence = (span) => (span?.length > 1 ? `covers ${span.length} beats: ${span.join(', ')}` : '')

/** { offStyle: why } for a version not in the video's style, else nothing. */
const offStyleOf = (d, v, rule) => {
  const why = rule && !ownerBeat(d) ? offStyle(v, rule) : null
  return why ? { offStyle: why } : {}
}

/** What the page shows, in the order of the cut. beats: sheetBeats. found: lintDraft. A drafted beat the cut lost comes last. */
/** rule: styleRuleOf; a version not in it carries offStyle, the reason (the owner's own words never do). */
export function pickView(draft, beats, found = [], { speech, terms, rule = null } = {}) {
  const drafted = new Map(draft.beats.map((d) => [d.label, d]))
  const covered = coveredBy(draft)
  const offered = new Map(draft.beats.flatMap((d) => d.versions.flatMap((v) => (v.span ?? []).slice(1).map((l) => [l, d.label]))))
  const quiet = draftSilent(draft)
  const tile = (d, b) => ({
    label: d.label, n: b?.beat ?? null, start: b?.start ?? null, sec: b?.sec ?? null, maxWords: b?.maxWords ?? null,
    note: b?.note ?? '', now: b?.voice ?? '', gone: !b, silent: d.versions.length === 0, coveredBy: covered.get(d.label) ?? null, offeredBy: offered.get(d.label) ?? null,
    silentBy: b?.silent ?? (quiet.has(d.label) ? 'the draft' : null),
    facts: (b?.facts ?? []).map((f) => ({ id: f.id, text: f.text, owner: ownWords(f) })),
    nowMarks: scriptedIn(b?.voice, speech), nowWarnings: b?.voice ? lineWarnings(b.voice, { speech, terms, picture: b.picture }).map((w) => `${w.id}: ${w.detail}`) : [],
    suggest: d.suggest ?? null, none: d.none ?? null,
    versions: d.versions.map((v) => ({ id: v.id, text: v.text, note: v.note ?? '', span: v.span?.length > 1 ? v.span : null, covers: spanSentence(v.span), marks: scriptedIn(v.text, speech), facts: v.facts, warnings: found.filter((w) => w.beat === d.label && w.version === v.id).map((w) => `${w.id}: ${w.detail}`), ...offStyleOf(d, v, rule) })),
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
  // any answer of the owner's ends the night pick on the beat
  delete d.night
  if (pick.picked === null || pick.none === true) {
    for (const k of ['picked', 'edited', 'words', 'none']) delete d[k]
    if (pick.none === true) d.none = { comment: clean(pick.comment), exact: pick.exact === true }
    return out
  }
  // a live line over several beats takes its beats' place: they stay silent, so none of them may have a pick of its own, and none may lie under another line
  const chosen = d.versions.find((x) => x.id === pick.picked)
  for (const l of chosen?.span?.slice(1) ?? []) {
    const o = out.beats.find((b) => b.label === l)
    if (o?.picked !== undefined) throw new Error(`"${l}" has a pick of its own, and this line covers it: take that pick back first`)
  }
  const under = coveredBy(draft).get(pick.label)
  if (under && pick.picked !== null) throw new Error(`"${pick.label}" is covered by the picked line on "${under}": take that pick back first`)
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

/** How many beats have an answer: { picked, silent, open, none, night } (none: no version taken, the writer's turn; night: open beats an overnight build took a line for). */
export function pickCount(draft) {
  const silent = draft.beats.filter((b) => !b.versions.length).length
  const picked = draft.beats.filter((b) => b.picked !== undefined).length
  const none = draft.beats.filter((b) => b.versions.length && b.picked === undefined && b.none && !b.none.answered).length
  const night = draft.beats.filter((b) => b.versions.length && b.picked === undefined && b.night).length
  return { picked, silent, open: draft.beats.length - silent - picked - none, none, night }
}

/**
 * A copy of the draft with an overnight build's pick on one beat (owner, 2026-12-13: "make overnight include voice music and
 * sound, I want the completed ready to publish video"). pick: { label, picked, words, night, score?, at }. It never touches a
 * beat the owner answered (a pick, or their own line), a beat silent on purpose, or a beat another picked line runs over.
 * beats: the cut's beats (sheetBeats). Throws one line for a pick that can't be written.
 */
export function withNightPick(draft, pick, beats = []) {
  const out = structuredClone(draft)
  const d = out.beats.find((b) => b.label === pick?.label)
  if (!d) throw new Error(`no beat "${pick?.label}" in the draft`)
  if (d.picked !== undefined) throw new Error(`"${d.label}" has the owner's pick; a night pick never replaces it`)
  if (d.none?.exact === true) throw new Error(`"${d.label}" has the owner's own line to keep; a night pick never replaces it`)
  const own = beats.find((b) => b.label === d.label)
  if (own?.silent) throw new Error(`"${d.label}" is silent on purpose (${own.silent})`)
  const v = d.versions.find((x) => x.id === pick.picked)
  if (!v) throw new Error(`"${d.label}" has no version "${pick.picked}"`)
  if (/\[[^\]]+\]/.test(v.text)) throw new Error(`"${d.label}" version "${v.id}" still has an open [...] only the owner can fill`)
  const words = clean(pick.words)
  if (!words) throw new Error('a night pick needs the owner\'s standing words (--words)')
  const under = coveredBy(draft).get(d.label)
  if (under) throw new Error(`"${d.label}" is covered by the picked line on "${under}"`)
  for (const l of v.span?.slice(1) ?? []) {
    const o = out.beats.find((b) => b.label === l)
    if (o?.picked !== undefined || o?.night) throw new Error(`"${l}" has a pick of its own, and this line covers it`)
  }
  const auto = pick.source === 'auto'
  if (!auto && !pick.night) throw new Error('a night pick needs the night folder')
  d.night = {
    picked: v.id, words, ...(auto ? { source: 'auto' } : { night: String(pick.night) }),
    ...(Number.isFinite(pick.score) ? { score: pick.score } : {}),
    ...(auto ? { ...(pick.panel ? { panel: pick.panel } : {}), ...(pick.writer ? { writer: pick.writer } : {}), ...(pick.judge ? { judge: pick.judge } : {}), ...(pick.judgeFile ? { judgeFile: pick.judgeFile } : {}), ...(pick.hash ? { hash: pick.hash } : {}) } : {}),
    at: pick.at,
  }
  return out
}

/**
 * The picked lines as the cut needs them: { lines: [{ label, voice, voiceSpan? }], problems }. A picked live line over several
 * beats is a voiceSpan over the beats after its own (the editor puts both in the cut): they must follow each other in the cut, at most
 * 8 of them, and none may have a voice line, its own sound or be silent on purpose. A beat silent on purpose needs no pick, and a pick
 * on one is a problem. beats: sheetBeats (their silent comes from voice-facts.json). night: an overnight build's night picks count
 * on beats the owner has not picked, each line marked night: true.
 */
export function pickedCutLines(draft, beats, { night = false } = {}) {
  const at = new Map(beats.map((b, i) => [b.label, i]))
  const lines = []
  const problems = []
  for (const d of draft.beats) {
    const fromNight = night && d.picked === undefined && nightSaidIn(d) !== undefined
    const text = fromNight ? nightSaidIn(d) : saidIn(d)
    if (text === undefined) continue
    const v = d.versions.find((x) => x.id === (fromNight ? d.night.picked : d.picked))
    const line = { label: d.label, voice: clean(text), ...(fromNight ? { night: true } : {}) }
    const own = beats[at.get(d.label)]
    if (own?.silent) problems.push(`"${d.label}" is silent on purpose (${own.silent}), and it has a picked line`)
    if (v?.span?.length > 1) {
      const n = v.span.length - 1
      const i = at.get(d.label)
      const run = v.span.map((l, k) => at.get(l) === i + k)
      if (i === undefined || run.includes(false)) problems.push(`"${d.label}": its span ${v.span.join(', ')} is not the beats that follow it in the cut`)
      else if (n > 8) problems.push(`"${d.label}": a span of ${n} beats after the first is more than a voiceSpan can run over (8)`)
      else {
        for (const l of v.span.slice(1)) {
          const o = beats[at.get(l)]
          if (o.ownSound) problems.push(`"${d.label}": its span runs over "${l}", which plays its own sound`)
          if (o.silent) problems.push(`"${d.label}": its span runs over "${l}", which is silent on purpose (${o.silent})`)
        }
        line.voiceSpan = n
      }
    }
    lines.push(line)
  }
  return { lines, problems }
}

/**
 * An auto pick that replaces the owner's pick (owner, 2026-12-15: "whatever fits better proved by subagents"). The owner's pick
 * moves to the beat's history, with the panel scores, so --undo-auto can put it back. Never on the owner's own words
 * (an edited line, or their exact words), never on a beat with no pick. pick: as withNightPick, plus why.
 */
export function withAutoSwap(draft, pick, beats = []) {
  const d0 = draft.beats.find((b) => b.label === pick?.label)
  if (!d0) throw new Error(`no beat "${pick?.label}" in the draft`)
  if (d0.picked === undefined) throw new Error(`"${d0.label}" has no owner pick to replace`)
  if (ownerBeat(d0)) throw new Error(`"${d0.label}" holds the owner's own words; auto never replaces them`)
  const text = d0.versions.find((v) => v.id === d0.picked)?.text
  const stepped = structuredClone(draft)
  const d = stepped.beats.find((b) => b.label === d0.label)
  d.history = [...(d.history ?? []), { picked: d.picked, ...(d.edited !== undefined ? { edited: d.edited } : {}), words: d.words, ...(text ? { text } : {}), at: pick.at, ...(pick.why ? { why: pick.why } : {}), ...(pick.panel ? { panel: pick.panel } : {}) }]
  delete d.picked
  delete d.edited
  delete d.words
  return withNightPick(stepped, pick, beats)
}

/** Puts back the owner pick the newest swap took off a beat, and drops the auto pick that replaced it. */
export function withUndoAuto(draft, label) {
  const out = structuredClone(draft)
  const d = out.beats.find((b) => b.label === label)
  if (!d) throw new Error(`no beat "${label}" in the draft`)
  const h = d.history?.at(-1)
  if (!h) throw new Error(`"${label}" has no auto swap to undo`)
  if (d.picked !== undefined) throw new Error(`"${label}" has an owner pick again; nothing to undo`)
  d.picked = h.picked
  if (h.edited !== undefined) d.edited = h.edited
  d.words = h.words
  d.history = d.history.slice(0, -1)
  if (!d.history.length) delete d.history
  delete d.night
  return out
}

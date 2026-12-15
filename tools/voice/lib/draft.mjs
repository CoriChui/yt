// The voice draft (voice-draft.json, schema/voice-draft.schema.json): what a script can check about it. Every finding is a
// warning; the owner picks the lines. The risks it looks for are the ones the writer test showed: a whole sentence lifted from
// the phrase bank, a line no fact backs, too many words for the beat, and the same opener again and again. The by-ear
// checks (core/lib/by-ear.mjs) look for a line a listener can't follow: verbless pieces, a gapped clause, three gags in one
// sentence, a possessive for a thing not named yet.
import { earProblems, isFragment, isInterjection, trackSentences } from '../../core/lib/by-ear.mjs'
import { isFree } from '../../core/lib/free-voice.mjs'
import { countWords } from '../../core/lib/reading.mjs'
import { bannedIn, notShown, repeatedOpeners, scriptedIn, termDetail, termsIn } from '../../core/lib/speech.mjs'
import { findEmDashes } from '../../core/lib/text-rules.mjs'
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs'
import { bankParts } from './bank.mjs'
import { numberFindings } from './numberlint.mjs'
import { silentOf } from './sheet.mjs'
import { talkShape } from './talk-shape.mjs'
import { codeContext, wordFindings } from './wordlint.mjs'
import { fillerIn, spokenFindings, trackLines } from './spoken.mjs'
import { unintroducedDetail, unintroducedNames } from './clarity.mjs'
import { pictureFindings } from './picture.mjs'
import { withoutRecordQuotes } from './quotes.mjs'

/** `picked` when the owner kept the line the cut has; the line itself is in `edited`, so the pick never means an older wording. */
export const NOW = 'now'
/** `bank` on a version that is the owner's own draft with its grammar fixed: there is no bank line behind it. */
export const OWN = 'owner'
/** `bank` on a version written from a monologue: no phrase-bank key behind it, the wording came from the passages and the bank together. */
export const MONO = 'monologue'
/** `bank` and `template` on a version written live (yt voice live): no phrase-bank entry behind it, and it may cover several beats (`span`). */
export const LIVE = 'live'

const RUN = 8 // words in a row that count as copied
const OPENERS = new Set(['look', 'okay', 'well'])
const LEAD_INS = new Set(['and', 'so', 'but'])
const WINDOW = 10 // beats
const OPENER_MAX = 2
const TIME = /\b(?:days?|weeks?|months?|hours?|minutes?|evenings?|mornings?|nights?|yesterday|tomorrow)\b|\bo['’]clock\b|\b\d{1,2}:\d{2}\b|\b\d{1,2}\s?[ap]m\b/i
const PLACEHOLDER = /\[[^\]]+\]/
const QUOTED_SPEECH = /["“][^"“”\r\n]+["”]|(?<![\p{L}\p{N}])['‘](?=\S)[^\r\n]+?['’](?![\p{L}\p{N}])/u
const SPEECH_COLON = /\b(?:says?|said|reads?|writes?|wrote|repl(?:y|ies|ied)|responds?|responded|tells?|told|prints?|printed|announces?|announced|states?|stated)(?:\s+(?:me|us|this|that|the following|these words))*\s*:\s*\S/i

// Apostrophes inside words are not quote marks. A colon needs a reporting verb and words after it.
// An exact quote of a sentence mined from the models' own replies (yt voice quotes, quotes.json) is allowed (owner, 2026-12-15, C367).
function directSpeech(text, allowed = null) {
  const t = withoutRecordQuotes(text, allowed)
  if (!QUOTED_SPEECH.test(t) && !SPEECH_COLON.test(t)) return null
  return { id: 'direct-speech', detail: 'report what was said in your own words; cards on screen keep the real words' }
}

const words = (t) => String(t ?? '').toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) ?? []
const split = (t, at) => String(t ?? '').split(at).map((s) => words(s)).filter((w) => w.length)
const sentences = (t) => split(t, /[.!?…]+|\n/)
// the pieces a lifted sentence can hide in: whole sentences, and the parts of a run-on between commas
const pieces = (t) => new Set([...sentences(t), ...split(t, /[.!?…,;:]+|\n/)].filter((w) => w.length >= 2).map((w) => w.join(' ')))

/** Problems the schema can't see: a pick that is not a version, a label used twice, a version id used twice on one beat. */
export function draftProblems(draft) {
  const out = []
  const labels = new Set()
  for (const b of draft.beats) {
    const ids = new Set() // per beat: a beat put in before a picked one shifts the numbers, and the pick keeps its id
    if (labels.has(b.label)) out.push(`two beats are labelled "${b.label}"`)
    labels.add(b.label)
    for (const v of b.versions) {
      if (ids.has(v.id)) out.push(`beat "${b.label}": version id "${v.id}" is used twice`)
      ids.add(v.id)
    }
    for (const v of b.versions) {
      if (v.span && v.span[0] !== b.label) out.push(`beat "${b.label}": version "${v.id}" has a span that does not start with its own beat`)
      if (v.span && new Set(v.span).size !== v.span.length) out.push(`beat "${b.label}": version "${v.id}" names a beat twice in its span`)
    }
    for (const v of b.versions) if (v.bank === OWN && !b.none?.comment) out.push(`beat "${b.label}": version "${v.id}" says it is the owner's own draft, and the beat has no comment from the owner`)
    if (b.suggest !== undefined && !b.versions.some((v) => v.id === b.suggest)) out.push(`beat "${b.label}": suggest "${b.suggest}" is not one of its versions`)
    if (b.picked === NOW ? b.edited === undefined : b.picked !== undefined && !b.versions.some((v) => v.id === b.picked)) out.push(`beat "${b.label}": picked "${b.picked}" is not one of its versions`)
    if (b.night && !b.versions.some((v) => v.id === b.night.picked)) out.push(`beat "${b.label}": the night pick "${b.night.picked}" is not one of its versions`)
  }
  return out
}

/**
 * The by-ear warnings on one line: [{ id, detail }]. ear: config story.thresholds. gapped-clause, gag-list and
 * bare-possessive as in yt cut story. Verbless sentences are not checked here: one line never fails on a fragment
 * (owner, 2026-12-15, C375); fragmentFindings checks them across a stretch.
 */
export function earLine(text, ear = {}) {
  const sentences = trackSentences([{ text, at: 0 }])
  return earProblems(sentences, { ...ear, fragmentPctMax: undefined }).problems.map((p) => ({ id: p.id, detail: p.detail }))
}

/**
 * Verbless sentences across stretches of the script: lines in beat order, in groups of `window` beats (or by the beat's
 * own part when the cut names one), the owner's own lines left out. A stretch warns when more than ear.fragmentPctMax
 * (default 25) percent of its sentences have no verb, once it has ear.fragmentMinSentences (default 10). Returns
 * [{ id: 'fragments', beat, version, detail }], on the first line of the stretch.
 */
export function fragmentFindings(lines, ear = {}, window = WINDOW) {
  const max = ear.fragmentPctMax ?? 25
  const min = ear.fragmentMinSentences ?? 10
  const groups = new Map()
  for (const l of lines) {
    if (l.own) continue
    const key = l.part ?? Math.floor(l.beat / window)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(l)
  }
  const out = []
  for (const g of groups.values()) {
    const counted = trackSentences(g.map((l) => ({ text: l.text, at: l }))).filter((s) => !isInterjection(s.text))
    const frags = counted.filter((s) => isFragment(s.text))
    const pct = counted.length ? (frags.length / counted.length) * 100 : 0
    if (counted.length >= min && pct > max) out.push({ id: 'fragments', beat: g[0].label, version: g[0].version, detail: `${Math.round(pct * 10) / 10}% of ${counted.length} sentences here have no verb (${frags.length}), wanted ${max}% or fewer: ${frags.slice(0, 6).map((f) => `"${f.text}"`).join(', ')}; give some a subject and a verb, or join them to the sentence they belong to` })
  }
  return out
}

/**
 * A guide lines file (voice/lines.json, the guide voice's input: { lines: [{ n, slug, text, slotStart, slotEnd }] }) held
 * to the by-ear checks as one track, and each line's pace over its slot against maxWpm (audio.maxWpm, as yt audio script).
 * Returns [{ id, n, slug, detail }].
 */
export function lintLines(lines, { ear = {}, maxWpm = 180, picture = null, quotes = null } = {}) {
  const out = []
  const sorted = [...lines].sort((a, b) => a.n - b.n)
  const { problems } = earProblems(trackSentences(sorted.map((l) => ({ text: l.text, at: l }))), ear)
  for (const p of problems) {
    if (p.id === 'fragments') out.push({ id: 'fragments', n: null, slug: null, detail: `${p.detail}: ${p.frags.slice(0, 8).map((f) => `"${f.text}" (${f.at.slug ?? f.at.n})`).join(', ')}${p.frags.length > 8 ? ', ...' : ''}` })
    else out.push({ id: p.id, n: p.at.n, slug: p.at.slug, detail: `"${p.text}": ${p.detail}` })
  }
  for (const l of sorted) {
    const speech = directSpeech(l.text, quotes)
    if (speech) out.push({ ...speech, n: l.n, slug: l.slug })
    const sec = l.slotEnd - l.slotStart
    const n = countWords(l.text)
    const wpm = sec > 0 ? Math.round((n * 60) / sec) : null
    if (wpm !== null && wpm > maxWpm) out.push({ id: 'squeeze', n: l.n, slug: l.slug, detail: `${n} words in ${sec.toFixed(1)} s is ${wpm} words a minute, over ${maxWpm}; give the line a longer slot or cut words` })
  }
  for (const w of pictureFindings(sorted, picture)) out.push({ id: w.id, n: null, slug: null, detail: w.detail })
  return out
}

/** For the copy check: every run of RUN words and every whole sentence of two words or more, each with its entry's key. */
function copyIndex(bank) {
  const runs = new Map()
  const whole = new Map()
  for (const e of bank) {
    const w = words(e.quote)
    for (let i = 0; i + RUN <= w.length; i++) runs.set(w.slice(i, i + RUN).join(' '), e.key)
    for (const s of sentences(e.quote)) if (s.length >= 2) whole.set(s.join(' '), e.key)
  }
  return { runs, whole }
}

/** For the copy check against the passages: every run of RUN words, with its passage's id. */
function passageRuns(passages) {
  const runs = new Map()
  for (const p of passages) {
    const w = words(p.text)
    for (let i = 0; i + RUN <= w.length; i++) runs.set(w.slice(i, i + RUN).join(' '), p.id)
  }
  return runs
}

/** The line the owner picked for a drafted beat, as edited, or undefined. */
export const saidIn = (d) => (d.picked === undefined ? undefined : d.edited ?? d.versions.find((v) => v.id === d.picked)?.text)

/** The line an overnight build took for a beat the owner had not picked (its night pick), or undefined. The owner's pick wins. */
export const nightSaidIn = (d) => (d.picked === undefined && d.night ? d.versions.find((v) => v.id === d.night.picked)?.text : undefined)

/**
 * The beats a picked live line covers beyond its own: Map of label -> the label of the beat that holds the picked line. Those
 * beats stay silent: the line runs on over them (a voiceSpan in the cut).
 */
export function coveredBy(draft) {
  const out = new Map()
  for (const d of draft.beats) {
    const v = d.picked === undefined ? null : d.versions.find((x) => x.id === d.picked)
    for (const l of v?.span?.slice(1) ?? []) out.set(l, d.label)
  }
  return out
}

/**
 * The beats the draft leaves silent on purpose: a beat with no version, no pick and no owner's comment, that no version's span
 * runs over (the beats under a live line's span get an empty entry too, and those are not silent on purpose).
 */
export function draftSilent(draft) {
  const beats = Array.isArray(draft?.beats) ? draft.beats.filter((d) => d && typeof d === 'object') : []
  const offered = new Set(beats.flatMap((d) => (Array.isArray(d.versions) ? d.versions : []).flatMap((v) => (Array.isArray(v?.span) ? v.span : []).slice(1))))
  return new Set(beats.filter((d) => Array.isArray(d.versions) && !d.versions.length && d.picked === undefined && d.edited === undefined && !d.none && !offered.has(d.label)).map((d) => d.label))
}

/** Every beat left silent on purpose: Map of label -> where it was decided (the facts' source, or "the draft"). facts: voice-facts.json. */
export function silentLabels({ draft = null, facts = null } = {}) {
  const out = new Map(silentOf(facts).map((x) => [x.beat, x.source]))
  for (const l of draft ? draftSilent(draft) : []) if (!out.has(l)) out.set(l, 'the draft')
  return out
}

/**
 * The room a version has: the beat itself, or for a live line over several beats the total of their lengths, the words that
 * fit in it, what is on screen in all of them and the facts of all of them. byLabel: Map of label -> sheetBeats entry.
 * Returns { beat, missing: [labels the cut doesn't have] }.
 */
export function roomFor(b, v, byLabel) {
  if (!v?.span || v.span.length < 2) return { beat: b, missing: [] }
  const list = v.span.map((l) => byLabel.get(l))
  const missing = v.span.filter((l, i) => !list[i])
  const have = list.filter(Boolean)
  const sec = have.reduce((a, x) => a + (x.len ?? x.sec), 0)
  const rate = b.wps ?? (b.sec > 0 ? b.maxWords / b.sec : 0)
  return { beat: { ...b, sec, maxWords: Math.floor(sec * rate + 1e-6), picture: have.map((x) => x.picture).join(' '), facts: have.flatMap((x) => x.facts) }, missing }
}

/** What any one line is checked for, wherever it comes from: how it sounds, the video's names, the things the shot lacks. */
export function lineWarnings(text, { speech, terms, picture = '' } = {}) {
  const s = scriptedIn(text, speech)
  return [
    ...(s.length ? [{ id: 'scripted', detail: s.map((x) => `"${x}"`).join(', ') }] : []),
    ...termsIn(text, terms).map((x) => ({ id: x.project ? 'project-word' : 'term', detail: termDetail(x) })),
    ...notShown(text, picture, terms).map((x) => ({ id: 'not-shown', detail: `names "${x}", which the beat's label, scene, note and shown text don't` })),
  ]
}

const openers = (text) => sentences(text).map((s) => (LEAD_INS.has(s[0]) ? s[1] : s[0])).filter((w) => OPENERS.has(w)).length

/** [{ id, beat, version, detail }]. bank null skips the bank checks and says so once. beats: sheetBeats. */
export function lintDraft({ draft, beats, bank, opening, ear = {}, speech, terms, spoken = null, passages = null, picture = null, quotes = null }) {
  const out = []
  const add = (id, beat, version, detail) => out.push({ id, beat, version, detail })
  const byLabel = new Map(beats.map((b) => [b.label, b]))
  const index = bank ? copyIndex(bank) : null
  const keys = new Set((bank ?? []).map((e) => e.key))
  const lifted = passages ? passageRuns(passages) : null
  const codes = codeContext(beats.flatMap((b) => (b.facts ?? []).map((f) => f.text)), terms)
  if (!bank) add('bank-missing', null, null, 'no phrase bank here: the copy, key and full-read checks were skipped')
  else {
    const missing = bankParts(bank).filter((p) => !draft.bankRead.includes(p.code)).map((p) => p.n)
    // a draft of live lines only never read the bank
    const liveOnly = draft.beats.some((d) => d.versions.length) && draft.beats.every((d) => d.versions.every((v) => v.bank === LIVE))
    if (missing.length && !liveOnly) add('bank-not-read', null, null, `the draft has no code for part${missing.length > 1 ? 's' : ''} ${missing.join(', ')} of the bank, so it was not read whole, or the bank changed since`)
  }

  // what any line is checked for, the writer's or the owner's edit
  const text = (b, id, t) => {
    const n = countWords(t)
    if (n > b.maxWords) add('too-fast', b.label, id, `${n} words in ${b.sec.toFixed(1)} s, room for ${b.maxWords}`)
    const time = t.match(TIME)
    if (time) add('time-word', b.label, id, `"${time[0]}"`)
    for (const s of bannedIn(t, opening)) add('stock', b.label, id, `"${s}"`)
    if (findEmDashes(t).length) add('em-dash', b.label, id, 'has an em-dash')
    const um = fillerIn(t)
    if (um) add('filler', b.label, id, `"${um}" is never scripted; the creators cut most of them, so say it without`)
    const quoted = directSpeech(t, quotes)
    if (quoted) add(quoted.id, b.label, id, quoted.detail)
    for (const n of numberFindings(t)) add(n.id, b.label, id, n.detail)
    for (const w of wordFindings(t, { codes })) add(w.id, b.label, id, w.detail)
    for (const p of earLine(t, ear)) add(p.id, b.label, id, p.detail)
    for (const w of lineWarnings(t, { speech, terms, picture: b.picture })) add(w.id, b.label, id, w.detail)
  }

  for (const d of draft.beats) {
    const b = byLabel.get(d.label)
    if (!b) {
      add('beat-gone', d.label, null, 'the cut has no beat with this label')
      continue
    }
    for (const v of d.versions) {
      const { beat: room, missing } = roomFor(b, v, byLabel)
      for (const l of missing) add('beat-gone', b.label, v.id, `its span has "${l}", which the cut doesn't have`)
      if (b.silent) add('silent-line', b.label, v.id, `the beat is silent on purpose (${b.silent}), and this version gives it words`)
      for (const l of (v.span ?? []).slice(1)) if (byLabel.get(l)?.silent) add('span-silent', b.label, v.id, `its span runs over "${l}", which is silent on purpose (${byLabel.get(l).silent})`)
      const known = new Set(room.facts.map((f) => f.id))
      text(room, v.id, v.text)
      if (v.bank === OWN) continue
      if (!v.facts.length) add('no-fact', b.label, v.id, 'no fact is listed')
      for (const f of v.facts) if (!known.has(f)) add('unknown-fact', b.label, v.id, `"${f}" is not a fact of this beat`)
      if (lifted) {
        const w = words(v.text)
        for (let i = 0; i + RUN <= w.length; i++) {
          const run = w.slice(i, i + RUN).join(' ')
          if (!lifted.has(run)) continue
          add('copied-passage', b.label, v.id, `"${run}" is in passage ${lifted.get(run)}`)
          break
        }
      }
      if (!index) continue
      if (v.bank !== MONO && v.bank !== LIVE && !keys.has(v.bank)) add('unknown-bank', b.label, v.id, `"${v.bank}" is not in the bank`)
      const w = words(v.text)
      for (let i = 0; i + RUN <= w.length; i++) {
        const run = w.slice(i, i + RUN).join(' ')
        if (!index.runs.has(run)) continue
        add('copied-words', b.label, v.id, `"${run}" is in ${index.runs.get(run)}`)
        break
      }
      for (const s of pieces(v.text)) if (index.whole.has(s)) add('copied-sentence', b.label, v.id, `"${s}" is a whole sentence of ${index.whole.get(s)}`)
    }
    if (d.picked === undefined) continue
    if (d.edited !== undefined) text(roomFor(b, d.versions.find((v) => v.id === d.picked), byLabel).beat, d.picked, d.edited)
    const said = saidIn(d) ?? ''
    const hole = said.match(PLACEHOLDER)
    if (hole) add('placeholder', b.label, d.picked, `${hole[0]} still needs the owner's answer`)
  }

  // an id names one line in the owner's records, so a new version never takes the id of a line they picked elsewhere
  const pickedAt = new Map(draft.beats.filter((d) => d.picked !== undefined).map((d) => [d.picked, d.label]))
  for (const d of draft.beats) {
    for (const v of d.versions) {
      const at = pickedAt.get(v.id)
      if (at !== undefined && at !== d.label && v.id !== d.picked) add('old-pick-id', d.label, v.id, `"${v.id}" is the id of the line picked for "${at}"`)
    }
  }

  const drafted = new Set([...draft.beats.map((d) => d.label), ...draft.beats.flatMap((d) => d.versions.flatMap((v) => v.span ?? []))])
  for (const b of beats) if (!b.ownSound && !b.covered && !b.silent && !drafted.has(b.label)) add('beat-missing', b.label, null, 'the draft has nothing for this beat')

  // openers: over any ten beats in a row of the cut, in the lines the owner picked (as edited) and in each version letter
  const picked = (d) => {
    const text = saidIn(d)
    return text === undefined ? undefined : { id: d.picked, text }
  }
  const warned = new Set()
  for (const line of [picked, ...[...'abcdefghijklmnopqrstuvwxyz'].map((l) => (d) => d.versions.find((x) => x.id.endsWith(l)))]) {
    const at = []
    const inOrder = draft.beats.map((d) => ({ b: byLabel.get(d.label), v: line(d) })).filter((x) => x.b && x.v).sort((x, y) => x.b.beat - y.b.beat)
    for (const { i, word } of repeatedOpeners(inOrder.map((x) => x.v.text))) {
      const { b, v } = inOrder[i]
      if (warned.has(`repeat ${b.label} ${v.id}`)) continue
      warned.add(`repeat ${b.label} ${v.id}`)
      add('repeat-opener', b.label, v.id, `opens on "${word}", and so does the line before`)
    }
    for (const d of draft.beats) {
      const b = byLabel.get(d.label)
      const v = b && line(d)
      for (let i = v ? openers(v.text) : 0; i > 0; i--) at.push({ n: b.beat, label: b.label, id: v.id })
    }
    at.sort((x, y) => x.n - y.n)
    at.forEach((x, i) => {
      if (i < OPENER_MAX || x.n - at[i - OPENER_MAX].n >= WINDOW || warned.has(`${x.label} ${x.id}`)) return
      warned.add(`${x.label} ${x.id}`)
      add('opener', x.label, x.id, `"look", "okay" or "well" opens more than ${OPENER_MAX} sentences in ten beats`)
    })
  }
  if (spoken) for (const w of spokenFindings(trackLines(draft, beats), spoken)) add(w.id, w.beat, w.version, w.detail)
  const ctxOf = (label) => { const b = byLabel.get(label); return `${b?.label ?? ''} ${b?.picture ?? ''} ${(b?.facts ?? []).map((f) => f.text).join(' ')}` }
  const knownNames = (terms ?? []).flatMap((t) => [t.say, ...(t.not ?? [])]).filter(Boolean)
  for (const w of unintroducedNames(trackLines(draft, beats).map((l) => ({ label: l.label, id: l.version, text: l.text, context: ctxOf(l.label) })), { known: knownNames })) add('unintroduced-name', w.label, w.id, unintroducedDetail(w.name))
  for (const w of pictureFindings(trackLines(draft, beats), picture)) add(w.id, w.beat, w.version, w.detail)
  for (const w of fragmentFindings(trackLines(draft, beats).map((l) => ({ ...l, part: byLabel.get(l.label)?.part })), ear)) add(w.id, w.beat, w.version, w.detail)
  for (const w of talkShape({ draft, beats }, ear)) add(w.id, w.beat, w.version, w.detail)
  return out
}

/** The line yt storyboard prints when a lines-mode cut has no voice draft yet, or null. */
export function draftGap(raw, config, draft, hasBank) {
  if (isFree(config) || !hasBank) return null
  const beats = raw?.beats ?? []
  const voiced = (b) => String(b?.voice ?? '').trim() !== ''
  if (beats.slice(1).some(voiced)) return null
  const drafted = new Set(Array.isArray(draft?.beats) ? draft.beats.map((d) => d?.label) : [])
  const { owner } = voiceRuns(beats)
  const n = beats.filter((b, i) => owner[i] < 0 && b?.ownSound !== true && !drafted.has(b?.label)).length
  if (!n) return null
  return `${n} beat${n === 1 ? ' has' : 's have'} no voice draft: run /yt:script`
}

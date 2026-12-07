// The voice draft (voice-draft.json, schema/voice-draft.schema.json): what a script can check about it. Every finding is a
// warning; the owner picks the lines. The risks it looks for are the ones the writer test showed: a whole sentence lifted from
// the phrase bank, a line no fact backs, too many words for the beat, and the same opener again and again. The by-ear
// checks (core/lib/by-ear.mjs) look for a line a listener can't follow: verbless pieces, a gapped clause, three gags in one
// sentence, a possessive for a thing not named yet.
import { earProblems, isFragment, isInterjection, trackSentences } from '../../core/lib/by-ear.mjs'
import { isFree } from '../../core/lib/free-voice.mjs'
import { countWords } from '../../core/lib/reading.mjs'
import { bannedIn, notShown, repeatedOpeners, scriptedIn, termsIn } from '../../core/lib/speech.mjs'
import { findEmDashes } from '../../core/lib/text-rules.mjs'
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs'
import { bankParts } from './bank.mjs'

/** `picked` when the owner kept the line the cut has; the line itself is in `edited`, so the pick never means an older wording. */
export const NOW = 'now'
/** `bank` on a version that is the owner's own draft with its grammar fixed: there is no bank line behind it. */
export const OWN = 'owner'

const RUN = 8 // words in a row that count as copied
const OPENERS = new Set(['look', 'okay', 'well'])
const LEAD_INS = new Set(['and', 'so', 'but'])
const WINDOW = 10 // beats
const OPENER_MAX = 2
const TIME = /\b(?:days?|weeks?|months?|hours?|minutes?|evenings?|mornings?|nights?|yesterday|tomorrow)\b|\bo['’]clock\b|\b\d{1,2}:\d{2}\b|\b\d{1,2}\s?[ap]m\b/i
const PLACEHOLDER = /\[[^\]]+\]/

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
    for (const v of b.versions) if (v.bank === OWN && !b.none?.comment) out.push(`beat "${b.label}": version "${v.id}" says it is the owner's own draft, and the beat has no comment from the owner`)
    if (b.suggest !== undefined && !b.versions.some((v) => v.id === b.suggest)) out.push(`beat "${b.label}": suggest "${b.suggest}" is not one of its versions`)
    if (b.picked === NOW ? b.edited === undefined : b.picked !== undefined && !b.versions.some((v) => v.id === b.picked)) out.push(`beat "${b.label}": picked "${b.picked}" is not one of its versions`)
  }
  return out
}

/**
 * The by-ear warnings on one line: [{ id, detail }]. ear: config story.thresholds. fragment: the line's verbless sentences,
 * when they are more than fragmentPctMax of it; gapped-clause, gag-list and bare-possessive as in yt cut story.
 */
export function earLine(text, ear = {}) {
  const sentences = trackSentences([{ text, at: 0 }])
  const out = earProblems(sentences, { ...ear, fragmentPctMax: undefined }).problems.map((p) => ({ id: p.id, detail: p.detail }))
  const counted = sentences.filter((s) => !isInterjection(s.text))
  const frags = counted.filter((s) => isFragment(s.text))
  const max = ear.fragmentPctMax ?? 20
  if (frags.length && (frags.length / counted.length) * 100 > max) out.unshift({ id: 'fragment', detail: `no verb in ${frags.map((f) => `"${f.text}"`).join(', ')}; give it a subject and a verb, or join it to the sentence it belongs to` })
  return out
}

/**
 * A guide lines file (voice/lines.json, the guide voice's input: { lines: [{ n, slug, text, slotStart, slotEnd }] }) held
 * to the by-ear checks as one track, and each line's pace over its slot against maxWpm (audio.maxWpm, as yt audio script).
 * Returns [{ id, n, slug, detail }].
 */
export function lintLines(lines, { ear = {}, maxWpm = 180 } = {}) {
  const out = []
  const sorted = [...lines].sort((a, b) => a.n - b.n)
  const { problems } = earProblems(trackSentences(sorted.map((l) => ({ text: l.text, at: l }))), ear)
  for (const p of problems) {
    if (p.id === 'fragments') out.push({ id: 'fragments', n: null, slug: null, detail: `${p.detail}: ${p.frags.slice(0, 8).map((f) => `"${f.text}" (${f.at.slug ?? f.at.n})`).join(', ')}${p.frags.length > 8 ? ', ...' : ''}` })
    else out.push({ id: p.id, n: p.at.n, slug: p.at.slug, detail: `"${p.text}": ${p.detail}` })
  }
  for (const l of sorted) {
    const sec = l.slotEnd - l.slotStart
    const n = countWords(l.text)
    const wpm = sec > 0 ? Math.round((n * 60) / sec) : null
    if (wpm !== null && wpm > maxWpm) out.push({ id: 'squeeze', n: l.n, slug: l.slug, detail: `${n} words in ${sec.toFixed(1)} s is ${wpm} words a minute, over ${maxWpm}; give the line a longer slot or cut words` })
  }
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

/** The line the owner picked for a drafted beat, as edited, or undefined. */
export const saidIn = (d) => (d.picked === undefined ? undefined : d.edited ?? d.versions.find((v) => v.id === d.picked)?.text)

/** What any one line is checked for, wherever it comes from: how it sounds, the video's names, the things the shot lacks. */
export function lineWarnings(text, { speech, terms, picture = '' } = {}) {
  const s = scriptedIn(text, speech)
  return [
    ...(s.length ? [{ id: 'scripted', detail: s.map((x) => `"${x}"`).join(', ') }] : []),
    ...termsIn(text, terms).map((x) => ({ id: 'term', detail: `"${x.said}" is "${x.say}" in this video` })),
    ...notShown(text, picture, terms).map((x) => ({ id: 'not-shown', detail: `names "${x}", which the beat's label, scene, note and shown text don't` })),
  ]
}

const openers = (text) => sentences(text).map((s) => (LEAD_INS.has(s[0]) ? s[1] : s[0])).filter((w) => OPENERS.has(w)).length

/** [{ id, beat, version, detail }]. bank null skips the bank checks and says so once. beats: sheetBeats. */
export function lintDraft({ draft, beats, bank, opening, ear = {}, speech, terms }) {
  const out = []
  const add = (id, beat, version, detail) => out.push({ id, beat, version, detail })
  const byLabel = new Map(beats.map((b) => [b.label, b]))
  const index = bank ? copyIndex(bank) : null
  const keys = new Set((bank ?? []).map((e) => e.key))
  if (!bank) add('bank-missing', null, null, 'no phrase bank here: the copy, key and full-read checks were skipped')
  else {
    const missing = bankParts(bank).filter((p) => !draft.bankRead.includes(p.code)).map((p) => p.n)
    if (missing.length) add('bank-not-read', null, null, `the draft has no code for part${missing.length > 1 ? 's' : ''} ${missing.join(', ')} of the bank, so it was not read whole, or the bank changed since`)
  }

  // what any line is checked for, the writer's or the owner's edit
  const text = (b, id, t) => {
    const n = countWords(t)
    if (n > b.maxWords) add('too-fast', b.label, id, `${n} words in ${b.sec.toFixed(1)} s, room for ${b.maxWords}`)
    const time = t.match(TIME)
    if (time) add('time-word', b.label, id, `"${time[0]}"`)
    for (const s of bannedIn(t, opening)) add('stock', b.label, id, `"${s}"`)
    if (findEmDashes(t).length) add('em-dash', b.label, id, 'has an em-dash')
    for (const p of earLine(t, ear)) add(p.id, b.label, id, p.detail)
    for (const w of lineWarnings(t, { speech, terms, picture: b.picture })) add(w.id, b.label, id, w.detail)
  }

  for (const d of draft.beats) {
    const b = byLabel.get(d.label)
    if (!b) {
      add('beat-gone', d.label, null, 'the cut has no beat with this label')
      continue
    }
    const known = new Set(b.facts.map((f) => f.id))
    for (const v of d.versions) {
      text(b, v.id, v.text)
      if (v.bank === OWN) continue
      if (!v.facts.length) add('no-fact', b.label, v.id, 'no fact is listed')
      for (const f of v.facts) if (!known.has(f)) add('unknown-fact', b.label, v.id, `"${f}" is not a fact of this beat`)
      if (!index) continue
      if (!keys.has(v.bank)) add('unknown-bank', b.label, v.id, `"${v.bank}" is not in the bank`)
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
    if (d.edited !== undefined) text(b, d.picked, d.edited)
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

  const drafted = new Set(draft.beats.map((d) => d.label))
  for (const b of beats) if (!b.ownSound && !b.covered && !drafted.has(b.label)) add('beat-missing', b.label, null, 'the draft has nothing for this beat')

  // openers: over any ten beats in a row of the cut, in the lines the owner picked (as edited) and in each version letter
  const picked = (d) => {
    const text = saidIn(d)
    return text === undefined ? undefined : { id: d.picked, text }
  }
  const warned = new Set()
  for (const line of [picked, ...['a', 'b', 'c'].map((l) => (d) => d.versions.find((x) => x.id.endsWith(l)))]) {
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

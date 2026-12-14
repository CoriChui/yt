// The channel speech checks, as far as a script can decide them. openingProblems checks one opening text against a
// channel's `speech.opening` config (channels/<id>/config.json); a channel with no such section is not checked. All warnings.
// Used by `yt hook score` (the hook sentence) and the story check (the voice of the first seconds of the cut).
// The channel's voice workflow: channels/agent-devlog/voice.md. Background: docs/explanation/channel-voice.md.
import { countWords } from './reading.mjs'

const escape = (p) => String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]")

/** Which of the phrases a text holds: case-insensitive, on word edges, ' and ’ alike. Returns them as written in the list. */
function hits(text, phrases) {
  return (phrases ?? []).filter((p) => new RegExp(`(^|[^a-z0-9])${escape(p)}(?=$|[^a-z0-9])`, 'i').test(text))
}

/** The stock phrases a text holds, then a name for each banned pattern it matches. The story check runs this after the opening and only warns. */
export function bannedIn(text, opening) {
  const t = String(text ?? '')
  return [...hits(t, opening?.bannedPhrases), ...(opening?.bannedPatterns ?? []).filter((p) => new RegExp(p, 'i').test(t)).map(() => 'it\'s not X, it\'s Y')]
}

/**
 * The scripted-sounding parts of a line, as they stand in it: each pattern of the channel's `speech.scripted` (regular
 * expressions, case-insensitive) that matches, in the order of the line. A channel with no list has none.
 */
export function scriptedIn(text, speech) {
  const t = String(text ?? '').trim()
  const got = (speech?.scripted ?? []).flatMap((p) => {
    const m = t.match(new RegExp(p, 'i'))
    return m && m[0].trim() ? [{ at: m.index + m[0].length - m[0].trimStart().length, text: m[0].trim() }] : []
  })
  got.sort((a, b) => a.at - b.at || b.text.length - a.text.length)
  let end = -1
  return got.filter((g) => {
    if (g.at < end) return false
    end = g.at + g.text.length
    return true
  }).map((g) => g.text)
}

/**
 * The video's voice.terms plus its voice.projectWords as terms. A project word is one only the project uses ("showdown",
 * "auto-send timer", "slot"): a first-time viewer has not heard it, so a line that says it is flagged, with its plain name when
 * the entry has one. An entry is a string or { word, plain }. Terms from projectWords carry project: true.
 */
export function termsOf(voice) {
  const words = (voice?.projectWords ?? []).map((w) => (typeof w === 'string' ? { word: w } : w)).filter((w) => w?.word)
  return [...(voice?.terms ?? []), ...words.map((w) => ({ say: w.plain ?? '', not: [w.word], project: true }))]
}

/** Words a line says that the video calls something else: [{ said, say, project }]. terms: voice.terms, [{ say, not: [...] }], or termsOf's. */
export function termsIn(text, terms) {
  return (terms ?? []).flatMap((t) => {
    // the right name often holds the wrong one ("special attack" and "special"), so it is taken out first
    const rest = t.say ? String(text ?? '').replace(new RegExp(`(^|[^a-z0-9])${escape(t.say)}s?(?=$|[^a-z0-9])`, 'gi'), '$1') : String(text ?? '')
    return hits(rest, t.not).map((said) => ({ said, say: t.say, ...(t.project ? { project: true } : {}) }))
  })
}

/** What to tell about a termsIn hit: a project word, or another name for a thing the video names. */
export const termDetail = (x) => (x.project
  ? `"${x.said}" is a project word a first-time viewer has not heard; ${x.say ? `say "${x.say}"` : 'say what it is in plain words'}`
  : `"${x.said}" is "${x.say}" in this video`)

/** The things a line names (voice.terms with thing: true) that `picture`, the cut's words for the shot, does not mention. */
export function notShown(text, picture, terms) {
  return (terms ?? []).filter((t) => t.thing && hits(text, [t.say, `${t.say}s`]).length && !hits(picture, [t.say, `${t.say}s`]).length).map((t) => t.say)
}

const LINKS = new Set(['but', 'so', 'also', 'and', 'now', 'then', 'anyway'])

/** The lines that open on the same joining word as the line before: [{ i, word }]. texts: the lines in order. */
export function repeatedOpeners(texts) {
  const first = (t) => String(t ?? '').toLowerCase().match(/[a-z]+/)?.[0]
  return texts.flatMap((t, i) => (i > 0 && LINKS.has(first(t)) && first(t) === first(texts[i - 1]) ? [{ i, word: first(t) }] : []))
}

/** How long a text of this many words takes to say at the opening pace (hookWpmMax words a minute), in whole seconds. */
export const spokenSeconds = (words, opening) => Math.round((words * 60) / opening.hookWpmMax)

/**
 * The warnings for one opening text: [{ id, detail }]. ids: greeting, subscribe, in-this-video, recap, negative, sponsor, long-opening.
 * Every one is a warning. None refuses anything; the caller shows them and goes on. The owner's own words are the model,
 * so nothing here judges how the text sounds: no question, reaction-word or word-count checks.
 */
export function openingProblems(text, opening) {
  if (!opening) return []
  const t = String(text ?? '').trim()
  if (!t) return []
  const out = []
  const g = hits(t, opening.greetings)
  if (g.length) out.push({ id: 'greeting', detail: `greeting "${g[0]}" in the first ${opening.windowSec} s; start on the thing, not on hello` })
  const s = hits(t, opening.subscribePhrases)
  if (s.length) out.push({ id: 'subscribe', detail: `subscribe ask "${s[0]}" in the first ${opening.windowSec} s; it can wait until later` })
  const i = hits(t, opening.introPhrases)
  if (i.length) out.push({ id: 'in-this-video', detail: `"${i[0]}" in the first ${opening.windowSec} s; say what is on screen instead` })
  const r = hits(t, opening.recapPhrases)
  if (r.length) out.push({ id: 'recap', detail: `recap "${r[0]}" in the first ${opening.windowSec} s; a stranger has not seen it, open on this episode's result` })
  const n = hits(t, opening.negativeWords)
  if (n.length) out.push({ id: 'negative', detail: `"${n[0]}" in the first ${opening.windowSec} s runs down what the viewer is about to watch; show the new thing first` })
  const sp = hits(t, opening.sponsorPhrases)
  if (sp.length) out.push({ id: 'sponsor', detail: `sponsor mention "${sp[0]}" in the first ${opening.windowSec} s; it can wait until later` })
  if (opening.longSec) {
    const sec = spokenSeconds(countWords(t), opening)
    if (sec > opening.longSec) out.push({ id: 'long-opening', detail: `the opening runs about ${sec} s, over ${opening.longSec} s; say the thing on screen in one first line` })
  }
  return out
}

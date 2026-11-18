// The channel speech format, as far as a script can decide it. openingProblems checks one opening text against a
// channel's `speech.opening` config (channels/<id>/config.json); a channel with no such section is not checked.
// Used by `yt hook score` (the hook sentence) and the story check (the voice of the first seconds of the cut).
// The rules and their evidence: channels/agent-devlog/voice.md and docs/explanation/channel-voice.md.
import { countWords } from './reading.mjs'

const escape = (p) => String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]")

/** Which of the phrases a text holds: case-insensitive, on word edges, ' and ’ alike. Returns them as written in the list. */
function hits(text, phrases) {
  return (phrases ?? []).filter((p) => new RegExp(`(^|[^a-z0-9])${escape(p)}(?=$|[^a-z0-9])`, 'i').test(text))
}

/**
 * Which reaction words a text uses as an interjection: at the start of a sentence, after a comma, or before a comma,
 * an exclamation mark or a trailing dot. "Wait, it built a city" counts; "we wait for the build" does not.
 */
function interjections(text, words) {
  return (words ?? []).filter((w) => {
    const e = escape(w)
    return new RegExp(`(^|[.!?…]\\s+|,\\s*)${e}(?=$|[^a-z0-9])`, 'i').test(text) || new RegExp(`(^|[^a-z0-9])${e}\\s*(,|!|…|\\.\\.\\.)`, 'i').test(text)
  })
}

/** The banned phrases a text holds, then a name for each banned pattern it matches. The story check also runs this after the opening. */
export function bannedIn(text, opening) {
  const t = String(text ?? '')
  return [...hits(t, opening?.bannedPhrases), ...(opening?.bannedPatterns ?? []).filter((p) => new RegExp(p, 'i').test(t)).map(() => 'it\'s not X, it\'s Y')]
}

/** How many words fit the opening window at the top of the hook pace. */
export const openingLimit = (opening) => Math.floor((opening.hookWpmMax * opening.windowSec) / 60)

/**
 * The problems of one opening text: [{ id, detail }]. ids: greeting, question-first, banned-phrase, reaction-word,
 * too-many-words. `words` is the number of words said inside the window when the text is longer than the window
 * (the script check passes a share of a beat that runs past it); by default every word of the text counts.
 */
export function openingProblems(text, opening, { words } = {}) {
  if (!opening) return []
  const t = String(text ?? '').trim()
  if (!t) return []
  const out = []
  const g = hits(t, opening.greetings)
  if (g.length) out.push({ id: 'greeting', detail: `greeting "${g[0]}" in the first ${opening.windowSec} s; start on the thing, not on hello` })
  const first = t.split(/(?<=[.!?])\s+/)[0]
  if (first.endsWith('?')) out.push({ id: 'question-first', detail: 'the first sentence is a question; open with a statement that names the thing or the rule' })
  const b = bannedIn(t, opening)
  if (b.length) out.push({ id: 'banned-phrase', detail: `banned phrase "${b[0]}"; say it plainly` })
  const r = interjections(t, opening.reactionWords)
  if (r.length) out.push({ id: 'reaction-word', detail: `reaction word "${r[0]}" in the first ${opening.windowSec} s; cut it` })
  const n = words ?? countWords(t)
  const max = openingLimit(opening)
  if (n > max) out.push({ id: 'too-many-words', detail: `${n} words in the first ${opening.windowSec} s, at most ${max} fit at ${opening.hookWpmMax} words a minute; cut ${n - max}` })
  return out
}

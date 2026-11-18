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

/** How long a text of this many words takes to say at the opening pace (hookWpmMax words a minute), in whole seconds. */
export const spokenSeconds = (words, opening) => Math.round((words * 60) / opening.hookWpmMax)

/**
 * The warnings for one opening text: [{ id, detail }]. ids: greeting, subscribe, in-this-video, sponsor, long-opening.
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
  const sp = hits(t, opening.sponsorPhrases)
  if (sp.length) out.push({ id: 'sponsor', detail: `sponsor mention "${sp[0]}" in the first ${opening.windowSec} s; it can wait until later` })
  if (opening.longSec) {
    const sec = spokenSeconds(countWords(t), opening)
    if (sec > opening.longSec) out.push({ id: 'long-opening', detail: `the opening runs about ${sec} s, over ${opening.longSec} s; say the thing on screen in one first line` })
  }
  return out
}

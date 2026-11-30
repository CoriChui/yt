// When the items of a HyperFrames shot start, from the scene's own schedule (each scene's `itemTimes`), so QA reads the same
// times the page plays. Card and Lines (lines), Bars and MinuteGrid (rows), Deck (cards) and Notes (pages) have items that can start without an `at` of
// their own. Words that the voice places are listed too: every word of a Quote, and the voice-timed words of a Lines, so a
// word said late is found. Every other shot's reveal times are its `at` props. The 06 devices' own times (F marks, leader values,
// the owner's cursor) come as `devices`, { text, at, group? }: marks of one F row share a group.
import { deviceItems as barsDevices, itemTimes as bars } from '../hf/Bars/scene.mjs'
import { deviceItems as cardDevices, itemTimes as card } from '../hf/Card/scene.mjs'
import { deviceItems as minuteGridDevices, itemTimes as minuteGrid } from '../hf/MinuteGrid/scene.mjs'
import { itemTimes as deck } from '../hf/Deck/scene.mjs'
import { deviceItems as linesDevices, itemTimes as lines, voiceWords } from '../hf/Lines/scene.mjs'
import { itemTimes as notes } from '../hf/Notes/scene.mjs'
import { deviceItems as quoteDevices, itemTimes as quote, revealPlan as quotePlan } from '../hf/Quote/scene.mjs'

const SCENES = {
  Bars: { key: 'rows', times: bars, devices: barsDevices },
  Card: { key: 'lines', times: card, devices: cardDevices },
  Lines: { key: 'lines', times: lines, words: voiceWords, devices: linesDevices },
  MinuteGrid: { key: 'rows', times: minuteGrid, devices: minuteGridDevices },
  Deck: { key: 'cards', times: deck },
  Notes: { key: 'pages', times: notes },
  Quote: { key: null, words: (props, tokens) => quotePlan(props, tokens).words, devices: quoteDevices },
}

/** a list entry that is not an object (a null in the props) is an empty one for the schedule: the props check names it, QA must not crash */
const tidy = (list) => list.map((x) => (x && typeof x === 'object' ? x : {}))

/**
 * { key, times, words } or null for a scene with no schedule. `times[i]` is the start of `props[key][i]` (key null: no list);
 * `words` is [{ text, at }] for words the voice places; `devices` [{ text, at, group? }] the 06 devices' times. A schedule that
 * cannot be worked out (bad props) gives no times.
 */
export function hfItemTimes(composition, props = {}, tokens) {
  const s = SCENES[composition]
  if (!s || (s.key && !Array.isArray(props[s.key]))) return null
  const p = s.key ? { ...props, [s.key]: tidy(props[s.key]) } : props
  const safe = (f, empty) => { try { return f ? f(p, tokens) : empty } catch { return empty } }
  return { key: s.key, times: safe(s.times, []), words: safe(s.words, []), devices: safe(s.devices, []) }
}

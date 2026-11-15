// When the items of a HyperFrames shot start, from the scene's own schedule (each scene's `itemTimes`), so QA reads the same
// times the page plays. Only the scenes whose items can start without an `at` of their own have one: Card and Lines (lines),
// Deck (cards) and Notes (pages). Every other shot's reveal times are its `at` props.
import { itemTimes as card } from '../hf/Card/scene.mjs'
import { itemTimes as deck } from '../hf/Deck/scene.mjs'
import { itemTimes as lines } from '../hf/Lines/scene.mjs'
import { itemTimes as notes } from '../hf/Notes/scene.mjs'

const SCENES = { Card: { key: 'lines', times: card }, Lines: { key: 'lines', times: lines }, Deck: { key: 'cards', times: deck }, Notes: { key: 'pages', times: notes } }

/** { key, times } for the item list of the scene (`times[i]` is the start of `props[key][i]`), or null for a scene with none. */
export function hfItemTimes(composition, props = {}, tokens) {
  const s = SCENES[composition]
  if (!s || !Array.isArray(props[s.key])) return null
  return { key: s.key, times: s.times(props, tokens) }
}

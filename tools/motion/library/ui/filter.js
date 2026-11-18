// The contact sheet's filters and the add-to-strip rule. Pure functions with no page access, so the tests run them
// as they are. app.js draws the page from them.

/** The tag the loader gives components for screen recordings (SCREEN_TAG in lib/library/catalog.mjs). */
export const SCREEN = 'screen'
/**
 * A component's scope: screen, scene or both (SCOPES in lib/library/catalog.mjs). A broken file can reach the page
 * without one; then the screen tag decides, and anything else is a scene.
 */
export const scopeOf = (m) =>
  ['screen', 'scene', 'both'].includes(m.scope) ? m.scope : Array.isArray(m.tags) && m.tags.includes(SCREEN) ? 'screen' : 'scene'

/** The three-way switch over the sheet: every frame, the ones for screen recordings, or the ones for designed scenes.
 * A component with scope both shows under either. */
export const VIEWS = ['all', 'screen', 'scene']
export const VIEW_LABEL = { all: 'All', screen: 'Screen recording', scene: 'Scene' }
export const asView = (v) => (VIEWS.includes(v) ? v : 'all')

export const inView = (m, view) => (view === 'all' ? true : scopeOf(m) === view || scopeOf(m) === 'both')
export const matchesQ = (m, q) => !q || m.name.toLowerCase().includes(q) || m.id.includes(q)
export const inCats = (m, cats) => !cats?.size || cats.has(m.cat)

/** Whether a component shows on the sheet: the search, the switch and the category chips all have to agree. */
export const matches = (m, { q = '', view = 'all', cats } = {}) => matchesQ(m, q) && inView(m, view) && inCats(m, cats)

/** How many frames each switch option would show under the current search and category chips. */
export function viewCounts(list, { q = '', cats } = {}) {
  const out = Object.fromEntries(VIEWS.map((v) => [v, 0]))
  for (const m of list) {
    if (!matchesQ(m, q) || !inCats(m, cats)) continue
    out.all++
    if (inView(m, 'screen')) out.screen++
    if (inView(m, 'scene')) out.scene++
  }
  return out
}

/**
 * The add button on a card: puts the component at the end of the strip, once. A component already on the strip
 * stays where it is (the strip holds each component once).
 * Returns { stack, at, added }: the new strip, the component's place in it, and whether it was added just now.
 */
export function addToStrip(stack, id) {
  const at = stack.indexOf(id)
  if (at >= 0) return { stack, at, added: false }
  return { stack: [...stack, id], at: stack.length, added: true }
}

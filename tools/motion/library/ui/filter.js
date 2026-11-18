// The contact sheet's filters and the add-to-strip rule. Pure functions with no page access, so the tests run them
// as they are. app.js draws the page from them.

/** The tag for components made for screen recordings (SCREEN_TAG in lib/library/catalog.mjs). */
export const SCREEN = 'screen'

/** The three-way switch over the sheet: every frame, the screen-recording ones, or the designed scenes (the rest). */
export const VIEWS = ['all', 'screen', 'scene']
export const VIEW_LABEL = { all: 'All', screen: 'Screen recording', scene: 'Scene' }
export const asView = (v) => (VIEWS.includes(v) ? v : 'all')

export const isScreen = (m) => Array.isArray(m.tags) && m.tags.includes(SCREEN)
export const inView = (m, view) => (view === 'screen' ? isScreen(m) : view === 'scene' ? !isScreen(m) : true)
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
    out[isScreen(m) ? 'screen' : 'scene']++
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

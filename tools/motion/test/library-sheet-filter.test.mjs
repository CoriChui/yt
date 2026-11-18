// The contact sheet's switch (All / Screen recording / Scene), how it combines with the search and the category
// chips, and the add button on every card (library/ui/filter.js and how app.js uses it).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SCOPES, SCREEN_TAG, inScene as catInScene, inScreen as catInScreen, loadCatalog } from '../lib/library/catalog.mjs'
import { SCREEN, VIEWS, VIEW_LABEL, asView, scopeOf, inView, matches, viewCounts, addToStrip } from '../library/ui/filter.js'

const read = (f) => readFileSync(new URL(`../library/ui/${f}`, import.meta.url), 'utf8')
const LIST = [
  { id: 'cursor-zoom', name: 'Cursor zoom', cat: 'camera', scope: 'screen' },
  { id: 'crane-up', name: 'Crane up', cat: 'camera', scope: 'scene' },
  { id: 'shorts-caption', name: 'Shorts caption', cat: 'type', scope: 'both' },
  { id: 'big-grotesk', name: 'Big grotesk', cat: 'type', scope: 'both' },
  { id: 'film-grain', name: 'Film grain', cat: 'light-grade', scope: 'both' },
]
const ids = (xs) => xs.map((m) => m.id)

test('the page and the catalog agree on the screen-recording tag', () => {
  assert.equal(SCREEN, SCREEN_TAG)
})

test('the switch has three options in order, and anything else reads as All', () => {
  assert.deepEqual(VIEWS, ['all', 'screen', 'scene'])
  assert.deepEqual(VIEWS.map((v) => VIEW_LABEL[v]), ['All', 'Screen recording', 'Scene'])
  for (const v of VIEWS) assert.equal(asView(v), v)
  for (const v of [undefined, null, '', 'Screen', 'scenes', 3]) assert.equal(asView(v), 'all')
})

test('Screen recording is scope screen or both, Scene is scope scene or both, All is everything', () => {
  assert.deepEqual(ids(LIST.filter((m) => inView(m, 'screen'))), ['cursor-zoom', 'shorts-caption', 'big-grotesk', 'film-grain'])
  assert.deepEqual(ids(LIST.filter((m) => inView(m, 'scene'))), ['crane-up', 'shorts-caption', 'big-grotesk', 'film-grain'])
  assert.equal(LIST.filter((m) => inView(m, 'all')).length, LIST.length)
  // a component in neither view would vanish from the switch; none can
  for (const m of LIST) assert.ok(inView(m, 'screen') || inView(m, 'scene'), m.id)
})

test('the page reads scope the same way the catalog does', () => {
  for (const scope of SCOPES) {
    const m = { scope }
    assert.equal(inView(m, 'screen'), catInScreen(m), scope)
    assert.equal(inView(m, 'scene'), catInScene(m), scope)
  }
  // a broken file the loader still hands over without a scope: the screen tag decides, else it is a scene
  assert.equal(scopeOf({ tags: [SCREEN] }), 'screen')
  assert.equal(scopeOf({ tags: [] }), 'scene')
  assert.equal(scopeOf({}), 'scene')
  assert.equal(scopeOf({ scope: 'nonsense' }), 'scene')
})

test('the switch narrows together with the search and the category chips', () => {
  assert.deepEqual(ids(LIST.filter((m) => matches(m, { view: 'screen', cats: new Set(['camera']) }))), ['cursor-zoom'])
  assert.deepEqual(ids(LIST.filter((m) => matches(m, { view: 'scene', q: 'gr' }))), ['big-grotesk', 'film-grain'])
  assert.deepEqual(ids(LIST.filter((m) => matches(m, { view: 'screen', q: 'crane' }))), [])
  // an empty chip set means every category
  assert.equal(LIST.filter((m) => matches(m, { cats: new Set() })).length, LIST.length)
})

test('each option counts what it would show under the current search and chips', () => {
  assert.deepEqual(viewCounts(LIST), { all: 5, screen: 4, scene: 4 })
  assert.deepEqual(viewCounts(LIST, { cats: new Set(['camera']) }), { all: 2, screen: 1, scene: 1 })
  assert.deepEqual(viewCounts(LIST, { q: 'zzz' }), { all: 0, screen: 0, scene: 0 })
  for (const q of ['', 'c', 'gr']) {
    const n = viewCounts(LIST, { q })
    assert.equal(n.all, LIST.filter((m) => matches(m, { q })).length)
    for (const v of ['screen', 'scene']) assert.equal(n[v], LIST.filter((m) => matches(m, { q, view: v })).length, `${q} ${v}`)
  }
})

test('on the real library both options show the shared components and together cover all of them', () => {
  const { components } = loadCatalog()
  const n = viewCounts(components)
  const both = components.filter((c) => c.scope === 'both').length
  assert.equal(n.all, components.length)
  assert.equal(n.screen + n.scene - both, n.all)
  assert.ok(n.screen > 200 && n.scene > 300, `screen ${n.screen}, scene ${n.scene}`)
})

test('the add button puts a component at the end of the strip once', () => {
  const a = addToStrip([], 'crane-up')
  assert.deepEqual(a, { stack: ['crane-up'], at: 0, added: true })
  const b = addToStrip(a.stack, 'film-grain')
  assert.deepEqual(b, { stack: ['crane-up', 'film-grain'], at: 1, added: true })
  // pressed again on a frame already there: nothing moves, and it says where the frame is
  const c = addToStrip(b.stack, 'crane-up')
  assert.deepEqual(c, { stack: ['crane-up', 'film-grain'], at: 0, added: false })
  assert.equal(c.stack, b.stack, 'the strip is left as it was')
  // the input is never changed in place
  const s = ['x']
  addToStrip(s, 'y')
  assert.deepEqual(s, ['x'])
})

test('app.js draws the switch from filter.js, remembers it, and resets it with the other filters', () => {
  const app = read('app.js')
  assert.match(app, /import \{[^}]*\bmatches as matchesFilter\b[^}]*\bviewCounts\b[^}]*\baddToStrip\b[^}]*\} from '\.\/filter\.js'/)
  assert.match(app, /const matches = \(m\) => matchesFilter\(m, \{ q: state\.q, view: state\.view \}\)/)
  assert.match(app, /const n = viewCounts\(ALL, \{ q: state\.q, cats: state\.cats \}\)/)
  assert.match(app, /<input type="radio" name="view" value="\$\{v\}"/)
  assert.match(app, /JSON\.stringify\(\{ cats: \[\.\.\.state\.cats\], view: state\.view,/)
  assert.match(app, /state\.view = asView\(s\.view \?\? \(s\.screen === true \? 'screen' : 'all'\)\)/)
  assert.match(app, /state\.cats\.clear\(\)\s+state\.view = 'all'/)
  assert.doesNotMatch(app, /state\.screen\b/, 'the old Screen recording chip state is gone')
  // remembering is wrapped, so a blocked storage never breaks the page
  assert.match(app, /function remember\(\) \{\s+try \{\s+localStorage\.setItem/)
  const html = read('index.html')
  assert.match(html, /<fieldset class="views">\s*<legend class="vh">[^<]+<\/legend>\s*<div class="views-seg" id="views"><\/div>/)
})

test('every card has an add button that adds without opening the loupe, and shows when the frame is on the strip', () => {
  const app = read('app.js')
  assert.match(app, /<button class="add" type="button" data-card-add="\$\{m\.id\}"><\/button>/)
  // the card button goes to addFromCard (add once), not the loupe's toggle, and is checked before data-open
  assert.match(app, /else if \(t\.dataset\.cardAdd\) addFromCard\(t\.dataset\.cardAdd\)/)
  assert.match(app, /const r = addToStrip\(state\.stack, id\)\s+if \(!r\.added\) \{\s+flashSlot\(id\)/)
  assert.match(app, /`Add \$\{m\.name\} to the strip`/)
  assert.match(app, /`\$\{m\.name\} is frame \$\{pos \+ 1\} on the strip`/)
  // the button sits beside the open button, never inside it, so a click on it cannot open the loupe
  const card = app.slice(app.indexOf('function frameHTML'), app.indexOf('function syncMarks'))
  const open = card.slice(card.indexOf('<button class="frame-open"'), card.indexOf('</button>', card.indexOf('<button class="frame-open"')))
  assert.ok(!open.includes('class="add"'))
  // visible without hover: no rule hides it
  const css = read('styles.css')
  const rule = css.slice(css.indexOf('.add{'), css.indexOf('}', css.indexOf('.add{')))
  assert.doesNotMatch(rule, /opacity:\s*0\b/)
  assert.doesNotMatch(css, /\.frame:hover \.add/)
})

test('cards are about one and a half times the old width and previews size from the card', () => {
  const css = read('styles.css')
  assert.match(css, /\.frames\{display:grid;grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,276px\),1fr\)\)/)
  assert.match(css, /\.frames\{grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,252px\),1fr\)\)/)
  // the canvas backing store follows the card's size on screen, so a bigger card stays sharp
  assert.match(read('previews.js'), /const pw = Math\.round\(w \* dpr\), ph = Math\.round\(h \* dpr\)/)
})

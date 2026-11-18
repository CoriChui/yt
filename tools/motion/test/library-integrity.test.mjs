// Every component file in the shipped library: schema, ids, goes and clashes, preview kinds the page draws, no duplicate meaning.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validate } from '../../core/lib/validate.mjs'
import { CAT_ORDER, libraryDir, loadCatalog, loadPreviews, previewProblems } from '../lib/library/catalog.mjs'

const dir = libraryDir({})
const files = readdirSync(join(dir, 'components')).filter((f) => f.endsWith('.json')).sort()
const raw = files.map((f) => ({ f, c: JSON.parse(readFileSync(join(dir, 'components', f), 'utf8')) }))
const UI = fileURLToPath(new URL('../library/ui/', import.meta.url))

test('every component file validates against the schema and is named for its id', () => {
  assert.ok(raw.length >= 81)
  for (const { f, c } of raw) {
    assert.deepEqual(validate('motion-component', c), [], f)
    assert.equal(f, `${c.id}.json`)
  }
})

test('ids are unique, and so are names inside a category', () => {
  const ids = raw.map((r) => r.c.id)
  assert.equal(new Set(ids).size, ids.length)
  const names = raw.map((r) => `${r.c.cat}/${r.c.name.toLowerCase()}`)
  const dup = names.filter((n, i) => names.indexOf(n) !== i)
  assert.deepEqual(dup, [], 'two components in one category share a name')
})

test('every id in goes and clashes exists in the library, and none points at itself', () => {
  const ids = new Set(raw.map((r) => r.c.id))
  for (const { c } of raw) {
    for (const g of c.goes) assert.ok(ids.has(g) && g !== c.id, `${c.id}: goes "${g}"`)
    for (const k of Object.keys(c.clashes)) assert.ok(ids.has(k) && k !== c.id, `${c.id}: clashes "${k}"`)
  }
})

test('every preview kind is one the page draws, and every component draws with params previews.json accepts', () => {
  const previews = loadPreviews(dir)
  const drawn = new Set([...readFileSync(join(UI, 'previews.js'), 'utf8').matchAll(/^KINDS\.([a-z]+) = \{/gm)].map((m) => m[1]))
  assert.deepEqual([...drawn].sort(), Object.keys(previews.kinds).sort())
  for (const { c } of raw) {
    assert.ok(drawn.has(c.preview.kind), `${c.id}: the page does not draw "${c.preview.kind}"`)
    assert.deepEqual(previewProblems(c.preview, previews), [], c.id)
  }
})

test('the loader reports no problems and every category has components', () => {
  const { components, problems } = loadCatalog(dir)
  assert.deepEqual(problems, [])
  assert.equal(components.length, raw.length)
  for (const cat of CAT_ORDER) assert.ok(components.some((c) => c.cat === cat), cat)
})

test('a component that warns says which rule in its note', () => {
  for (const { c } of raw) if (c.rule === 'warn') assert.ok(c.ruleNote.trim().length >= 12, `${c.id}: rule is warn but ruleNote is empty`)
})

test('every component names a source and every number carries a tag', () => {
  for (const { c } of raw) {
    const sourced = c.numbers.every((n) => n.src.trim()) && c.examples.every((e) => e.ref.trim())
    assert.ok(sourced && c.examples.length >= 1, c.id)
    for (const n of c.numbers) assert.ok(['MEASURED', 'CONVENTION', 'OPINION', 'UNVERIFIED'].includes(n.tag), `${c.id}: ${n.v}`)
  }
})

test('tags are lower-case words and variants have no repeats', () => {
  for (const { c } of raw) {
    for (const t of c.tags ?? []) assert.match(t, /^[a-z0-9][a-z0-9-]*$/, c.id)
    const v = c.variants ?? []
    assert.equal(new Set(v).size, v.length, `${c.id}: repeated variant`)
  }
})

const SCREEN_IDS = {
  camera: ['punch-in-2x', 'zoom-to-line', 'zoom-spring-settle', 'locked-zoom-target', 'zoom-soft-curve', 'two-step-punch-in'],
  lens: ['rounded-window-frame', 'soft-window-shadow', 'zoom-motion-blur', 'device-frame', 'webcam-bubble'],
  transition: ['hard-cut', 'idle-cap-speed-ladder', 'dead-time-speed-up', 'screen-cut-cadence', 'held-screen-cutaway'],
  animation: ['smoothed-cursor', 'idle-cursor-hide', 'click-ripple', 'highlight-mask', 'solid-privacy-patch', 'blur-pixelate-mask', 'keystroke-display', 'highlight-box'],
  type: ['zoomed-pull-quote', 'heading-card', 'shorts-caption', 'big-keyword-overlay'],
  style: ['recording-setup', 'saved-backdrop-preset'],
  'light-grade': ['upload-bitrate-target', 'screen-glow-vignette-sharpen'],
  sound: ['result-click-tone', 'auto-click-sound', 'zoom-whoosh', 'screen-music-bed', 'master-loudness', 'typing-tick'],
}

test('the screen recording components exist in their categories, scoped for screen, and every category shows some', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  const { components } = loadCatalog(dir)
  for (const [cat, ids] of Object.entries(SCREEN_IDS)) {
    for (const id of ids) {
      const c = byId.get(id)
      assert.ok(c, `${id} is missing`)
      assert.equal(c.cat, cat, id)
      assert.ok(['screen', 'both'].includes(c.scope), `${id} has scope ${c.scope}`)
    }
    // the loader turns that scope into the screen tag, so each category has components the screen filters show
    assert.ok(components.filter((c) => c.cat === cat && c.tags.includes('screen')).length >= ids.length, cat)
  }
})

test('the screen components that break a channel rule warn and name the rule', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  const rules = {
    'auto-click-sound': /story moments/i, 'zoom-whoosh': /story moment/i, 'click-ripple': /one colour/i, 'keystroke-display': /label chip/i,
    'locked-zoom-target': /idle drift/i, 'blur-pixelate-mask': /privacy/i, 'typing-tick': /typing tick/i, 'shorts-caption': /three words/i, 'punch-in-2x': /transition budget/i, 'big-keyword-overlay': /three words/i, 'webcam-bubble': /face/i, 'two-step-punch-in': /transition budget|cause/i, 'held-screen-cutaway': /face/i,
  }
  for (const [id, re] of Object.entries(rules)) {
    assert.equal(byId.get(id).rule, 'warn', id)
    assert.match(byId.get(id).ruleNote, re, id)
  }
})

test('UI design looks are not screen-only, and the spotlight note says no dim was measured', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  // they are looks, not recording techniques: style and transition fit both kinds of video, never screen alone
  for (const id of ['bento-grid', 'glassmorphism', 'neumorphism', 'skeleton-loader']) assert.notEqual(byId.get(id).scope, 'screen', id)
  assert.match(byId.get('highlight-mask').ruleNote ?? '', /no dim|not measured/i)
})

// The scope rule: style, light and grade, type, sound and transition fit both kinds of video; camera, lens and
// animation are scene moves. The components made for screen recordings are screen, and a few of those fit scenes too.
const BOTH_CATS = new Set(['style', 'light-grade', 'type', 'sound', 'transition'])
const SCREEN_ONLY = ['auto-click-sound', 'blur-pixelate-mask', 'click-ripple', 'dead-time-speed-up', 'device-frame', 'held-screen-cutaway', 'highlight-box', 'highlight-mask', 'idle-cap-speed-ladder', 'idle-cursor-hide', 'keystroke-display', 'locked-zoom-target', 'punch-in-2x', 'recording-setup', 'rounded-window-frame', 'saved-backdrop-preset', 'screen-cut-cadence', 'screen-glow-vignette-sharpen', 'screen-music-bed', 'smoothed-cursor', 'soft-window-shadow', 'solid-privacy-patch', 'two-step-punch-in', 'typing-tick', 'upload-bitrate-target', 'webcam-bubble', 'zoom-motion-blur', 'zoom-soft-curve', 'zoom-spring-settle', 'zoom-to-line', 'zoomed-pull-quote']
const SCREEN_AND_SCENE = ['big-keyword-overlay', 'hard-cut', 'heading-card', 'master-loudness', 'result-click-tone', 'shorts-caption', 'terminal-screen', 'type-on', 'zoom-whoosh']

test('scopes follow the category rule, with the screen recording components named', () => {
  const { components } = loadCatalog()
  const want = (c) => (SCREEN_ONLY.includes(c.id) ? 'screen' : SCREEN_AND_SCENE.includes(c.id) ? 'both' : BOTH_CATS.has(c.cat) ? 'both' : 'scene')
  const off = components.filter((c) => c.scope !== want(c)).map((c) => `${c.id}: ${c.scope}, rule says ${want(c)}`)
  assert.deepEqual(off, [])
  for (const id of [...SCREEN_ONLY, ...SCREEN_AND_SCENE]) assert.ok(components.some((c) => c.id === id), id)
})

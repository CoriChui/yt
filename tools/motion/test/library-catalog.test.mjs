import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CAT_ORDER, SCOPES, SCREEN_TAG, isSafeId, inScreen, inScene, libraryDir, loadCatalog, loadPreviews, loadRecipes, previewProblems, promptOf, recipeFromRequest, recipeProblems, safeId, saveRecipe, unverifiedOf } from '../lib/library/catalog.mjs'
import { copyLibrary } from './library-copy.mjs'

const real = libraryDir({})
const tmpLib = () => {
  const d = mkdtempSync(join(tmpdir(), 'motion-lib-'))
  copyLibrary(d, real)
  return d
}
const writeComp = (dir, o) => writeFileSync(join(dir, 'components', `${o.id}.json`), JSON.stringify(o, null, 2))
const base = (id, extra = {}) => ({
  id, cat: 'style', name: id, desc: 'd', piece: 'p', numbers: [], examples: [{ label: 'l', ref: 'r' }],
  preview: { kind: 'swatch', params: { colors: ['#000000', '#ffffff'], pattern: 'bars' } }, rule: 'ok', ruleNote: '', goes: [], clashes: {}, scope: 'both', ...extra,
})

test('the seeded catalog is clean, has 60 or more entries and 6 or more in every category', () => {
  const { components, problems } = loadCatalog(real)
  assert.deepEqual(problems, [])
  assert.ok(components.length >= 60, `only ${components.length}`)
  for (const cat of CAT_ORDER) assert.ok(components.filter((c) => c.cat === cat).length >= 6, `${cat} has fewer than 6`)
})

test('every number has a source and a tag, and the channel defaults are marked', () => {
  const { components } = loadCatalog(real)
  for (const c of components) for (const n of c.numbers) assert.ok(n.src && ['MEASURED', 'CONVENTION', 'OPINION', 'UNVERIFIED'].includes(n.tag), `${c.id}: ${n.v}`)
  const house = components.filter((c) => c.house).map((c) => c.id)
  for (const id of ['flat-stage', 'hard-cut', 'hold-still']) assert.ok(house.includes(id), id)
})

test('the 24 seed components are all still there', () => {
  const ids = new Set(loadCatalog(real).components.map((c) => c.id))
  for (const id of ['pixel-art', 'pencil-boil', 'anime-limited', 'flat-stage', 'swiss-kinetic', 'dolly-in', 'whip-pan', 'crash-zoom', '35mm', 'rack-focus', 'hard-cut', 'match-cut', 'dissolve', 'mask-wipe', 'spring-pop', 'on-twos', 'steps-ease', 'motion-blur', 'bleach-bypass', 'paper-grain', 'big-grotesk', 'type-on', 'chiptune-sting', 'whoosh']) assert.ok(ids.has(id), id)
})

test('every preview in the catalog uses a kind and params that previews.json describes', () => {
  const previews = loadPreviews(real)
  const kinds = Object.keys(previews.kinds)
  assert.ok(kinds.length <= 13)
  const { components } = loadCatalog(real)
  assert.deepEqual(new Set(components.map((c) => c.preview.kind)), new Set(kinds))
})

test('the components schema enum of preview kinds matches previews.json', () => {
  const schema = JSON.parse(readFileSync(new URL('../../../schema/motion-component.schema.json', import.meta.url), 'utf8'))
  assert.deepEqual(schema.properties.preview.properties.kind.enum.sort(), Object.keys(loadPreviews(real).kinds).sort())
})

test('a dangling goes or clashes id is a problem', () => {
  const d = tmpLib()
  writeComp(d, base('zz-test', { goes: ['nope-1'], clashes: { 'nope-2': 'x' } }))
  const { problems } = loadCatalog(d)
  assert.ok(problems.some((p) => /zz-test: goes points at "nope-1"/.test(p)))
  assert.ok(problems.some((p) => /zz-test: clashes with "nope-2"/.test(p)))
})

test('an em-dash, the runtime name, a bad schema field, a wrong file name and bad preview params are problems', () => {
  const d = tmpLib()
  writeComp(d, base('zz-dash', { desc: 'a \u2014 b' }))
  writeComp(d, base('zz-bad', { cat: 'nonsense' }))
  writeFileSync(join(d, 'components', 'zz-name.json'), JSON.stringify({ ...base('zz-name'), id: 'zz-other' }))
  writeComp(d, base('zz-prev', { preview: { kind: 'swatch', params: { colors: ['red'], pattern: 'bars', extra: 1 } } }))
  const text = loadCatalog(d).problems.join('\n')
  assert.match(text, /zz-dash\.json:\d+: has an em-dash/)
  assert.match(text, /zz-bad\.json: .*cat/)
  assert.match(text, /does not match the file name/)
  assert.match(text, /zz-prev\.json: preview param "colors"/)
  assert.match(text, /preview param "extra" is not a param of swatch/)
})

test('previewProblems checks ranges, enums and optional params', () => {
  const previews = loadPreviews(real)
  assert.deepEqual(previewProblems({ kind: 'enter', params: { kind: 'fade', ms: 400, from: 40 } }, previews), [])
  assert.match(previewProblems({ kind: 'enter', params: { kind: 'fade', ms: 5, from: 40 } }, previews)[0], /ms/)
  assert.match(previewProblems({ kind: 'enter', params: { kind: 'wobble', ms: 400, from: 0 } }, previews)[0], /one of/)
  assert.match(previewProblems({ kind: 'grade', params: { saturation: 1, contrast: 1, tint: 'blue', grain: 0, vignette: 0, halation: 0 } }, previews)[0], /hex colour or null/)
  assert.match(previewProblems({ kind: 'nope', params: {} }, previews)[0], /not in previews\.json/)
})

test('safeId and isSafeId', () => {
  assert.equal(safeId('Pixel art, with Dolly!'), 'pixel-art-with-dolly')
  assert.equal(safeId('../../etc'), 'etc')
  assert.equal(safeId('   '), null)
  assert.equal(isSafeId('a-b'), true)
  for (const bad of ['', '-a', 'A', 'a/b', '..', 'a.b', 'x'.repeat(49), 5, null]) assert.equal(isSafeId(bad), false, String(bad))
})

test('recipeFromRequest composes the prompt and fills id and date', () => {
  const { components } = loadCatalog(real)
  const r = recipeFromRequest({ name: 'Pixel intro', target: 'video', lengthSec: 4, components: ['pixel-art', 'dolly-in', 'chiptune-sting'] }, components, new Date('2026-11-18T10:00:00.123Z'))
  assert.equal(r.id, 'pixel-intro')
  assert.equal(r.created, '2026-11-18T10:00:00Z')
  assert.equal(r.prompt, promptOf(r, components).text)
  assert.match(r.prompt, /^Look: Pixel art look/)
  assert.deepEqual(recipeProblems(r, new Set(components.map((c) => c.id))), [])
})

test('recipeFromRequest refuses bad input with plain messages', () => {
  const { components } = loadCatalog(real)
  assert.throws(() => recipeFromRequest({ name: '', components: ['pixel-art'] }, components), /needs a name/)
  assert.throws(() => recipeFromRequest({ name: 'x', id: '../x', components: ['pixel-art'] }, components), /lower-case/)
  assert.throws(() => recipeFromRequest({ name: 'x', components: [] }, components), /at least one/)
  assert.throws(() => recipeFromRequest({ name: 'x', components: ['ghost'] }, components), /not in the library/)
  assert.throws(() => recipeFromRequest({ name: 'x', target: 'film', components: ['pixel-art'] }, components), /target/)
  assert.throws(() => recipeFromRequest({ name: 'x \u2014 y', components: ['pixel-art'] }, components), /em-dash/)
})

test('saveRecipe will not overwrite without the flag, and loadRecipes reads it back', () => {
  const d = tmpLib()
  const { components } = loadCatalog(d)
  const r = recipeFromRequest({ name: 'First', components: ['flat-stage', 'hard-cut'] }, components)
  saveRecipe(d, r)
  assert.throws(() => saveRecipe(d, r), /already exists/)
  saveRecipe(d, { ...r, note: 'again' }, { overwrite: true })
  const { recipes, problems } = loadRecipes(d, new Set(components.map((c) => c.id)))
  assert.deepEqual(problems, [])
  assert.equal(recipes[0].note, 'again')
  assert.throws(() => saveRecipe(d, { ...r, id: '../evil' }), /lower-case/)
  assert.equal(existsSync(join(d, '..', 'evil.json')), false)
})

test('loadRecipes reports a recipe that points at a missing component', () => {
  const d = tmpLib()
  const { components } = loadCatalog(d)
  const r = recipeFromRequest({ name: 'Orphan', components: ['flat-stage'] }, components)
  mkdirSync(join(d, 'recipes'), { recursive: true })
  writeFileSync(join(d, 'recipes', 'orphan.json'), JSON.stringify({ ...r, components: ['flat-stage', 'ghost'] }))
  const { problems } = loadRecipes(d, new Set(components.map((c) => c.id)))
  assert.match(problems.join('\n'), /orphan\.json: .*"ghost" is not in the library/)
})

test('the shipped recipes folder has only valid recipes', () => {
  const { components } = loadCatalog(real)
  assert.deepEqual(loadRecipes(real, new Set(components.map((c) => c.id))).problems, [])
  assert.ok(readdirSync(join(real, 'recipes')).every((f) => f === '.gitkeep' || f.endsWith('.json')))
})

test('tags default to an empty list, variants are optional, and bad ones are problems', () => {
  const d = tmpLib()
  writeComp(d, base('zz-plain'))
  writeComp(d, base('zz-tagged', { tags: ['shorts'], variants: ['left', 'right'], scope: 'scene' }))
  writeComp(d, base('zz-badtag', { tags: ['Screen Recording'] }))
  writeComp(d, base('zz-duptag', { tags: ['shorts', 'shorts'] }))
  writeComp(d, base('zz-badvar', { variants: ['left', 'left'] }))
  const { components, problems } = loadCatalog(d)
  assert.deepEqual(components.find((c) => c.id === 'zz-plain').tags, [SCREEN_TAG], 'scope both gives the screen tag')
  assert.deepEqual(components.find((c) => c.id === 'zz-tagged').tags, ['shorts'])
  assert.deepEqual(components.find((c) => c.id === 'zz-tagged').variants, ['left', 'right'])
  const text = problems.join('\n')
  assert.match(text, /zz-badtag\.json: .*tags/)
  assert.match(text, /zz-duptag\.json: .*tags/)
  assert.match(text, /zz-badvar\.json: .*variants/)
  assert.ok(!/zz-plain|zz-tagged/.test(text))
})

test('every component has a scope: screen, scene or both', () => {
  assert.deepEqual(SCOPES, ['screen', 'scene', 'both'])
  const { components, problems } = loadCatalog(real)
  assert.deepEqual(problems, [])
  for (const c of components) assert.ok(SCOPES.includes(c.scope), `${c.id} has scope ${c.scope}`)
  const d = tmpLib()
  const { scope, ...noScope } = base('zz-noscope')
  writeComp(d, noScope)
  writeComp(d, base('zz-badscope', { scope: 'screens' }))
  const text = loadCatalog(d).problems.join('\n')
  assert.match(text, /zz-noscope\.json: .*scope/)
  assert.match(text, /zz-badscope\.json: .*scope/)
})

test('scope screen or both counts as screen everywhere the screen tag is read', () => {
  const d = tmpLib()
  writeComp(d, base('zz-screen', { scope: 'screen' }))
  writeComp(d, base('zz-both', { scope: 'both', tags: ['shorts'] }))
  writeComp(d, base('zz-scene', { scope: 'scene' }))
  const { components, problems } = loadCatalog(d)
  assert.deepEqual(problems, [])
  const by = (id) => components.find((c) => c.id === id)
  // the loader adds the screen tag, so readers of tags (yt motion suggest --screen, yt doctor) see it
  assert.ok(by('zz-screen').tags.includes(SCREEN_TAG))
  assert.deepEqual(by('zz-both').tags, ['shorts', SCREEN_TAG])
  assert.ok(!by('zz-scene').tags.includes(SCREEN_TAG))
  assert.deepEqual([inScreen(by('zz-screen')), inScreen(by('zz-both')), inScreen(by('zz-scene'))], [true, true, false])
  assert.deepEqual([inScene(by('zz-screen')), inScene(by('zz-both')), inScene(by('zz-scene'))], [false, true, true])
  // on the real library every screen-tagged component is in the screen scope and the other way round
  for (const c of loadCatalog(real).components) assert.equal(c.tags.includes(SCREEN_TAG), inScreen(c), c.id)
})

test('the screen tag is not written by hand: scope is the one place it comes from', () => {
  const d = tmpLib()
  writeComp(d, base('zz-handtag', { scope: 'scene', tags: ['screen'] }))
  assert.match(loadCatalog(d).problems.join('\n'), /zz-handtag\.json: the screen tag comes from scope/)
})

test('unverifiedOf lists the numbers tagged UNVERIFIED, the mark for weak evidence', () => {
  const c = { numbers: [{ v: '0.6 s', src: 'Cap', tag: 'MEASURED' }, { v: 'dim value', src: 'no number published', tag: 'UNVERIFIED' }] }
  assert.deepEqual(unverifiedOf(c).map((n) => n.v), ['dim value'])
  assert.deepEqual(unverifiedOf({ numbers: [] }), [])
  assert.deepEqual(unverifiedOf({}), [])
  // the schema only takes the four tags, so a made-up mark is a problem
  const lib = mkdtempSync(join(tmpdir(), 'motion-unverified-'))
  copyLibrary(lib)
  const f = join(lib, 'components', 'hard-cut.json')
  const c2 = JSON.parse(readFileSync(f, 'utf8'))
  c2.numbers = [{ v: 'x', src: 'y', tag: 'FEATURE' }]
  writeFileSync(f, JSON.stringify(c2, null, 2))
  assert.ok(loadCatalog(lib).problems.some((m) => m.startsWith('components/hard-cut.json')))
})

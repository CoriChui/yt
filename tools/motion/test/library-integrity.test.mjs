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

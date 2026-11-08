import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findPitch } from '../lib/pitch.mjs'

const fixturePath = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pitch.json')
const FULL = '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77'

test('finds a pitch by full id', () => {
  assert.equal(findPitch(FULL, { dbPath: '/nope', fixturePath }).id, FULL)
})

test('finds a pitch by a unique 6+ char prefix', () => {
  assert.equal(findPitch('5a3c9e2', { dbPath: '/nope', fixturePath }).id, FULL)
})

test('ambiguous prefix lists the matching ids', () => {
  assert.throws(() => findPitch('5a3c9e', { dbPath: '/nope', fixturePath }), /5a3c9e21-.*5a3c9e99-|5a3c9e99-.*5a3c9e21-/s)
})

test('short prefix is rejected', () => {
  assert.throws(() => findPitch('abc', { dbPath: '/nope', fixturePath }), /at least 6/)
})

test('missing database names the path and suggests just pack', () => {
  assert.throws(() => findPitch('5a3c9e21', { dbPath: '/no/such/scout.db' }), /\/no\/such\/scout\.db.*just pack/s)
})

test('unknown id says so', () => {
  assert.throws(() => findPitch('ffffffff', { dbPath: '/nope', fixturePath }), /no pitch with id ffffffff/)
})

test('packaging and evidence are parsed from JSON text', () => {
  const p = findPitch(FULL, { dbPath: '/nope', fixturePath })
  assert.equal(p.packaging.title, 'I Gave an Agent One Page. It Built a Timer.')
  assert.deepEqual(p.axes, ['useful'])
  assert.equal(p.whyNow, 'Sample pitch for tests and the sample project. Not a real pitch.')
  assert.equal(p.effortDays, 1)
})

test('a quote in the prefix cannot break the query', () => {
  let seen
  const exec = (cmd, args) => { seen = { cmd, args }; return '[]' }
  assert.throws(() => findPitch("abc'def", { dbPath: '/tmp', exec, exists: () => true }), /no pitch/)
  assert.equal(seen.cmd, 'sqlite3')
  assert.ok(seen.args.includes('-readonly'))
  assert.match(seen.args.at(-1), /'abc''def'/)
})

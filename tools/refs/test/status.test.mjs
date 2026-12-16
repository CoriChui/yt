import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { flowWarning, statusLines, statusOf } from '../lib/status.mjs'

const A = 'aaaaaaaaaaa'
const B = 'bbbbbbbbbbb'

function world() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-status-'))
  const root = path.join(base, 'video')
  fs.mkdirSync(path.join(root, 'refs'), { recursive: true })
  const config = { paths: { outputBase: path.join(base, 'out') } }
  const lib = (id) => { const d = path.join(base, 'out', '_study', id, 'refs'); fs.mkdirSync(d, { recursive: true }); return d }
  const study = (name, v) => fs.writeFileSync(path.join(root, 'refs', name), JSON.stringify(v))
  return { base, root, config, lib, study }
}

test('a set.json with no schema_version shows in hand_made', () => {
  const w = world()
  w.study('set.json', { proven: [{ id: A }], trending: [], controls: [] })
  const s = statusOf({ root: w.root, config: w.config })
  assert.deepEqual(s.hand_made, [path.join(w.root, 'refs', 'set.json')])
  assert.equal(s.set.proven, 1)
  assert.match(statusLines(s).join('\n'), /hand made/)
})

test('a coded field at v 1 against rubric v 2 is listed stale', () => {
  const w = world()
  w.study('set.json', { schema_version: 1, proven: [{ id: A }], trending: [], controls: [] })
  const d = w.lib(A)
  fs.writeFileSync(path.join(d, 'snapshot.json'), JSON.stringify({ schema_version: 1 }))
  fs.writeFileSync(path.join(d, 'transcript.json'), JSON.stringify({ schema_version: 1, source: 'captions' }))
  fs.writeFileSync(path.join(d, 'coded.json'), JSON.stringify({ schema_version: 1, fields: { hook_family: { value: 'x', v: 0 } } }))
  const s = statusOf({ root: w.root, config: w.config })
  assert.equal(s.fetched, 1)
  assert.equal(s.coded, 1)
  assert.deepEqual(s.transcripts, { captions: 1 })
  assert.ok(s.stale[0].fields.includes('hook_family'))
})

test('flowWarning is null without refs/', () => {
  const w = world()
  fs.rmSync(path.join(w.root, 'refs'), { recursive: true })
  assert.equal(flowWarning(w.root, w.config), null)
})

test('flowWarning counts fetched and deep, and names a report older than the set', () => {
  const w = world()
  const ids = Array.from({ length: 20 }, (_, i) => `id${String(i).padStart(9, '0')}`)
  w.study('set.json', { schema_version: 1, proven: ids.map((id) => ({ id })), trending: [], controls: [] })
  ids.slice(0, 18).forEach((id) => fs.writeFileSync(path.join(w.lib(id), 'snapshot.json'), JSON.stringify({ schema_version: 1 })))
  assert.equal(flowWarning(w.root, w.config), 'refs: 18 fetched, 0 deep-read')
  w.study('report.json', { schema_version: 1 })
  const old = new Date(Date.now() - 3600_000)
  fs.utimesSync(path.join(w.root, 'refs', 'report.json'), old, old)
  assert.equal(flowWarning(w.root, w.config), 'refs: 18 fetched, 0 deep-read, report older than the set')
})

test('flowWarning never throws on a broken file', () => {
  const w = world()
  fs.writeFileSync(path.join(w.root, 'refs', 'set.json'), '{bad')
  assert.doesNotThrow(() => flowWarning(w.root, w.config))
})

test('flowWarning adds "queries changed since the set" only when the front doors differ', async () => {
  const { buildQueries } = await import('../lib/inputs.mjs')
  const { writeRecord } = await import('../lib/records.mjs')
  const w = world()
  const config = { ...w.config, channel: { id: 'c' }, pitch: { id: 1 } }
  const doors = (q) => ({ readPitch: () => ({ packaging: JSON.stringify({ query: q }) }), readIdea: () => [] })
  writeRecord(path.join(w.root, 'refs', 'queries.json'), buildQueries({ root: w.root, config, owner: ['mine'], ...doors('snake ai') }))
  assert.equal(flowWarning(w.root, config, doors('snake ai')), 'refs: 0 fetched, 0 deep-read')
  assert.match(flowWarning(w.root, config, doors('other idea')), /, queries changed since the set$/)
  const broken = { readPitch: () => { throw new Error('no db') }, readIdea: () => [] }
  let line
  assert.doesNotThrow(() => { line = flowWarning(w.root, config, broken) })
  assert.equal(line, 'refs: 0 fetched, 0 deep-read')
})

test('flowWarning: queries the finder added do not count as a change', async () => {
  const { buildQueries, queriesHash } = await import('../lib/inputs.mjs')
  const { writeRecord } = await import('../lib/records.mjs')
  const w = world()
  const config = { ...w.config, channel: { id: 'c' }, pitch: { id: 1 } }
  const doors = (q) => ({ readPitch: () => ({ packaging: JSON.stringify({ query: q }) }), readIdea: () => [] })
  const built = buildQueries({ root: w.root, config, owner: ['mine'], ...doors('snake ai') })
  const queries = [...built.queries, { q: 'finder extra query', from: 'finder' }]
  writeRecord(path.join(w.root, 'refs', 'queries.json'), { ...built, queries, hash: queriesHash(queries, 'long') })
  assert.equal(flowWarning(w.root, config, doors('snake ai')), 'refs: 0 fetched, 0 deep-read')
  assert.match(flowWarning(w.root, config, doors('other idea')), /, queries changed since the set$/)
})

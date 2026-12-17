import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildQueries, readIdeaSearches, readLaneFromChannel, yamlList } from '../lib/inputs.mjs'
import { readRecord, writeRecord } from '../lib/records.mjs'

const fx = (f) => path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', f)
const pitch = JSON.parse(fs.readFileSync(fx('pitch.json'), 'utf8'))
const lane = JSON.parse(fs.readFileSync(fx('sweep-queries.json'), 'utf8'))
const config = { channel: { id: 'agent-devlog' }, pitch: { id: 'pitch-1' } }
const deps = { readPitch: () => pitch, readIdea: () => ['google snake', 'AI Plays Snake'], readLane: () => lane }

test('pitch then idea, duplicates dropped', () => {
  const d = buildQueries({ root: '/x', config, ...deps })
  assert.deepEqual(d.queries, [{ q: 'ai plays snake', from: 'pitch' }, { q: 'google snake', from: 'idea' }])
  assert.equal(d.format, 'long')
  assert.equal(d.channel, 'agent-devlog')
})

test('owner goes first and wins the duplicate', () => {
  const d = buildQueries({ root: '/x', config, owner: ['x', 'AI plays   snake'], ...deps })
  assert.deepEqual(d.queries.map((q) => [q.q, q.from]), [['x', 'owner'], ['AI plays snake', 'owner'], ['google snake', 'idea']])
})

test('lane appends after idea, folds against earlier, and carries a notes line', () => {
  const d = buildQueries({ root: '/x', config, lane: true, ...deps })
  assert.deepEqual(d.queries.map((q) => q.q), ['ai plays snake', 'google snake', 'i built a game', 'from scratch'])
  assert.equal(d.queries[2].from, 'lane')
  assert.match(d.notes[0], /Themes this week/)
  assert.ok(!('notes' in JSON.parse(JSON.stringify(d))))
})

test('hash is stable when only the order changes, and changes with format', () => {
  const a = buildQueries({ root: '/x', config: { channel: { id: 'c' } }, owner: ['a', 'b'], ...deps })
  const b = buildQueries({ root: '/x', config: { channel: { id: 'c' } }, owner: ['b', 'a'], ...deps })
  const s = buildQueries({ root: '/x', config: { channel: { id: 'c' } }, owner: ['a', 'b'], format: 'shorts', ...deps })
  assert.equal(a.hash, b.hash)
  assert.match(a.hash, /^[0-9a-f]{12}$/)
  assert.notEqual(a.hash, s.hash)
})

test('no pitch id means no pitch or idea door and no read', () => {
  const boom = () => { throw new Error('must not be called') }
  const d = buildQueries({ root: '/x', config: { channel: { id: 'c' } }, owner: ['a'], readPitch: boom, readIdea: boom, readLane: boom })
  assert.deepEqual(d.queries, [{ q: 'a', from: 'owner' }])
})

test('empty throws', () => {
  assert.throws(() => buildQueries({ root: '/x', config: { channel: { id: 'c' } }, ...deps }), /no queries: give --query, --lane, or run in a video folder with a pitch/)
})

test('doc round-trips through writeRecord', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-inputs-'))
  const file = path.join(dir, 'queries.json')
  const d = buildQueries({ root: '/x', config, ...deps })
  writeRecord(file, d)
  assert.deepEqual(readRecord(file), d)
})

test('yamlList reads a block list with comments and quotes, stops at the next key', () => {
  assert.deepEqual(yamlList(fs.readFileSync(fx('sources.yaml'), 'utf8'), 'sweepQueries'), ['i made a game in', 'quoted one', 'single: quoted', 'i built my own'])
  assert.deepEqual(yamlList('a: 1\n', 'sweepQueries'), [])
})

test('readLaneFromChannel reads the real agent-devlog sources.yaml', () => {
  const q = readLaneFromChannel({ config })
  assert.ok(q.length > 5 && q.includes('i built a game'))
})

test('readIdeaSearches reads evidence.json beside the report; none gives []', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-idea-'))
  fs.writeFileSync(path.join(dir, 'report.md'), '')
  assert.deepEqual(readIdeaSearches({ root: dir, config: { idea: { report: path.join(dir, 'report.md') } } }), [])
  fs.writeFileSync(path.join(dir, 'evidence.json'), JSON.stringify({ idea: { searches: ['a', 'b'] } }))
  assert.deepEqual(readIdeaSearches({ root: dir, config: { idea: { report: path.join(dir, 'report.md') } } }), ['a', 'b'])
  assert.deepEqual(readIdeaSearches({ root: dir, config: {} }), [])
})

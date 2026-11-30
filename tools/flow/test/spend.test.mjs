import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { projectSlug, userFolder } from '../../tokens/tokens.mjs'
import { minus, overCap, runSpent, spent, transcriptsOf, windowUsage } from '../lib/spend.mjs'
import { folder } from './lib/folder.mjs'

const T = (min) => Date.parse('2026-06-01T00:00:00Z') + min * 60e3
const iso = (min) => new Date(T(min)).toISOString()
const line = (id, min, output = 10) => JSON.stringify({ type: 'assistant', timestamp: iso(min), message: { id, usage: { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: output } } })
const log = (file, ...rows) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, rows.join('\n') + '\n')
  return file
}
const run = (a, b, more = {}) => ({ stage: 'brief', start: iso(a), end: b === null ? null : iso(b), ok: true, spent: 0, ...more })

test('a window counts a message once over all files, and nothing outside it', (t) => {
  const f = folder(t)
  const a = log(join(f.base, 'a.jsonl'), line('m1', -1), line('m2', 1), line('m2', 1), 'not json "usage"', line('m3', 9))
  const b = log(join(f.base, 'b.jsonl'), line('m2', 1), line('m4', 2))
  assert.equal(windowUsage([a, b], [[T(0), T(5)]]), 100)
  assert.equal(windowUsage([a, b, join(f.base, 'gone.jsonl')], []), 0)
})

test('a message written in two lines with a growing count is counted by its last line', (t) => {
  const f = folder(t)
  const a = log(join(f.base, 'a.jsonl'), line('m1', 1, 1), line('m1', 2, 10))
  assert.equal(windowUsage([a], [[T(0), T(5)]]), 50)
})

test('minus leaves the parts no other window covers', () => {
  assert.deepEqual(minus([0, 10], [[2, 4], [8, 20]]), [[0, 2], [4, 8]])
  assert.deepEqual(minus([0, 10], [[-5, 15]]), [])
})

test('two runs at once count a message once', (t) => {
  const f = folder(t)
  const files = [log(join(f.base, 'a.jsonl'), line('m1', 1), line('m2', 3), line('m3', 6))]
  const a = run(0, 4), b = run(2, 8)
  const state = { runs: [a, b] }
  a.spent = runSpent({ run: a, state: { runs: [a, { ...b, end: null }] }, files })
  b.spent = runSpent({ run: b, state, files })
  assert.deepEqual([a.spent, b.spent], [100, 50])
})

test('spent adds the stored runs and the open one, since a time', (t) => {
  const f = folder(t)
  const files = [log(join(f.base, 'a.jsonl'), line('m1', 1), line('m2', 12), line('m3', 25))]
  const state = { runs: [run(0, 4, { spent: 50 }), run(10, null)] }
  assert.equal(spent({ root: f.root, state, files, now: T(30) }), 150)
  assert.equal(spent({ root: f.root, state, files, now: T(30), since: T(20) }), 50)
})

test('a run open for more than 12 hours was forgotten and counts nothing after them', (t) => {
  const f = folder(t)
  const files = [log(join(f.base, 'a.jsonl'), line('m1', 1), line('m2', 13 * 60))]
  assert.equal(spent({ root: f.root, state: { runs: [run(0, null)] }, files, now: T(14 * 60) }), 50)
})

test('the transcripts are those of the folder and of the sessions tied to it, with their helpers', (t) => {
  const f = folder(t)
  const projects = join(userFolder(f.base), 'projects')
  const own = log(join(projects, projectSlug(f.root), 'one.jsonl'), line('m1', 1))
  const tied = log(join(projects, '-parent', 'two.jsonl'), line('m2', 1))
  const helper = log(join(projects, '-parent', 'two', 'subagents', 'agent-x.jsonl'), line('m3', 1))
  const other = log(join(projects, '-parent', 'three.jsonl'), line('m4', 1))
  const ties = join(f.base, 'ties')
  log(join(ties, 'two.json'), JSON.stringify({ root: f.root }))
  log(join(ties, 'three.json'), JSON.stringify({ root: '/elsewhere' }))
  log(join(ties, 'bad.json'), '{')
  const got = transcriptsOf(f.root, { home: f.base, env: { YT_SESSIONS: ties } })
  assert.deepEqual(got.sort(), [own, tied, helper].sort())
  assert.ok(transcriptsOf(f.root, { home: f.base, env: { YT_SESSIONS: ties }, session: 'three' }).includes(other))
})

test('a cap of 10 stops with the number in the sentence', () => {
  const flow = { cap: { between: 10, video: 100 } }
  assert.equal(overCap(flow, { between: 9, video: 9 }), null)
  assert.match(overCap(flow, { between: 12, video: 12 }), /spent 12 .*cap of 10 /)
  assert.match(overCap(flow, { between: 0, video: 100 }), /on this video, over its cap of 100\./)
})

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { acceptBaseline, appendHistory, readBaseline, readHistory } from '../lib/history.mjs'
import { compareRuns, runResult } from '../lib/pipeline.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-hist-'))

test('accept appends its why and the next compare uses the new baseline', () => {
  const dir = tmp()
  const snap = path.join(dir, 'ep1')
  const historyFile = path.join(dir, 'history.jsonl')
  const a = runResult({ steps: [{ name: 'lint', ok: true, lines: ['a'] }] })
  const b = runResult({ steps: [{ name: 'lint', ok: true, lines: ['b'] }] })
  fs.mkdirSync(path.join(snap, 'runs', 'r1'), { recursive: true })
  fs.mkdirSync(path.join(snap, 'runs', 'r2'), { recursive: true })
  fs.writeFileSync(path.join(snap, 'runs', 'r1', 'result.json'), JSON.stringify(a))
  fs.writeFileSync(path.join(snap, 'runs', 'r2', 'result.json'), JSON.stringify(b))
  assert.equal(readBaseline(snap), null)
  acceptBaseline({ snapshotDir: snap, resultFile: path.join(snap, 'runs', 'r1', 'result.json'), why: 'first', historyFile, name: 'ep1' })
  assert.equal(compareRuns(readBaseline(snap), b).length, 1)
  acceptBaseline({ snapshotDir: snap, resultFile: path.join(snap, 'runs', 'r2', 'result.json'), why: 'the lint line changed on purpose', historyFile, name: 'ep1' })
  assert.deepEqual(compareRuns(readBaseline(snap), b), [])
  const rows = readHistory(historyFile)
  assert.deepEqual(rows.map((r) => [r.type, r.why]), [['accept', 'first'], ['accept', 'the lint line changed on purpose']])
})

test('accept refuses an empty reason and leaves the baseline alone', () => {
  const dir = tmp()
  const f = path.join(dir, 'r.json')
  fs.writeFileSync(f, '{}')
  assert.throws(() => acceptBaseline({ snapshotDir: path.join(dir, 's'), resultFile: f, why: '  ', historyFile: path.join(dir, 'h.jsonl'), name: 'ep1' }), /reason/)
  assert.ok(!fs.existsSync(path.join(dir, 's')))
})

test('readHistory skips a blank or half-written line and returns nothing for a missing file', () => {
  const dir = tmp()
  const f = path.join(dir, 'h.jsonl')
  assert.deepEqual(readHistory(f), [])
  appendHistory(f, { type: 'pipeline', n: 1 })
  fs.appendFileSync(f, '\n{"type":"acc')
  assert.deepEqual(readHistory(f).map((r) => r.n), [1])
})

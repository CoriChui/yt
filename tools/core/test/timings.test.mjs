import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { logRun, readStepStats, errorsByRule, recordMotionRun, stepStatsFile, timingsDir, timingsFile, whyOf, writeStepStats } from '../lib/timings.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-timings-'))
const config = { paths: { output: '/o/video', outputBase: '/o' } }

test('the timings folder is the video output build folder, YT_TIMINGS_DIR wins', () => {
  assert.equal(timingsDir(config, {}), path.join('/o/video', 'build'))
  assert.equal(timingsFile(config, {}), path.join('/o/video', 'build', 'timings.jsonl'))
  assert.equal(timingsDir(config, { YT_TIMINGS_DIR: '/x' }), '/x')
  assert.equal(timingsDir({ paths: { outputBase: '/o' } }, {}), path.join('/o', 'build'))
})

test('logRun appends one JSON line with the kind, the time and the reason', () => {
  const file = path.join(tmp(), 'sub', 'timings.jsonl')
  logRun('motion', { at: '2026-11-10T10:00:00.000Z', sec: 2 }, file, { YT_WHY: 'owner note' })
  logRun('build', { sec: 1 }, file, {})
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.equal(rows.length, 2)
  assert.deepEqual([rows[0].kind, rows[0].at, rows[0].sec, rows[0].why], ['motion', '2026-11-10T10:00:00.000Z', 2, 'owner note'])
  assert.equal(rows[1].why, undefined)
  assert.ok(rows[1].at)
})

test('logRun never throws', () => {
  assert.doesNotThrow(() => logRun('build', {}, '/proc/nope/x/timings.jsonl', {}))
})

test('--why on the command line is the reason of the run', () => {
  assert.equal(whyOf(['node', 'x', 'build', '--why', 'zooms'], {}), 'zooms')
  assert.equal(whyOf(['node', 'x'], { YT_WHY: 'from parent' }), 'from parent')
  assert.equal(whyOf(['node', 'x'], {}), null)
})

test('a step hands its sub-timings to the build through the side file', () => {
  const f = path.join(tmp(), 's.json')
  assert.equal(stepStatsFile({}), null)
  assert.equal(stepStatsFile({ YT_STEP_STATS: f }), f)
  writeStepStats({ motion: { sec: 1 } }, { YT_STEP_STATS: f })
  writeStepStats({ qa: { errors: 2 } }, { YT_STEP_STATS: f })
  assert.deepEqual(readStepStats(f), { motion: { sec: 1 }, qa: { errors: 2 } })
  assert.equal(readStepStats('/nope'), null)
})

test('a motion run goes to the side file when a build started it, else to timings.jsonl', () => {
  const dir = tmp()
  const cfg = { paths: { output: path.join(dir, 'out') } }
  const detail = { profile: 'draft', sec: 2, shots: [{ name: 'a', sec: 2, cached: false }] }
  recordMotionRun(detail, { config: cfg, at: '2026-11-10T10:00:00.000Z', env: {} })
  const row = JSON.parse(fs.readFileSync(path.join(dir, 'out', 'build', 'timings.jsonl'), 'utf8'))
  assert.deepEqual([row.kind, row.at, row.shots[0].name], ['motion', '2026-11-10T10:00:00.000Z', 'a'])
  const side = path.join(dir, 's.json')
  recordMotionRun(detail, { config: cfg, at: 'x', env: { YT_STEP_STATS: side } })
  assert.equal(readStepStats(side).motion.shots[0].name, 'a')
  assert.equal(fs.readFileSync(path.join(dir, 'out', 'build', 'timings.jsonl'), 'utf8').trim().split('\n').length, 1)
})

test('a motion run with no shots is not logged', () => {
  const dir = tmp()
  recordMotionRun({ shots: [] }, { config: { paths: { output: dir } }, at: 'x', env: {} })
  assert.equal(fs.existsSync(path.join(dir, 'build')), false)
})

test('QA error flags are counted by rule for the stats', () => {
  const flags = [{ rule: 'a', severity: 'error' }, { rule: 'a', severity: 'error' }, { rule: 'b', severity: 'warn' }, { rule: 'c', severity: 'error' }]
  assert.deepEqual(errorsByRule(flags), { a: 2, c: 1 })
})

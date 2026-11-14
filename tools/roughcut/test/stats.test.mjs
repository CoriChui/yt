import assert from 'node:assert/strict'
import test from 'node:test'

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { computeStats, formatStats, main } from '../stats.mjs'

const lines = [
  { at: '2026-11-09T10:00:00Z', cut: 'ep1-cut', ok: true, total: 100, why: 'owner note: zooms', steps: [{ name: 'focus', ok: true, sec: 60, detail: { motion: { shots: [{ name: 'a', sec: 20, cached: false, why: ['props'] }, { name: 'b', sec: 0, cached: true }] } } }, { name: 'qa', ok: true, sec: 40 }] },
  { at: '2026-11-09T10:03:00Z', cut: 'ep1-cut', ok: false, total: 50, steps: [{ name: 'focus', ok: true, sec: 10 }, { name: 'qa', ok: false, sec: 40, detail: { qa: { rules: { 'caption-overlap': 3, 'camera-move': 1 } } } }] },
  { at: '2026-11-09T10:10:00Z', kind: 'motion', profile: 'draft', parallel: 3, concurrency: 5, sec: 30, shots: [{ name: 'a', sec: 25, frames: 300, cached: false, why: ['code'] }] },
  { at: '2026-11-09T11:00:00Z', kind: 'beat', beats: [24], ok: true, total: 20, stages: { plan: 4, qa: 5, stills: 10 } },
  { at: '2026-11-08T10:00:00Z', cut: 'ep1-cut', ok: true, total: 1, steps: [] },
]

test('stats count builds, failures by step and rule, medians, slow shots, idle gaps and reasons', () => {
  const st = computeStats(lines, { since: '2026-11-09T09:00Z' })
  assert.equal(st.runs, 4, 'the line before --since is left out')
  assert.equal(st.builds.count, 2)
  assert.deepEqual(st.builds.failedAtStep, { qa: 1 })
  assert.equal(st.steps.focus.median, 35)
  assert.equal(st.steps.qa.max, 40)
  assert.equal(st.slowestShots[0].name, 'a')
  assert.equal(st.slowestShots[0].renders, 2)
  assert.deepEqual(st.slowestShots[0].why, { props: 1, code: 1 })
  assert.equal(st.rules[0].rule, 'caption-overlap')
  assert.equal(st.idleGaps.length, 1)
  assert.ok(st.idleGaps[0].minutes > 40)
  assert.equal(st.why.find((w) => w.why === 'owner note: zooms').runs, 1)
  assert.equal(st.beatLoops.stages.plan.median, 4)
  assert.match(formatStats(st), /slowest shots/)
})

test('the idle gap limit is a number of minutes, 10 by default', () => {
  assert.equal(computeStats(lines, { since: '2026-11-09T09:00Z', idleMin: 120 }).idleGaps.length, 0)
  assert.match(formatStats(computeStats(lines, { since: '2026-11-09T09:00Z' })), /idle gaps between runs over 10 min/)
})

test('a motion run with no shots, and a line with no steps, do not break the stats', () => {
  const st = computeStats([{ at: '2026-11-10T10:00:00Z', kind: 'motion', sec: 1 }, { at: '2026-11-10T10:01:00Z', ok: true, total: 1 }])
  assert.equal(st.runs, 2)
  assert.deepEqual(st.slowestShots, [])
})

test('yt stats reads the timings file of the video folder, and says what to do when there is none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-stats-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'demo', title: 'Demo', pitch: { id: 'abcdef12' } }))
  const env = { YT_TIMINGS_DIR: path.join(dir, 'build') }
  assert.throws(() => main([], { cwd: dir, env, log: () => {} }), /no timings yet/)
  fs.mkdirSync(env.YT_TIMINGS_DIR)
  fs.writeFileSync(path.join(env.YT_TIMINGS_DIR, 'timings.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n')
  const out = []
  main(['--since', '2026-11-09T09:00Z'], { cwd: dir, env, log: t => out.push(t) })
  assert.match(out[0], /yt stats since 2026-11-09T09:00Z: 4 runs/)
  main(['--json', '--idle', '5'], { cwd: dir, env, log: t => out.push(t) })
  assert.equal(JSON.parse(out[1]).idleMin, 5)
  assert.throws(() => main([], { cwd: os.tmpdir(), env: {}, log: () => {} }), /video folder/)
})

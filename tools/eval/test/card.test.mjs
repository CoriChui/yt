import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { cardRow, formatCards, gateRounds, workingHours } from '../lib/card.mjs'

const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval.mjs')
const NOW = new Date('2026-11-18T12:00:00Z')
const build = (at, names) => ({ kind: 'build', at, ok: true, steps: names.map((name) => ({ name, ok: true })) })

test('workingHours drops gaps over 30 minutes', () => {
  const t = ['2026-11-18T10:00:00Z', '2026-11-18T10:20:00Z', '2026-11-18T12:00:00Z', '2026-11-18T12:10:00Z']
  assert.equal(workingHours(t), 0.5)
  assert.equal(workingHours([...t].reverse()), 0.5)
  assert.equal(workingHours(['2026-11-18T10:00:00Z', '2026-11-18T10:30:00Z']), 0.5)
  assert.equal(workingHours([]), 0)
  assert.equal(workingHours(['2026-11-18T10:00:00Z']), 0)
  assert.equal(workingHours(['not a date', '2026-11-18T10:00:00Z', '2026-11-18T10:06:00Z']), 0.1)
})

test('gate rounds count only builds whose qa step ran', () => {
  const rows = [
    build('2026-11-10T10:00:00Z', ['lint', 'qa']),
    build('2026-11-10T11:00:00Z', ['lint']),
    { kind: 'motion', at: '2026-11-10T11:30:00Z' },
    build('2026-11-11T10:00:00Z', ['lint', 'qa']),
    build('2026-11-12T10:00:00Z', ['qa']),
  ]
  assert.equal(gateRounds(rows), 3)
  assert.equal(gateRounds(rows, '2026-11-11T23:00:00Z'), 2)
  assert.equal(gateRounds([]), 0)
})

test('a missing source gives null with a reason and the row is still written', () => {
  const row = cardRow({ video: 'ep1', channel: 'agent-devlog', now: NOW })
  assert.equal(row.video, 'ep1')
  for (const k of ['glitches', 'gateRounds', 'criticRounds', 'tokens', 'hours', 'forecast', 'views48h']) {
    assert.equal(row[k], null, k)
    assert.match(row.why[k], /\S/, k)
  }
  assert.deepEqual(row.eval, { pipeline: null, agentsRun: null })
  assert.match(row.why['eval.pipeline'], /\S/)
  assert.match(row.why['eval.agentsRun'], /\S/)
  assert.doesNotThrow(() => JSON.stringify(row))
})

test('an empty glitch file is a count of 0, not null; empty timings are null', () => {
  const row = cardRow({ video: 'v', channel: 'c', now: NOW, glitches: [], timings: [] })
  assert.deepEqual(row.glitches, { n: 0, list: [] })
  assert.equal(row.gateRounds, null)
  assert.match(row.why.gateRounds, /qa/)
})

test('the row carries the channel id and fills every field it has a record for', () => {
  const row = cardRow({
    video: 'ep1', channel: 'story', now: NOW,
    glitches: [{ time: '1:02.5', what: 'box', rule: 'box-on-text' }],
    timings: [build('2026-11-10T10:00:00Z', ['qa'])],
    rounds: [{ round: 1, total: 60 }, { round: 2, total: 75 }, { round: 3, total: 81 }],
    tokens: { weighted: 1234, messages: 10 },
    times: ['2026-11-18T10:00:00Z', '2026-11-18T10:30:00Z'],
    forecast: { total: 72, outlook: 'good', at: '2026-11-01' },
    views48h: 900,
    history: [
      { at: '2026-11-17T10:00:00Z', type: 'pipeline', name: 'ep1', exit: 0 },
      { at: '2026-11-17T11:00:00Z', type: 'pipeline', name: 'ep1', exit: 1 },
      { at: '2026-11-17T12:00:00Z', type: 'agents', run: '2026-11-17-1', cases: [] },
    ],
  })
  assert.equal(row.channel, 'story')
  assert.equal(row.glitches.n, 1)
  assert.equal(row.gateRounds, 1)
  assert.deepEqual(row.criticRounds, { n: 3, first: 60, last: 81 })
  assert.equal(row.tokens, 1234)
  assert.equal(row.hours, 0.5)
  assert.equal(row.views48h, 900)
  assert.deepEqual(row.eval, { pipeline: { at: '2026-11-17T11:00:00Z', name: 'ep1', exit: 1 }, agentsRun: '2026-11-17-1' })
  assert.deepEqual(row.why, {})
})

test('formatCards gives one line per video, glitches first', () => {
  const rows = [
    cardRow({ video: 'a', channel: 'c', now: NOW, glitches: [{ time: '0:01.0', what: 'w' }] }),
    cardRow({ video: 'b', channel: 'c', now: NOW }),
  ]
  const lines = formatCards(rows).split('\n')
  assert.equal(lines.length, 2)
  assert.match(lines[0], /^a .*glitches 1/)
  assert.match(lines[1], /^b .*glitches n\/a/)
  assert.equal(formatCards([]), 'no scorecard rows yet')
})

const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-card-'))
function video(dir) {
  fs.mkdirSync(path.join(dir, 'v'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'v', 'video.json'), JSON.stringify({ slug: 'v', title: 'v', pitch: { id: 'p' }, paths: { outputBase: path.join(dir, 'base') } }))
  return path.join(dir, 'v')
}
const run = (cwd, args, env = {}) => spawnSync(process.execPath, [entry, ...args], { cwd, encoding: 'utf8', env: { ...process.env, HOME: cwd, YT_PROJECT: '', ...env } })

test('card <folder> appends a row to the channel scorecard and card alone prints it back', () => {
  const dir = home()
  const v = video(dir)
  const r = run(dir, ['card', v])
  assert.equal(r.status, 0, r.stderr)
  const file = path.join(dir, 'Movies', 'yt', 'channels', 'agent-devlog', 'scorecard.jsonl')
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].video, 'v')
  assert.equal(rows[0].channel, 'agent-devlog')
  assert.equal(rows[0].glitches, null)
  const list = run(dir, ['card'], { YT_PROJECT: v })
  assert.equal(list.status, 0, list.stderr)
  assert.match(list.stdout, /^v /m)
})

test('card refuses a folder with no video.json in one line', () => {
  const dir = home()
  const r = run(dir, ['card', dir])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt eval: /)
  assert.equal(r.stderr.trim().split('\n').length, 1)
})

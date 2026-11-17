import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { WEIGHTS, checkRound, compareRounds, formatComparison, rubricTotal, storedRound } from '../lib/rounds.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixture = (n) => JSON.parse(fs.readFileSync(path.join(here, 'fixtures', `round-${n}.json`), 'utf8'))
const yt = path.join(here, '..', '..', 'yt', 'yt.mjs')
const labels = ['Hook', 'The timer counts down', 'Title card']

test('the weights are the rubric table and add to 100', () => {
  const rubric = fs.readFileSync(path.join(FOUNDATION_ROOT, 'skills', 'story-principles', 'rubric.md'), 'utf8')
  const rows = [...rubric.matchAll(/^\| [^|]+ \| (\d+) \|/gm)].map((m) => Number(m[1]))
  assert.deepEqual(rows, Object.values(WEIGHTS))
  assert.equal(rows.reduce((a, b) => a + b, 0), 100)
})

test('the template version in the file matches what the example round uses', () => {
  const t = fs.readFileSync(path.join(FOUNDATION_ROOT, 'skills', 'story-principles', 'cold-viewer.md'), 'utf8')
  assert.match(t, /^Template version: 2$/m)
  assert.match(t, /"template": 2/)
  for (const id of ['R6', 'R40', 'R149', 'R2']) assert.match(t, new RegExp(`\\(${id}\\)`))
})

test('rubricTotal is score x weight / 10', () => {
  assert.equal(rubricTotal(Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, 10]))), 100)
  assert.equal(rubricTotal(Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, 0]))), 0)
  assert.equal(rubricTotal(fixture(1).dimensions), 56.2)
})

test('a good round has no problems; the cut labels are checked', () => {
  assert.deepEqual(checkRound(fixture(1), { cutLabels: labels, templateVersion: 1 }), { problems: [], warnings: [] })
  const r = checkRound(fixture(1), { cutLabels: ['Hook', 'Other'] })
  assert.ok(r.problems.some((p) => /"Title card" is not in cut.json/.test(p)))
  assert.ok(r.warnings.some((w) => /no score for "Other"/.test(w)))
})

test('bad scores, bad times, a missing field and a repeated label are named', () => {
  const bad = fixture(1)
  bad.beats[0].score = 11
  bad.beats[1].time = '1:5'
  delete bad.leaves
  const p = checkRound(bad).problems.join('\n')
  assert.match(p, /score must be <= 10/)
  assert.match(p, /time must match pattern/)
  assert.match(p, /leaves/)
  const twice = fixture(1)
  twice.beats[1].label = 'Hook'
  assert.match(checkRound(twice).problems[0], /twice/)
  const extra = fixture(1)
  extra.dimensions.luck = 3
  assert.match(checkRound(extra).problems.join(), /luck/)
})

test('a template version that differs from the file is a warning, not a stop', () => {
  const r = fixture(1)
  r.template = 2
  const c = checkRound(r, { templateVersion: 1 })
  assert.deepEqual(c.problems, [])
  assert.match(c.warnings[0], /template 2/)
})

test('compare matches beats by label, so a beat that moved keeps its history', () => {
  const a = storedRound(fixture(1), { n: 1, date: '2026-11-11', cut: 'aaaa1111' })
  const b = storedRound(fixture(2), { n: 2, date: '2026-11-11', cut: 'bbbb2222' })
  b.beats = [b.beats[2], b.beats[0], b.beats[1]].map((x, i) => ({ ...x, n: i + 1 }))
  const c = compareRounds(a, b)
  assert.deepEqual(c.up.map((x) => [x.label, x.from, x.score]), [['Hook', 5, 7]])
  assert.deepEqual(c.down.map((x) => [x.label, x.from, x.score]), [['The timer counts down', 7, 6]])
  assert.deepEqual(c.same.map((x) => x.label), ['Title card'])
  assert.deepEqual(c.newLeaves.map((l) => l.beat), ['The timer counts down'])
  assert.deepEqual(c.goneLeaves, [])
  assert.equal(c.totalFrom, 56.2)
  assert.ok(c.totalTo > c.totalFrom)
})

test('compare names added and removed beats and a leave point that went away', () => {
  const a = storedRound(fixture(2), { n: 1, date: 'd', cut: 'x' })
  const b = storedRound(fixture(1), { n: 2, date: 'd', cut: 'x' })
  b.beats = b.beats.slice(0, 2)
  b.beats.push({ n: 3, label: 'Close', time: '0:05.0', score: 8, why: 'ends on the timer' })
  b.leaves = []
  const c = compareRounds(a, b)
  assert.deepEqual(c.added.map((x) => x.label), ['Close'])
  assert.deepEqual(c.removed.map((x) => x.label), ['Title card'])
  assert.equal(c.goneLeaves.length, 2)
  const text = formatComparison(c)
  assert.match(text, /new beat 0:05.0 "Close"/)
  assert.match(text, /gone beat "Title card"/)
  assert.match(text, /the cut is the same as in the last round/)
})

function folder() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-critic-'))
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'Critic try', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: path.join(root, 'out') } }))
  fs.writeFileSync(path.join(root, 'cut.json'), JSON.stringify({ name: 'c', fps: 30, width: 1920, height: 1080, media: {}, beats: labels.map((label) => ({ label, placeholder: 2 })) }))
  return root
}
const run = (root, args) => spawnSync('node', [yt, 'critic', ...args], { cwd: root, encoding: 'utf8' })
const f = (n) => path.join(here, 'fixtures', `round-${n}.json`)

test('yt critic add stores rounds in critic/rounds.jsonl and prints the comparison with the last', () => {
  const root = folder()
  let r = run(root, ['add', f(1)])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /stored round 1/)
  assert.match(r.stdout, /No earlier round/)
  r = run(root, ['add', f(2)])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /round 2 against round 1: total 56.2 to /)
  assert.match(r.stdout, /up {3}0:00.0 beat 1 "Hook": 5 to 7/)
  assert.match(r.stdout, /down 0:01.0 beat 2 "The timer counts down": 7 to 6/)
  assert.match(r.stdout, /new leave point 0:03.0 in "The timer counts down"/)
  const rows = fs.readFileSync(path.join(root, 'critic', 'rounds.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  assert.deepEqual(rows.map((x) => x.round), [1, 2])
  assert.equal(rows[0].total, 56.2)
  assert.match(rows[0].cut, /^[0-9a-f]{8}$/)
  assert.match(run(root, ['list']).stdout, /round 2 .*5 beats|round 2 .*3 beats/)
  assert.match(run(root, ['compare', '1']).stdout, /No earlier round/)
  assert.match(run(root, ['compare']).stdout, /round 2 against round 1/)
})

test('yt critic add stops on a bad round and stores nothing; check never stores', () => {
  const root = folder()
  const bad = path.join(root, 'bad.json')
  const round = fixture(1)
  round.beats[0].label = 'Nope'
  fs.writeFileSync(bad, JSON.stringify(round))
  const r = run(root, ['add', bad])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /"Nope" is not in cut.json/)
  assert.equal(fs.existsSync(path.join(root, 'critic')), false)
  const c = run(root, ['check', f(1)])
  assert.equal(c.status, 0, c.stderr)
  assert.match(c.stdout, /Nothing stored/)
  assert.equal(fs.existsSync(path.join(root, 'critic')), false)
})

test('yt critic outside a video folder, and compare with no rounds, fail plainly', () => {
  const r = spawnSync('node', [yt, 'critic', 'list'], { cwd: os.tmpdir(), encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /video folder/)
  assert.match(run(folder(), ['compare']).stderr, /no rounds/)
})

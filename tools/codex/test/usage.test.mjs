// The balance pick: pace math, ties, missing data, out marks, the statusline snapshot and the transcript estimate.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { markOut, orderFor, orderForMode, routeOf, tieOrder } from '../lib/route.mjs'
import { WEEK_MS, headroomOf, paceOf, pickBalance, readDefaultUsage, readCodexUsage, recordDefault, rollWindow, scanDefaultTokens, setBudget, tokensOf } from '../lib/usage.mjs'

const MODELS = fileURLToPath(new URL('../models.mjs', import.meta.url))
const NOW = new Date('2026-12-12T12:00:00Z')

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-usage-')))
const reading = (pace) => ({ pace, used: pace * 50, elapsed: 0.5, hoursLeft: 84 })
// A plan with `used` percent gone and `hoursLeft` hours to its reset.
const plan = (used, hoursLeft) => ({ used, hoursLeft, elapsed: 1 - hoursLeft / 168, pace: used / 100 / Math.max(1 - hoursLeft / 168, 0.02) })

test('paceOf is used share over elapsed share, with elapsed floored', () => {
  assert.equal(paceOf(50, 0.5), 1)
  assert.equal(paceOf(25, 0.5), 0.5)
  assert.equal(paceOf(10, 0), 5) // floored at 2%: 0.1 / 0.02
  assert.equal(paceOf(null, 0.5), null)
})

test('rollWindow moves a passed reset forward by whole windows', () => {
  const now = Date.parse('2026-12-12T12:00:00Z')
  assert.deepEqual(rollWindow(now + 1000, WEEK_MS, now), { resetsMs: now + 1000, rolled: false })
  const r = rollWindow(now - 8 * 86_400_000, WEEK_MS, now)
  assert.equal(r.rolled, true)
  assert.equal(r.resetsMs, now - 8 * 86_400_000 + 2 * WEEK_MS)
})

test('headroomOf is the percent left per hour to the reset, with the hours floored at 1', () => {
  assert.equal(headroomOf(54, 8), 46 / 8)
  assert.equal(headroomOf(100, 8), 0)
  assert.equal(headroomOf(50, 0), 50)
  assert.equal(headroomOf(null, 8), null)
})

test('pickBalance: a plan about to reset with room left goes first (default 54% used, resets in 8 h; codex 1% used)', () => {
  const r = pickBalance({ usage: { codex: plan(1, 166), default: plan(54, 8) }, tie: ['codex', 'default'] })
  assert.deepEqual(r.order, ['default', 'codex'])
  assert.match(r.why, /default/)
})

test('pickBalance: the plan with more headroom per hour goes first', () => {
  assert.deepEqual(pickBalance({ usage: { codex: plan(10, 40), default: plan(10, 120) } }).order, ['codex', 'default'])
  assert.deepEqual(pickBalance({ usage: { codex: plan(60, 100), default: plan(10, 100) } }).order, ['default', 'codex'])
})

test('pickBalance: equal plans mid-week tie and keep the given order', () => {
  const u = { codex: plan(40, 84), default: plan(40, 84) }
  assert.deepEqual(pickBalance({ usage: u, tie: ['codex', 'default'] }).order, ['codex', 'default'])
  assert.deepEqual(pickBalance({ usage: u, tie: ['default', 'codex'] }).order, ['default', 'codex'])
  assert.match(pickBalance({ usage: u }).why, /tie|within/)
  // a small gap is still a tie
  const near = { codex: plan(40, 84), default: plan(38, 84) }
  assert.deepEqual(pickBalance({ usage: near, tie: ['codex', 'default'] }).order, ['codex', 'default'])
})

test('pickBalance: a plan at 100% is never picked first', () => {
  assert.deepEqual(pickBalance({ usage: { codex: plan(100, 2), default: plan(95, 150) }, tie: ['codex', 'default'] }).order, ['default', 'codex'])
  assert.deepEqual(pickBalance({ usage: { codex: plan(95, 150), default: plan(100, 2) }, tie: ['default', 'codex'] }).order, ['codex', 'default'])
  // even when the other reading is missing
  assert.deepEqual(pickBalance({ usage: { codex: plan(100, 2), default: { missing: 'x' } }, tie: ['codex', 'default'] }).order, ['default', 'codex'])
})

test('pickBalance: a missing reading keeps the given order', () => {
  const tie = ['default', 'codex']
  assert.deepEqual(pickBalance({ usage: { codex: { missing: 'x' }, default: reading(0.9) }, tie }).order, tie)
  assert.deepEqual(pickBalance({ usage: { codex: reading(0.1), default: { missing: 'x' } }, tie }).order, tie)
  assert.match(pickBalance({ usage: { codex: reading(0.1), default: { missing: 'x' } }, tie }).why, /no default reading/)
})

test('pickBalance: a backend that is out goes last even when it is behind', () => {
  const r = pickBalance({ usage: { codex: plan(0, 100), default: plan(90, 100) }, out: ['codex'] })
  assert.deepEqual(r.order, ['default', 'codex'])
  assert.match(r.why, /codex is out/)
})

test('tieOrder: Codex first for judge steps, default first for the rest', () => {
  assert.deepEqual(tieOrder('judge'), ['codex', 'default'])
  assert.deepEqual(tieOrder('factcheck'), ['default', 'codex'])
})

test('orderFor expands balance from the usage it is given, and routeOf honours an out mark', () => {
  const dir = tmp()
  const file = path.join(dir, 'state.json')
  const config = { models: { judge: 'balance' } }
  const usage = { codex: reading(0.9), default: reading(0.3) }
  assert.deepEqual(orderFor(config, 'judge', { now: NOW, file, usage }).map((s) => s.backend), ['default', 'codex'])
  markOut('default', { resetAt: new Date(NOW.getTime() + 3600_000).toISOString(), now: NOW, file })
  const r = routeOf(config, 'judge', { now: NOW, file, usage })
  assert.deepEqual(r.map((s) => `${s.backend}${s.out ? ':out' : ''}`), ['codex', 'default:out'])
})

test('orderForMode balance writes balance for every step', () => {
  const m = orderForMode('balance')
  assert.equal(m.judge, 'balance')
  assert.equal(m.factcheck, 'balance')
})

test('readCodexUsage reads the weekly window from a session file and rolls a passed window to 0%', () => {
  const home = tmp()
  const d = path.join(home, 'sessions', '2026', '12', '12')
  fs.mkdirSync(d, { recursive: true })
  const resets = Math.floor(NOW.getTime() / 1000) + 3 * 86_400
  const line = (used) => JSON.stringify({ timestamp: '2026-12-12T10:00:00Z', payload: { rate_limits: { plan_type: 'pro', primary: { used_percent: used, window_minutes: 10080, resets_at: resets }, secondary: null } } })
  fs.writeFileSync(path.join(d, 'rollout-2026-12-12T10-00-00-abc.jsonl'), `${line(10)}\n${line(30)}\n`)
  const r = readCodexUsage({ now: NOW, home })
  assert.equal(r.used, 30)
  assert.equal(r.rolled, false)
  assert.ok(Math.abs(r.elapsed - 4 / 7) < 0.001)
  assert.ok(Math.abs(r.pace - 0.3 / (4 / 7)) < 0.001)
  const later = readCodexUsage({ now: new Date(NOW.getTime() + 4 * 86_400_000), home })
  assert.equal(later.rolled, true)
  assert.equal(later.used, 0)
  assert.match(readCodexUsage({ now: NOW, home: tmp() }).missing, /no Codex session/)
})

test('recordDefault saves seven_day from a statusline input and readDefaultUsage uses it while fresh', () => {
  const dir = tmp()
  const file = path.join(dir, 'state.json')
  const resets = Math.floor(NOW.getTime() / 1000) + 2 * 86_400
  assert.equal(recordDefault('not json', { now: NOW, file }), null)
  assert.equal(recordDefault('{"rate_limits":{"five_hour":{"used_percentage":5,"resets_at":1}}}', { now: NOW, file }), null)
  recordDefault(JSON.stringify({ rate_limits: { seven_day: { used_percentage: 62.5, resets_at: resets } } }), { now: NOW, file })
  const r = readDefaultUsage({ now: new Date(NOW.getTime() + 60_000), file, home: dir })
  assert.equal(r.used, 62.5)
  assert.match(r.source, /statusline snapshot/)
  assert.ok(Math.abs(r.elapsed - 5 / 7) < 0.001)
})

test('readDefaultUsage estimates from transcripts when the snapshot is old, and says what is missing otherwise', () => {
  const dir = tmp()
  const file = path.join(dir, 'state.json')
  const home = path.join(dir, 'default')
  const proj = path.join(home, 'projects', 'p')
  fs.mkdirSync(proj, { recursive: true })
  const msg = (id, ts, o) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { id, usage: { input_tokens: 10, output_tokens: o, cache_creation_input_tokens: 5, cache_read_input_tokens: 99999 } } })
  // the same message twice (streamed): the last copy counts once; one message before the window
  fs.writeFileSync(path.join(proj, 's.jsonl'), [msg('a', '2026-12-11T10:00:00Z', 1), msg('a', '2026-12-11T10:00:01Z', 85), msg('b', '2026-12-12T09:00:00Z', 35), msg('old', '2026-12-01T09:00:00Z', 5000), '{"half":'].join('\n'))
  assert.equal(tokensOf({ input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 3, cache_read_input_tokens: 1000 }), 6)
  assert.match(readDefaultUsage({ now: NOW, file, home }).missing, /no statusline snapshot and no budget/)
  setBudget('default', { tokens: 1000, resetsAt: '2026-12-10T12:00:00Z' }, file)
  assert.match(readDefaultUsage({ now: NOW, file, home }).missing, /no token cache/)
  scanDefaultTokens({ now: NOW, home, file })
  const r = readDefaultUsage({ now: NOW, file, home })
  // window starts 2026-12-10 12:00 (reset anchor 12-10 + 7d = 12-17): a = 100, b = 50
  assert.equal(r.tokens, 150)
  assert.equal(r.used, 15)
  assert.match(r.source, /estimate from transcripts/)
  // a second scan reads only what was appended
  fs.appendFileSync(path.join(proj, 's.jsonl'), `\n${msg('c', '2026-12-12T11:00:00Z', 45)}\n`)
  scanDefaultTokens({ now: NOW, home, file })
  assert.equal(readDefaultUsage({ now: NOW, file, home }).tokens, 210)
})

test('yt models status and use balance, end to end with a recorded snapshot', () => {
  const dir = tmp()
  const cwd = path.join(dir, 'video')
  fs.mkdirSync(cwd)
  fs.writeFileSync(path.join(cwd, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }))
  const env = { ...process.env, YT_PROJECT: '', CODEX_HOME: path.join(dir, 'codex'), YT_RUNTIME_HOME: path.join(dir, 'default'), YT_MODELS_STATE: path.join(dir, 'state.json') }
  const run = (args, input = '') => spawnSync(process.execPath, [MODELS, ...args], { cwd, encoding: 'utf8', env, input })
  const soon = Math.floor(Date.now() / 1000) + 86_400
  const rec = run(['record-default'], JSON.stringify({ rate_limits: { seven_day: { used_percentage: 90, resets_at: soon } } }))
  assert.equal(rec.status, 0, rec.stderr)
  let r = run(['status'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /default: 90\.0% used/)
  assert.match(r.stdout, /codex: no reading/)
  r = run(['use', 'balance'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(fs.readFileSync(path.join(cwd, 'video.json'), 'utf8')).models.judge, 'balance')
  assert.match(r.stdout, /balance: /)
  r = run(['budget', 'default', '5000000', '--resets', '2026-12-16T10:00:00Z'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /5000000 tokens a week/)
  assert.equal(run(['budget', 'default']).status, 2)
})

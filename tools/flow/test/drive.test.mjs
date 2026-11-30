import assert from 'node:assert/strict'
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { BLOCKS_MAX, busy, decide, openTasks, sendKey } from '../lib/drive.mjs'
import { folder } from './lib/folder.mjs'

const stage = { id: 'moments', title: 'moments', state: 'missing', by: 'agent', hash: 'h1' }
const base = () => ({
  drive: true, paused: null, over: () => null, boundary: null, lease: () => true, stage, asks: false, planMode: false, tasks: false, recording: false, busy: null, sent: [], blocks: 0,
  turn: { startedBy: 'owner', touched: true, asked: false, denied: false, plan: false },
})
const turn = (o) => ({ turn: { ...base().turn, ...o } })

test('the base case sends the session on, and so does a turn a background task started', () => {
  assert.deepEqual(decide(base()), { block: stage })
  assert.deepEqual(decide({ ...base(), ...turn({ startedBy: 'task' }) }), { block: stage })
  assert.deepEqual(decide({ ...base(), word: 'ask', ...turn({ startedBy: 'task' }) }), { block: stage }, 'the question was answered in an earlier turn')
  assert.deepEqual(decide({ ...base(), sent: ['moments:h0', 'cut:h1'] }), { block: stage }, 'other inputs, another stage')
})

const flips = {
  'drive off': { drive: false }, paused: { paused: { why: 'owner' } }, 'over its cap': { over: () => 'over' }, 'past a boundary': { boundary: { id: 'build' } },
  'another session\'s lease': { lease: () => false }, 'nothing left': { stage: null }, 'the owner\'s step': { stage: { ...stage, by: 'owner' } }, 'a step that cannot be read': { stage: { ...stage, broken: true } },
  'a peer\'s turn': turn({ startedBy: 'peer' }), 'an unknown turn': turn({ startedBy: 'unknown' }), 'no work in the folder': turn({ touched: false }),
  'the owner said to hold': { word: 'hold' }, 'on hold, a task\'s turn': { word: 'hold', ...turn({ startedBy: 'task' }) }, 'the owner asked something': { word: 'ask' },
  'a question tool open': turn({ asked: true }), 'a message that asks': { asks: true }, 'a denied call': turn({ denied: true }), 'a plan open': turn({ plan: true }), 'plan mode': { planMode: true },
  'a background task': { tasks: true }, recording: { recording: true }, 'a lock held': { busy: 'render' }, 'sent before': { sent: ['moments:h1'] }, 'sent too often': { blocks: BLOCKS_MAX },
}
for (const [name, flip] of Object.entries(flips)) test(`it stops: ${name}`, () => assert.match(decide({ ...base(), ...flip }).stop, /./))

test('the lease is taken only by a session that is sent on', () => {
  for (const [name, flip] of Object.entries(flips)) {
    let asked = 0
    decide({ ...base(), lease: () => { asked++; return true }, ...flip })
    if (name !== 'another session\'s lease') assert.equal(asked, 0, name)
  }
})

test('a step with no inputs yet has a key too', () => assert.equal(sendKey({ id: 'draft', hash: null }), 'draft:'))

test('open background tasks', () => {
  assert.equal(openTasks([{ status: 'running' }, { status: 'completed' }, {}]).length, 2)
  assert.equal(openTasks([]).length, 0)
  assert.equal(openTasks(undefined).length, 1, 'no list: nobody knows')
})

test('locks: a live owner holds, a dead one does not, and one with no owner holds until it is old', (t) => {
  const { base: dir } = folder(t)
  const env = { YT_RENDER_LOCK: join(dir, 'render'), YT_HEAVY_LOCK: join(dir, 'heavy') }
  const now = Date.now()
  const is = (alive) => busy({ env, now, alive: () => alive })
  assert.equal(is(true), null)
  mkdirSync(join(env.YT_HEAVY_LOCK, 'slot-1'), { recursive: true })
  writeFileSync(join(env.YT_HEAVY_LOCK, 'slot-1', 'owner.json'), '{"pid":99}')
  assert.equal(is(true), 'heavy job')
  assert.equal(is(false), null)
  mkdirSync(env.YT_RENDER_LOCK)
  assert.equal(is(false), 'render')
  utimesSync(env.YT_RENDER_LOCK, new Date(now - 3 * 3600e3), new Date(now - 3 * 3600e3))
  assert.equal(is(false), null)
})

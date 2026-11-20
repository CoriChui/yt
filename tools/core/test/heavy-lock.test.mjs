import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { acquireHeavySlot, withHeavy, loadCheck, heavyDir, maxSlots } from '../lib/heavy-lock.mjs'
import { acquireRenderLock } from '../lib/render-lock.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-heavy-')))
const slot = (dir, i, o) => { fs.mkdirSync(path.join(dir, `slot-${i}`), { recursive: true }); fs.writeFileSync(path.join(dir, `slot-${i}`, 'owner.json'), JSON.stringify(o)) }
const quiet = { log: () => {}, env: {} }

test('the slot folder is YT_HEAVY_LOCK, else beside the render lock; two slots by default', () => {
  assert.equal(heavyDir({ YT_HEAVY_LOCK: '/x/h' }, '/h'), '/x/h')
  assert.match(heavyDir({}, '/h'), /^\/h\/Movies\/yt\/_stage-sheet\/shorts-motion\/\.heavy-slots$/)
  assert.equal(maxSlots({}), 2)
  assert.equal(maxSlots({ YT_HEAVY_MAX: '3' }), 3)
  assert.equal(maxSlots({ YT_HEAVY_MAX: 'x' }), 2)
})

test('two different processes get a slot each, a third waits, and the first to leave frees it', () => {
  const dir = tmp()
  slot(dir, 0, { pid: 111, since: 'a', what: 'a proxy build' })
  slot(dir, 1, { pid: 222, since: 'b', what: 'a test run' })
  const logs = []
  let waits = 0
  const wait = (ms) => { waits += ms; if (waits >= 6000) fs.rmSync(path.join(dir, 'slot-1'), { recursive: true }) }
  const release = acquireHeavySlot('a draft', { dir, env: {}, wait, alive: () => true, log: (m) => logs.push(m), pollMs: 2000, load: false })
  assert.equal(waits, 6000)
  assert.match(logs[0], /waiting for a heavy-job slot \(2 of 2 taken: a proxy build, pid 111.*a test run, pid 222/)
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'slot-1', 'owner.json'), 'utf8')).what, 'a draft')
  release()
  assert.equal(fs.existsSync(path.join(dir, 'slot-1')), false)
  assert.equal(fs.existsSync(path.join(dir, 'slot-0')), true)
})

test('a slot whose owner is gone is taken over without waiting', () => {
  const dir = tmp()
  slot(dir, 0, { pid: 111, since: 'a', what: 'died' })
  slot(dir, 1, { pid: 222, since: 'b', what: 'died too' })
  const release = acquireHeavySlot('mine', { dir, env: {}, wait: () => assert.fail('no wait'), alive: () => false, log: () => {}, load: false })
  release()
})

test('a second job in the same process shares its slot instead of taking another', () => {
  const dir = tmp()
  withHeavy('outer', () => {
    withHeavy('inner', () => {
      assert.equal(fs.readdirSync(dir).length, 1)
    }, { dir, env: {}, load: false })
  }, { dir, env: {}, load: false })
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('YT_HEAVY_LOCK_HELD=1 runs without a slot', () => {
  const dir = tmp()
  slot(dir, 0, { pid: 111, since: 'a', what: 'x' })
  slot(dir, 1, { pid: 222, since: 'a', what: 'y' })
  let ran = false
  withHeavy('mine', () => { ran = true }, { dir, env: { YT_HEAVY_LOCK_HELD: '1' }, wait: () => assert.fail('no wait'), alive: () => true, load: false })
  assert.ok(ran)
})

test('the slot is let go when the job throws', () => {
  const dir = tmp()
  assert.throws(() => withHeavy('mine', () => { throw new Error('boom') }, { dir, env: {}, load: false }), /boom/)
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('load check: waits while the 1-minute load is above the limit, then goes', () => {
  const loads = [30, 25, 10]
  const logs = []
  let waited = 0
  const r = loadCheck({ max: 18, load: () => loads.shift(), wait: (ms) => { waited += ms }, log: (m) => logs.push(m), pollMs: 1000, maxWaitMs: 60000 })
  assert.equal(waited, 2000)
  assert.equal(r.waitedMs, 2000)
  assert.equal(r.high, false)
  assert.match(logs[0], /load 30\.0 is above 18/)
})

test('load check: gives up after the cap and warns, never blocks forever', () => {
  const logs = []
  const r = loadCheck({ max: 18, load: () => 40, wait: () => {}, log: (m) => logs.push(m), pollMs: 1000, maxWaitMs: 3000 })
  assert.equal(r.high, true)
  assert.match(logs.at(-1), /going on anyway/)
})

test('a render takes the render lock and a heavy slot, and gives both back', () => {
  const root = tmp()
  const dir = path.join(root, 'lock')
  const release = acquireRenderLock('a render', { dir, env: {}, log: () => {}, heavy: { load: false } })
  assert.ok(fs.existsSync(path.join(dir, 'owner.json')))
  assert.deepEqual(fs.readdirSync(`${dir}-slots`), ['slot-0'])
  release()
  assert.equal(fs.existsSync(dir), false)
  assert.deepEqual(fs.readdirSync(`${dir}-slots`), [])
})

test('a render waits for a slot when two other jobs hold both', () => {
  const root = tmp()
  const dir = path.join(root, 'lock')
  slot(`${dir}-slots`, 0, { pid: 111, since: 'a', what: 'x' })
  slot(`${dir}-slots`, 1, { pid: 222, since: 'a', what: 'y' })
  let waits = 0
  const wait = (ms) => { waits += ms; fs.rmSync(path.join(`${dir}-slots`, 'slot-0'), { recursive: true, force: true }) }
  const release = acquireRenderLock('a render', { dir, env: {}, log: () => {}, wait, alive: () => true, heavy: { load: false, pollMs: 1000 } })
  assert.ok(waits > 0)
  release()
})

test('a nested job shares the outer slot even when slot-0 is free', () => {
  const dir = tmp()
  slot(dir, 0, { pid: process.pid + 99999, since: 'a', what: 'other' })
  withHeavy('outer', () => {
    fs.rmSync(path.join(dir, 'slot-0'), { recursive: true })
    withHeavy('inner', () => assert.deepEqual(fs.readdirSync(dir), ['slot-1']), { dir, env: {}, load: false, alive: () => true })
  }, { dir, env: {}, load: false, alive: () => true })
})

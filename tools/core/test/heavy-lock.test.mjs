import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { acquireHeavySlot, withHeavy, heavyDir, maxSlots, tryExtraHeavySlot } from '../lib/heavy-lock.mjs'
import { acquireRenderLock } from '../lib/render-lock.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-heavy-')))
const slot = (dir, i, o) => { fs.mkdirSync(path.join(dir, `slot-${i}`), { recursive: true }); fs.writeFileSync(path.join(dir, `slot-${i}`, 'owner.json'), JSON.stringify(o)) }
// the machine's render-slots file must not change what these tests see
const ONE = { YT_RENDER_SLOTS: '1' }
const quiet = { log: () => {}, env: ONE }

test('the slot folder is YT_HEAVY_LOCK, else beside the render lock; two slots by default', () => {
  assert.equal(heavyDir({ YT_HEAVY_LOCK: '/x/h' }, '/h'), '/x/h')
  assert.match(heavyDir({}, '/h'), /^\/h\/Movies\/yt\/_stage-sheet\/shorts-motion\/\.heavy-slots$/)
  assert.equal(maxSlots(ONE), 2)
  assert.equal(maxSlots({ ...ONE, YT_HEAVY_MAX: '3' }), 3)
  assert.equal(maxSlots({ ...ONE, YT_HEAVY_MAX: 'x' }), 2)
})

test('two different processes get a slot each, a third waits, and the first to leave frees it', () => {
  const dir = tmp()
  slot(dir, 0, { pid: 111, since: 'a', what: 'a proxy build' })
  slot(dir, 1, { pid: 222, since: 'b', what: 'a test run' })
  const logs = []
  let waits = 0
  const wait = (ms) => { waits += ms; if (waits >= 6000) fs.rmSync(path.join(dir, 'slot-1'), { recursive: true }) }
  const release = acquireHeavySlot('a draft', { dir, env: ONE, wait, alive: () => true, log: (m) => logs.push(m), pollMs: 2000 })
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
  const release = acquireHeavySlot('mine', { dir, env: ONE, wait: () => assert.fail('no wait'), alive: () => false, log: () => {} })
  release()
})

test('a second job in the same process shares its slot instead of taking another', () => {
  const dir = tmp()
  withHeavy('outer', () => {
    withHeavy('inner', () => {
      assert.equal(fs.readdirSync(dir).length, 1)
    }, { dir, env: ONE })
  }, { dir, env: ONE })
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('YT_HEAVY_LOCK_HELD=1 runs without a slot', () => {
  const dir = tmp()
  slot(dir, 0, { pid: 111, since: 'a', what: 'x' })
  slot(dir, 1, { pid: 222, since: 'a', what: 'y' })
  let ran = false
  withHeavy('mine', () => { ran = true }, { dir, env: { YT_HEAVY_LOCK_HELD: '1' }, wait: () => assert.fail('no wait'), alive: () => true })
  assert.ok(ran)
})

test('the slot is let go when the job throws', () => {
  const dir = tmp()
  assert.throws(() => withHeavy('mine', () => { throw new Error('boom') }, { dir, env: ONE }), /boom/)
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('there is no load-average wait: a free slot is taken at once however busy the machine is', async () => {
  const mod = await import('../lib/heavy-lock.mjs')
  assert.equal(mod.loadCheck, undefined)
  assert.equal(mod.LOAD_LIMIT, undefined)
})

test('a render takes the render lock and a heavy slot, and gives both back', () => {
  const root = tmp()
  const dir = path.join(root, 'lock')
  const release = acquireRenderLock('a render', { dir, env: ONE, log: () => {}, heavy: {} })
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
  const release = acquireRenderLock('a render', { dir, env: ONE, log: () => {}, wait, alive: () => true, heavy: { pollMs: 1000 } })
  assert.ok(waits > 0)
  release()
})

test('a nested job shares the outer slot even when slot-0 is free', () => {
  const dir = tmp()
  slot(dir, 0, { pid: process.pid + 99999, since: 'a', what: 'other' })
  withHeavy('outer', () => {
    fs.rmSync(path.join(dir, 'slot-0'), { recursive: true })
    withHeavy('inner', () => assert.deepEqual(fs.readdirSync(dir), ['slot-1']), { dir, env: ONE, alive: () => true })
  }, { dir, env: ONE, alive: () => true })
})

test('a second slot on purpose: taken when one is free, never the one already held, null when all are taken', () => {
  const dir = tmp()
  const first = acquireHeavySlot('deep', { dir, ...quiet })
  const second = tryExtraHeavySlot('deep, second video', { dir, ...quiet })
  assert.ok(second)
  assert.deepEqual(fs.readdirSync(dir).sort(), ['slot-0', 'slot-1'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'slot-1', 'owner.json'), 'utf8')).what, 'deep, second video')
  // both slots are this process's now: no third
  assert.equal(tryExtraHeavySlot('third', { dir, ...quiet }), null)
  second()
  assert.deepEqual(fs.readdirSync(dir), ['slot-0'])
  first()
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('no second slot when another process holds it, or under YT_HEAVY_LOCK_HELD=1', () => {
  const dir = tmp()
  slot(dir, 1, { pid: 222, since: 'b', what: 'a render' })
  const first = acquireHeavySlot('deep', { dir, ...quiet, alive: () => true })
  assert.equal(tryExtraHeavySlot('second', { dir, ...quiet, alive: () => true }), null)
  first()
  assert.equal(tryExtraHeavySlot('second', { dir, env: { ...ONE, YT_HEAVY_LOCK_HELD: '1' }, log: () => {} }), null)
  assert.deepEqual(fs.readdirSync(dir), ['slot-1'])
})

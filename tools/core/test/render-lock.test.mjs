import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { lockDir, withRenderLock } from '../lib/render-lock.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-lock-')))
const owner = (dir, o) => { fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify(o)) }

test('the lock is YT_RENDER_LOCK, else the folder the draft scripts already take', () => {
  assert.equal(lockDir({ YT_RENDER_LOCK: '/x/lock' }, '/h'), '/x/lock')
  assert.equal(lockDir({}, '/h'), '/h/Movies/yt/_stage-sheet/shorts-motion/.render-lock')
})

test('a free lock is taken, owner.json names the job, and it is gone after', () => {
  const dir = path.join(tmp(), 'lock')
  let seen = null
  const r = withRenderLock('a draft render', () => { seen = JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')); return 7 }, { dir, env: {} })
  assert.equal(r, 7)
  assert.equal(seen.pid, process.pid)
  assert.equal(seen.what, 'a draft render')
  assert.ok(seen.since)
  assert.equal(fs.existsSync(dir), false)
})

test('a lock held by a live process is waited for, with one line a minute', () => {
  const dir = path.join(tmp(), 'lock')
  owner(dir, { pid: 4242, since: '2026-11-17T10:00:00Z', what: 'another render' })
  const logs = []
  let waits = 0
  const wait = (ms) => { waits += ms; if (waits >= 150000) fs.rmSync(dir, { recursive: true }) }
  let ran = false
  withRenderLock('mine', () => { ran = true }, { dir, env: {}, wait, alive: () => true, log: (m) => logs.push(m), pollMs: 5000 })
  assert.ok(ran)
  assert.equal(waits, 150000)
  assert.equal(logs.length, 3, logs.join('\n'))
  assert.match(logs[0], /^waiting for the render lock \(another render, pid 4242, since 2026-11-17T10:00:00Z\): .*lock$/)
})

test('a lock taken by a shell (no owner.json) is waited for', () => {
  const dir = path.join(tmp(), 'lock')
  fs.mkdirSync(dir)
  const logs = []
  withRenderLock('mine', () => {}, { dir, env: {}, wait: () => fs.rmSync(dir, { recursive: true }), alive: () => true, log: (m) => logs.push(m) })
  assert.match(logs[0], /held by a shell/)
})

test('a lock whose owner is gone is taken over', () => {
  const dir = path.join(tmp(), 'lock')
  owner(dir, { pid: 4242, since: 'then', what: 'a render that crashed' })
  let ran = false
  withRenderLock('mine', () => { ran = true }, { dir, env: {}, wait: () => assert.fail('no wait for a dead owner'), alive: () => false, log: () => {} })
  assert.ok(ran)
  assert.equal(fs.existsSync(dir), false)
})

test('the lock lets go when the job throws', () => {
  const dir = path.join(tmp(), 'lock')
  assert.throws(() => withRenderLock('mine', () => { throw new Error('boom') }, { dir, env: {} }), /boom/)
  assert.equal(fs.existsSync(dir), false)
})

test('YT_RENDER_LOCK_HELD=1 runs the job without touching the lock', () => {
  const dir = path.join(tmp(), 'lock')
  owner(dir, { pid: 4242, since: 'then', what: 'the shell that runs npm test' })
  let ran = false
  withRenderLock('mine', () => { ran = true }, { dir, env: { YT_RENDER_LOCK_HELD: '1' }, wait: () => assert.fail('no wait'), alive: () => true })
  assert.ok(ran)
  assert.ok(fs.existsSync(path.join(dir, 'owner.json')))
})

test('a job inside a job of the same process does not wait for itself', () => {
  const dir = path.join(tmp(), 'lock')
  let inner = false
  withRenderLock('outer', () => withRenderLock('inner', () => { inner = true }, { dir, env: {}, wait: () => assert.fail('waited for itself') }), { dir, env: {} })
  assert.ok(inner)
  assert.equal(fs.existsSync(dir), false)
})

test('two waiters that both saw a dead lock: the second never removes the lock the first just took', () => {
  const dir = path.join(tmp(), 'lock')
  owner(dir, { pid: 1111, since: 'then', what: 'a render that crashed' })
  const alive = (pid) => {
    if (pid === 1111) {
      // the other waiter finishes its takeover while this one is still deciding: a fresh lock held by a live process
      fs.rmSync(dir, { recursive: true })
      owner(dir, { pid: 9999, since: 'now', what: 'the other waiter' })
      return false
    }
    return true
  }
  let ran = false
  let seenWhenWaiting = null
  const wait = () => {
    seenWhenWaiting = JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')).pid
    fs.rmSync(dir, { recursive: true })
  }
  withRenderLock('mine', () => { ran = true }, { dir, env: {}, wait, alive, log: () => {} })
  assert.equal(seenWhenWaiting, 9999, 'the live lock was still there, whole, when this waiter had to wait')
  assert.ok(ran)
  assert.deepEqual(fs.readdirSync(path.dirname(dir)), [], 'no stale folder left behind')
})

test('a taken-over lock leaves no stale folder behind', () => {
  const dir = path.join(tmp(), 'lock')
  owner(dir, { pid: 1111, since: 'then', what: 'crashed' })
  withRenderLock('mine', () => {}, { dir, env: {}, alive: () => false, log: () => {} })
  assert.deepEqual(fs.readdirSync(path.dirname(dir)), [])
})

test('a lock with no owner.json says where it is and how to clear it, and is taken over once it is old', () => {
  const dir = path.join(tmp(), 'lock')
  fs.mkdirSync(dir)
  const logs = []
  let ran = false
  const old = new Date(Date.now() - 3 * 3600 * 1000)
  fs.utimesSync(dir, old, old)
  withRenderLock('mine', () => { ran = true }, { dir, env: {}, wait: () => assert.fail('an old orphan is taken, not waited for'), alive: () => true, log: (m) => logs.push(m), orphanMs: 2 * 3600 * 1000 })
  assert.ok(ran)
  assert.match(logs.join('\n'), /no owner\.json/)
  assert.ok(logs.join('\n').includes(dir))
  // a young one is waited for, with the path and the fix in the message
  const young = path.join(tmp(), 'lock')
  fs.mkdirSync(young)
  const say = []
  withRenderLock('mine', () => {}, { dir: young, env: {}, wait: () => fs.rmSync(young, { recursive: true }), alive: () => true, log: (m) => say.push(m), orphanMs: 2 * 3600 * 1000 })
  assert.ok(say[0].includes(young))
  assert.match(say[0], /held by a shell.*no owner\.json.*rmdir/)
})

test('a takeover never renames or restores a lock folder: a fresh lock made while it decides is left alone', () => {
  const dir = path.join(tmp(), 'lock')
  owner(dir, { pid: 1111, since: 'then', what: 'a render that crashed' })
  const alive = (pid) => {
    if (pid === 1111) {
      // another waiter finishes its takeover and has made its lock folder, owner.json not written yet
      fs.rmSync(dir, { recursive: true })
      fs.mkdirSync(dir)
      return false
    }
    return true
  }
  const renamed = []
  const real = fs.renameSync
  fs.renameSync = (a, b) => { renamed.push([a, b]); return real(a, b) }
  try {
    withRenderLock('mine', () => {}, { dir, env: {}, wait: () => fs.rmSync(dir, { recursive: true }), alive, log: () => {} })
  } finally {
    fs.renameSync = real
  }
  assert.deepEqual(renamed, [], 'no lock folder was renamed')
  assert.deepEqual(fs.readdirSync(path.dirname(dir)), [], 'nothing left beside the lock')
})

test('when owner.json cannot be written the lock is not kept and the process does not think it holds it', () => {
  const dir = path.join(tmp(), 'lock')
  const real = fs.writeFileSync
  fs.writeFileSync = (f, ...rest) => { if (String(f).endsWith('owner.json')) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); return real(f, ...rest) }
  try {
    assert.throws(() => withRenderLock('mine', () => {}, { dir, env: {} }), /disk full/)
  } finally {
    fs.writeFileSync = real
  }
  assert.equal(fs.existsSync(dir), false, 'the half-made lock is removed')
  // a later job in this process takes the lock for real (it would run unlocked if the first attempt were still remembered)
  let seen = false
  withRenderLock('again', () => { seen = fs.existsSync(path.join(dir, 'owner.json')) }, { dir, env: {} })
  assert.ok(seen)
})

test('a takeover guard left by a run that died does not block takeovers for ever', () => {
  const dir = path.join(tmp(), 'lock')
  owner(dir, { pid: 1111, since: 'then', what: 'crashed' })
  const guard = `${dir}.takeover`
  fs.mkdirSync(guard)
  const old = new Date(Date.now() - 10 * 60 * 1000)
  fs.utimesSync(guard, old, old)
  let ran = false
  withRenderLock('mine', () => { ran = true }, { dir, env: {}, wait: () => assert.fail('a stale guard is cleared, not waited for'), alive: () => false, log: () => {} })
  assert.ok(ran)
  assert.deepEqual(fs.readdirSync(path.dirname(dir)), [])
})

test('a lock held by a live process is never taken over for its age', () => {
  const dir = path.join(tmp(), 'lock')
  owner(dir, { pid: 4242, since: 'long ago', what: 'a long render' })
  const old = new Date(Date.now() - 5 * 3600 * 1000)
  fs.utimesSync(dir, old, old)
  let waited = 0
  withRenderLock('mine', () => {}, { dir, env: {}, wait: () => { waited++; fs.rmSync(dir, { recursive: true }) }, alive: () => true, log: () => {}, orphanMs: 1000 })
  assert.equal(waited, 1, 'it waited for the live owner')
})

test('render slots: env, else the render-slots file next to the lock, else 1; a held slot 1 leaves slot 2 free', async () => {
  const { renderSlots, acquireRenderLock } = await import('../lib/render-lock.mjs')
  const root = tmp()
  const lock = path.join(root, '.render-lock')
  assert.equal(renderSlots({}, lock), 1)
  fs.writeFileSync(path.join(root, 'render-slots'), '3\n')
  assert.equal(renderSlots({}, lock), 3)
  assert.equal(renderSlots({ YT_RENDER_SLOTS: '2' }, lock), 2)
  const env = { YT_RENDER_LOCK: lock, YT_HEAVY_LOCK: path.join(root, '.heavy') }
  owner(lock, { pid: process.pid + 999999, since: 'x', what: 'other' })
  const alive = () => true
  const release = acquireRenderLock('second', { env, alive, wait: () => { throw new Error('waited') }, heavy: { alive, wait: () => {} } })
  assert.ok(fs.existsSync(`${lock}-2`))
  release()
  assert.ok(!fs.existsSync(`${lock}-2`))
})

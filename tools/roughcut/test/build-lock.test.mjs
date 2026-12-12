import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { acquireBuildLock, buildLockDir } from '../lib/build-lock.mjs'

const mk = () => ({ paths: { outputBase: fs.mkdtempSync(path.join(os.tmpdir(), 'yt-bl-')) } })
const quiet = { log: () => {}, env: {} }

test('a second build is refused with --no-wait while a live one holds the lock', () => {
  const c = mk()
  fs.mkdirSync(buildLockDir(c))
  fs.writeFileSync(path.join(buildLockDir(c), 'owner.json'), JSON.stringify({ pid: process.pid + 1, since: 'now', what: 'yt build' }))
  const b = acquireBuildLock(c, { ...quiet, wait: false, alive: () => true })
  assert.match(b.busy, /pid/)
})

test('a stale lock (dead pid) is taken over', () => {
  const c = mk()
  fs.mkdirSync(buildLockDir(c))
  fs.writeFileSync(path.join(buildLockDir(c), 'owner.json'), JSON.stringify({ pid: 999999, since: 'then', what: 'yt build' }))
  const r = acquireBuildLock(c, { ...quiet, wait: false, alive: () => false })
  assert.ok(r.release)
  r.release()
  assert.equal(fs.existsSync(buildLockDir(c)), false)
})

test('a waiting build goes on once the holder ends', () => {
  const c = mk()
  fs.mkdirSync(buildLockDir(c))
  fs.writeFileSync(path.join(buildLockDir(c), 'owner.json'), JSON.stringify({ pid: 4242, since: 'then', what: 'yt build' }))
  const said = []
  let n = 0
  const r = acquireBuildLock(c, { env: {}, log: (m) => said.push(m), alive: () => n++ < 2, sleep: () => {}, pollMs: 1 })
  assert.ok(r.release)
  assert.ok(said.some(m => /another build is running/.test(m)))
})

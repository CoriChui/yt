import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'

import { leaseFile, leaseHolder, QUIET_MS, renewLease, takeLease } from '../lib/lease.mjs'
import { folder } from './lib/folder.mjs'

const T = Date.parse('2026-12-01T10:00:00Z')

test('the first session has it, a second one does not, and a quiet one is free after 30 minutes', (t) => {
  const { root } = folder(t)
  assert.equal(takeLease(root, 'a', T), true)
  assert.equal(takeLease(root, 'b', T + QUIET_MS - 1), false)
  assert.equal(takeLease(root, 'a', T + QUIET_MS - 1), true)
  assert.equal(takeLease(root, 'b', T + QUIET_MS), false, 'it was renewed')
  assert.equal(takeLease(root, 'b', T + 2 * QUIET_MS), true)
  assert.equal(takeLease(root, 'a', T + 2 * QUIET_MS), false)
})

test('renewing keeps a lease of its own and takes none', (t) => {
  const { root } = folder(t)
  renewLease(root, 'a', T)
  assert.equal(existsSync(leaseFile(root)), false)
  takeLease(root, 'a', T)
  renewLease(root, 'b', T + 1)
  renewLease(root, 'a', T + QUIET_MS - 1)
  assert.equal(takeLease(root, 'b', T + QUIET_MS), false)
})

test('a broken lease, one from the future and a session with no id', (t) => {
  const f = folder(t, { files: { 'flow/lease.json': '{' } })
  assert.equal(takeLease(f.root, '', T), false)
  assert.equal(takeLease(f.root, 'a', T), true)
  f.put('flow/lease.json', { session: 'b', at: T + 9 * QUIET_MS })
  assert.equal(takeLease(f.root, 'a', T), true)
})

test('a session takes its own quiet lease back, unless another one took it', (t) => {
  const { root } = folder(t)
  takeLease(root, 'a', T)
  assert.equal(leaseHolder(root, T + QUIET_MS), null)
  renewLease(root, 'a', T + 2 * QUIET_MS)
  assert.equal(leaseHolder(root, T + 2 * QUIET_MS), 'a')
  takeLease(root, 'b', T + 4 * QUIET_MS)
  renewLease(root, 'a', T + 4 * QUIET_MS + 1)
  assert.equal(leaseHolder(root, T + 4 * QUIET_MS + 1), 'b')
})

test('renewing writes once a minute at most', (t) => {
  const f = folder(t)
  takeLease(f.root, 'a', T)
  renewLease(f.root, 'a', T + 59e3)
  assert.equal(f.read('flow/lease.json').at, T)
  renewLease(f.root, 'a', T + 60e3)
  assert.equal(f.read('flow/lease.json').at, T + 60e3)
})

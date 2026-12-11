import assert from 'node:assert/strict'
import { test } from 'node:test'

import { momentsDigest } from '../lib/digest.mjs'

const moments = [
  { id: 'm-a', at: '2026-12-07T19:25:57Z', side: 'agent', kind: 'prompt', text: 'yes', where: [] },
  { id: 'm-b', at: 'run 1', side: 'match', kind: 'build', text: 'round 1 0:37: build: GAPOWR '.repeat(10), where: [
    { type: 'follow4k', camera: 'claude', file: '/x/follow.mp4', videoS: 5.12, untilVideoS: 6.73, still: '/x/s.png', junk: 'z'.repeat(500) },
    { type: 'replay', gameTime: '0:37' },
  ] },
  { id: 'm-c', at: 'x', side: 'obs', kind: 'marker', text: 'c', where: [] },
]

test('only the named moments, one line each, with footage ranges and no extra fields', () => {
  const out = momentsDigest(moments, ['m-b', 'm-a'])
  const lines = out.split('\n')
  assert.equal(lines.length, 2)
  assert.ok(lines[0].startsWith('m-b match build'))
  assert.ok(lines[0].includes('follow4k /x/follow.mp4 5.12-6.73s'))
  assert.ok(lines[0].includes('replay 0:37'))
  assert.ok(!out.includes('zzz'))
  assert.ok(lines[0].length < 400)
  assert.equal(lines[1], 'm-a agent prompt "yes" (no footage)')
})

test('an unknown id is named, not skipped', () => {
  assert.match(momentsDigest(moments, ['m-zz']), /m-zz: no such moment/)
})

test('without ids every moment gets a short line', () => {
  assert.equal(momentsDigest(moments).split('\n').length, 3)
})

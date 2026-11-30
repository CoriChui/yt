import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { takeLease } from '../lib/lease.mjs'
import { writeState } from '../lib/state.mjs'
import { folder } from './lib/folder.mjs'

test('what only this machine needs is ignored, the baseline is not', (t) => {
  const f = folder(t)
  const git = (...a) => spawnSync('git', ['-C', f.root, ...a], { encoding: 'utf8' })
  git('init', '-q')
  takeLease(f.root, 'a', 1)
  writeState(f.root, (s) => { s.ownerAt = 1 })
  f.put('flow/baseline.json', {})
  assert.equal(git('status', '--short', '-uall').stdout.trim(), '?? flow/baseline.json')
})

test('a file the owner wrote stays', (t) => {
  const f = folder(t, { files: { 'flow/.gitignore': 'mine' } })
  writeState(f.root, (s) => { s.ownerAt = 1 })
  assert.equal(readFileSync(join(f.root, 'flow', '.gitignore'), 'utf8'), 'mine')
})

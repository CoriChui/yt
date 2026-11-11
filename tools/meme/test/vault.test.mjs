import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { memeDir, vaultIds } from '../lib/vault.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'yt-vault-test-'))

test('vaultIds reads the id of every line and skips blank lines', () => {
  const dir = tmp()
  writeFileSync(join(dir, 'vault.jsonl'), '{"id":"galaxy-brain","kind":"clip"}\n\n{"id":"galaxy-brain-2"}\n')
  assert.deepEqual([...vaultIds(dir)].sort(), ['galaxy-brain', 'galaxy-brain-2'])
})

test('vaultIds: a missing file is an empty set', () => {
  assert.equal(vaultIds(join(tmp(), 'nope')).size, 0)
})

test('memeDir is <output>/memes', () => {
  assert.equal(memeDir({ paths: { output: '/o/vid' } }), '/o/vid/memes')
})

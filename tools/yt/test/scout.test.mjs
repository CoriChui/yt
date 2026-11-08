import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { resolveTool } from '../lib/dispatch.mjs'

const yt = join(FOUNDATION_ROOT, 'bin', 'yt')

function runYt(args) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-scout-'))
  try {
    return spawnSync(yt, args, { cwd: dir, encoding: 'utf8' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('resolveTool maps scout to the scout entry script', () => {
  assert.deepEqual(resolveTool('scout'), { exec: 'scout/bin/scout' })
})

test('yt scout --summary lists the session recipes from any folder', () => {
  const r = runYt(['scout', '--summary'])
  assert.equal(r.status, 0, r.stderr)
  const recipes = r.stdout.trim().split(/\s+/)
  for (const name of ['find-outliers', 'add-pitches', 'verdict', 'suggest', 'made', 'shipped']) {
    assert.ok(recipes.includes(name), `missing ${name} in: ${r.stdout}`)
  }
})

test('yt scout with an unknown recipe exits non-zero', () => {
  const r = runYt(['scout', 'no-such-recipe'])
  assert.notEqual(r.status, 0)
})

test('yt root prints the foundation folder from any folder', () => {
  const r = runYt(['root'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout.trim(), FOUNDATION_ROOT)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { resolveTool, scoutArgsError } from '../lib/dispatch.mjs'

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

test('scout recipes that send messages or run unattended are refused', () => {
  for (const r of ['digest', 'weekly', 'dev', 'once']) assert.match(scoutArgsError([r]), /not run from yt/)
  assert.match(scoutArgsError(['pack', 'digest']), /takes no arguments/)
  assert.match(scoutArgsError(['add-pitches', 'a.json', 'digest']), /takes 1 argument/)
  assert.match(scoutArgsError(['--justfile', 'x', 'digest']), /not a scout recipe/)
  assert.equal(scoutArgsError(['find-outliers', 'a', 'digest']), null)
  assert.equal(scoutArgsError(['verdict', 'abc', 'taken', 'because']), null)
  assert.equal(scoutArgsError(['--summary']), null)
  assert.equal(scoutArgsError(['pack']), null)
})

test('yt scout digest exits 2 without running the recipe', () => {
  const r = runYt(['scout', 'digest'])
  assert.equal(r.status, 2)
  assert.match(r.stderr, /not run from yt/)
})

test('yt scout takes a leading --channel <id> pair and checks the recipe after it', () => {
  assert.equal(scoutArgsError(['--channel', 'story', 'pack']), null)
  assert.equal(scoutArgsError(['--channel', 'story', 'verdict', 'abc', 'taken']), null)
  assert.match(scoutArgsError(['--channel', 'story', 'pack', 'x']), /takes no arguments/)
  assert.match(scoutArgsError(['--channel', 'story', 'digest']), /not run from yt/)
  assert.match(scoutArgsError(['--channel']), /needs a channel id/)
  assert.match(scoutArgsError(['--channel', 'pack']), /not a scout recipe|needs a channel id/)
})

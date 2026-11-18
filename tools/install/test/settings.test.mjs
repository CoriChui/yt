import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { applyUserSettings } from '../lib/settings.mjs'
import { userSettingsPath, FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'yt-settings-'))

test('apply backs up, merges, keeps other keys, and a second run changes nothing', () => {
  const dir = tmp()
  const path = join(dir, 'settings.json')
  const original = JSON.stringify({ model: 'm', env: { A: '1' } }, null, 2) + '\n'
  writeFileSync(path, original)
  const r = applyUserSettings({ path, repoRoot: '/r', stamp: 'T' })
  assert.equal(r.action, 'applied')
  assert.equal(readFileSync(r.backup, 'utf8'), original)
  const o = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(o.model, 'm')
  assert.deepEqual(o.env, { A: '1' })
  assert.equal(o.enabledPlugins['yt@yt-foundation'], true)
  const again = applyUserSettings({ path, repoRoot: '/r', stamp: 'U' })
  assert.equal(again.action, 'unchanged')
  assert.equal(readdirSync(dir).length, 2, 'no second backup')
})

test('dry run writes nothing and reports the plan', () => {
  const dir = tmp()
  const path = join(dir, 'sub', 'settings.json')
  const r = applyUserSettings({ path, repoRoot: '/r', dryRun: true })
  assert.equal(r.action, 'planned')
  assert.equal(existsSync(path), false)
  assert.equal(existsSync(join(dir, 'sub')), false)
})

test('a missing file is created without a backup; bad JSON is left alone', () => {
  const dir = tmp()
  const path = join(dir, 'settings.json')
  assert.equal(applyUserSettings({ path, repoRoot: '/r' }).backup, null)
  writeFileSync(path, '{oops')
  assert.throws(() => applyUserSettings({ path, repoRoot: '/r' }), /not valid JSON/)
  assert.equal(readFileSync(path, 'utf8'), '{oops')
})

test('./install --dry-run prints the plan, touches nothing, and uses HOME', () => {
  const home = tmp()
  const r = spawnSync(process.execPath, [join(FOUNDATION_ROOT, 'tools/install/install.mjs'), '--dry-run'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /yt-foundation/)
  assert.match(r.stdout, new RegExp(userSettingsPath(home).replaceAll('/', '\\/')))
  assert.equal(readdirSync(home).length, 0, 'the temp home is untouched')
})

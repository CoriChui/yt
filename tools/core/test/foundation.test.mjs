import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { FOUNDATION_ROOT, runtimeName, rtPaths, userSettingsPath } from '../lib/foundation.mjs'

test('rtPaths derives every runtime name from runtimeName', () => {
  const rt = runtimeName()
  const p = rtPaths()
  assert.equal(p.manifestDirName, `.${rt}-plugin`)
  assert.equal(p.instructionsFileName, `${rt.toUpperCase()}.md`)
  assert.equal(p.pluginDirsEnv, `${rt.toUpperCase()}_CODE_PLUGIN_DIRS`)
})

test('FOUNDATION_ROOT contains package.json', () => {
  assert.ok(existsSync(join(FOUNDATION_ROOT, 'package.json')))
})

test('the runtime word is not written literally in this repo', () => {
  let out = ''
  try {
    out = execFileSync('git', ['grep', '-i', '-n', '-I', '--untracked', runtimeName()], { cwd: FOUNDATION_ROOT, encoding: 'utf8' })
  } catch (e) {
    if (e.status !== 1) throw e // 1 means no match
  }
  assert.equal(out, '')
})

test('userSettingsPath is settings.json in the runtime folder of the given home', () => {
  assert.equal(userSettingsPath('/h'), `/h/.${runtimeName()}/settings.json`)
})

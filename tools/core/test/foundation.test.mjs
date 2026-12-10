import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { FOUNDATION_ROOT, runtimeName, rtPaths, userSettingsPath } from '../lib/foundation.mjs'
import { helperSettingLine } from '../lib/text-rules.mjs'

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
  // the one exception: the helper setting line in an agent's frontmatter (tools/core/lib/text-rules.mjs)
  const setting = helperSettingLine()
  const left = out.split('\n').filter((l) => l && !(/^agents\/[a-z-]+\.md:\d+:/.test(l) && setting.test(l.replace(/^[^:]+:\d+:/, ''))))
  assert.deepEqual(left, [])
})

test('userSettingsPath is settings.json in the runtime folder of the given home', () => {
  assert.equal(userSettingsPath('/h'), `/h/.${runtimeName()}/settings.json`)
})

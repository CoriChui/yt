import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { isOurProcess, readOurPid } from '../lib/pids.mjs'

test('a pid counts as ours only when its command line is the program we started', () => {
  assert.equal(isOurProcess('/opt/homebrew/bin/node /Users/me/yt/tools/rec/rec.mjs watch', 'watch'), true)
  assert.equal(isOurProcess('/opt/homebrew/bin/node /Users/me/my videos/tools/rec/rec.mjs watch', 'watch'), true)
  assert.equal(isOurProcess('/opt/homebrew/bin/node /Users/me/yt/tools/rec/rec.mjs start', 'watch'), false)
  assert.equal(isOurProcess('/Applications/Safari.app/Contents/MacOS/Safari', 'watch'), false)
  assert.equal(isOurProcess('caffeinate -dis', 'caffeinate'), true)
  assert.equal(isOurProcess('/usr/bin/caffeinate -dis', 'caffeinate'), true)
  assert.equal(isOurProcess('/usr/bin/vim caffeinate.txt', 'caffeinate'), false)
  assert.equal(isOurProcess('', 'caffeinate'), false)
  assert.equal(isOurProcess(null, 'watch'), false)
})

test('a pid file whose pid was reused by another program reads as no pid', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-rec-pids-'))
  const file = join(dir, 'caffeinate.pid')
  writeFileSync(file, '4242')
  const alive = (pid) => pid === 4242
  assert.equal(readOurPid(file, 'caffeinate', { alive, command: () => '/usr/bin/caffeinate -dis' }), 4242)
  assert.equal(readOurPid(file, 'caffeinate', { alive, command: () => '/Applications/Mail.app/Contents/MacOS/Mail' }), null)
  assert.equal(readOurPid(file, 'caffeinate', { alive: () => false, command: () => 'caffeinate -dis' }), null)
  assert.equal(readOurPid(join(dir, 'none.pid'), 'watch', { alive, command: () => '' }), null)
})

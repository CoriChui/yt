import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkPace } from '../../doctor/lib/checks.mjs'
import { loadConfig } from '../../core/lib/project.mjs'

const yt = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))

function video(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'yt pace ')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' } }))
  return { root, run: (...a) => spawnSync(process.execPath, [yt, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', HOME: root } }), read: () => JSON.parse(readFileSync(join(root, 'video.json'), 'utf8')) }
}

test('yt pace shows all three paces and the lead\'s pick, and says none is picked', (t) => {
  const v = video(t)
  const r = v.run('pace', '--pick', 'slow', '--because', 'the game needs time to read')
  assert.equal(r.status, 0, r.stderr)
  for (const w of ['fast', 'medium', 'slow']) assert.match(r.stdout, new RegExp(`^  ${w} `, 'm'))
  assert.match(r.stdout, /slow .*<- the lead's pick/)
  assert.match(r.stdout, /The lead's pick: slow, because the game needs time to read/)
  assert.match(r.stdout, /Not picked yet: the story check warns and uses medium/)
})

test('yt pace set needs the owner\'s words and writes pace and paceWhy', (t) => {
  const v = video(t)
  assert.notEqual(v.run('pace', 'set', 'slow').status, 0)
  assert.notEqual(v.run('pace', 'set', 'warp', '--words', 'x').status, 0)
  const r = v.run('pace', 'set', 'slow', '--words', 'slow, I cannot follow the game')
  assert.equal(r.status, 0, r.stderr)
  const j = v.read()
  assert.equal(j.pace, 'slow')
  assert.match(j.paceWhy, /^owner, \d{4}-\d{2}-\d{2}: "slow, I cannot follow the game"$/)
  assert.match(v.run('pace').stdout, /Picked now: slow/)
  assert.equal(v.run('pace', 'clear').status, 0)
  assert.equal(v.read().pace, undefined)
  assert.equal(v.read().paceWhy, undefined)
})

test('the doctor warns when no pace is picked and is quiet when one is', () => {
  const { config } = loadConfig(null)
  const w = checkPace(config)
  assert.equal(w.level, 'warn')
  assert.match(w.detail, /uses medium/)
  assert.equal(checkPace({ ...config, pace: 'fast' }).level, 'ok')
})

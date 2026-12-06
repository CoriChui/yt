// yt instagram from the command line: registered, usage, and the refusals that need no login or network.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveTool } from '../../yt/lib/dispatch.mjs'

const YT = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))
const run = (...args) => spawnSync(process.execPath, [YT, 'instagram', ...args], { encoding: 'utf8', cwd: '/', input: '' })

test('yt instagram is registered and listed in yt help', () => {
  assert.deepEqual(resolveTool('instagram'), { entry: 'instagram/instagram.mjs' })
  assert.match(spawnSync(process.execPath, [YT, 'help'], { encoding: 'utf8' }).stdout, /^ {2}instagram$/m)
})

test('--help shows the commands', () => {
  const r = run('--help')
  assert.equal(r.status, 0)
  for (const w of ['login', 'whoami', 'post', '--caption-file', '--cover-at', '--share-to-feed', '--dry-run', 'stats']) assert.match(r.stdout, new RegExp(w))
})

test('bad input is refused before any login is read', () => {
  assert.match(run('stats', 'abc').stderr, /is not a media id/)
  assert.match(run('post').stderr, /post takes one video file/)
  assert.match(run('post', 'a.mp4', '--nope').stderr, /unknown option --nope/)
  assert.match(run('post', 'a.mp4', '--dry-run', '--yes').stderr, /pick one/)
  assert.match(run('post', '/no/such.mp4', '--caption-file', 'c.txt').stderr, /no file/)
  assert.match(run('bogus').stderr, /unknown command bogus/)
  assert.match(run('publish', 'x').stderr, /yt instagram post/)
})

test('login without a terminal says it needs one and stores nothing', () => {
  const r = run('login')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /needs a terminal/)
  assert.match(r.stderr, /own terminal tab/)
  assert.doesNotMatch(r.stderr, /! yt/)
})

test('login and whoami do not load video.json: a video folder whose video.json fails the schema is no obstacle', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-ig-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ channel: 'agent-devlog', fromAnotherBranch: true }))
  for (const cmd of ['login', 'whoami']) {
    const r = spawnSync(process.execPath, [YT, 'instagram', cmd], { encoding: 'utf8', cwd: dir, input: '', env: { ...process.env, YT_PROJECT: dir } })
    assert.doesNotMatch(r.stderr, /video\.json/, `${cmd}: ${r.stderr}`)
  }
  const post = spawnSync(process.execPath, [YT, 'instagram', 'stats', '12345678'], { encoding: 'utf8', cwd: dir, input: '', env: { ...process.env, YT_PROJECT: dir } })
  assert.match(post.stderr, /video\.json/)
})

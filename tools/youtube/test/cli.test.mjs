// yt youtube from the command line: usage, the video id check, and a write refused without a terminal before any call.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveTool } from '../../yt/lib/dispatch.mjs'

const YT = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))
const run = (...args) => spawnSync(process.execPath, [YT, 'youtube', ...args], { encoding: 'utf8', cwd: '/', input: '' })

test('yt youtube is registered', () => {
  assert.deepEqual(resolveTool('youtube'), { entry: 'youtube/youtube.mjs' })
})

test('--help lists the reads and the writes', () => {
  const r = run('--help')
  assert.equal(r.status, 0)
  for (const w of ['login', 'whoami', 'audit', 'retention', 'reach', 'comments', 'reports', 'set-title', 'set-privacy', 'reply', 'set-channel-description', 'set-banner']) assert.match(r.stdout, new RegExp(w))
})

test('audit takes only --json', () => {
  const r = run('audit', 'v1')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /audit takes only --json/)
})

test('a bad video id is refused before anything else', () => {
  const r = run('retention', 'not an id')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /is not a video id/)
})

test('every write refuses without a terminal and says nothing was changed', () => {
  for (const args of [['set-title', 'abcdefghijk', 'New'], ['set-privacy', 'abcdefghijk', 'public'], ['set-thumbnail', 'abcdefghijk', 'x.png'], ['set-description', 'abcdefghijk', 'd.md'], ['set-captions', 'abcdefghijk', 'c.srt'], ['reports', 'create', 'channel_x_a1'], ['reply', 'UgxAbcdefghij', 'Thanks'], ['set-channel-description', 'd.md'], ['set-banner', 'b.png'], ['upload-private']]) {
    const r = run(...args)
    assert.equal(r.status, 1, args.join(' '))
    assert.match(r.stderr, /typed yes on a terminal/, args.join(' '))
  }
})

test('there is no public upload command; --yes skips the terminal check (it fails later on the missing login, not on the terminal)', () => {
  assert.match(run('upload', 'x.mp4').stderr, /only as Private/)
  const r = run('set-privacy', 'abcdefghijk', 'public', '--yes', '--channel', 'no-such-channel')
  assert.doesNotMatch(r.stderr, /typed yes on a terminal/)
  assert.match(run('set-title', 'abcdefghijk', 'x --yes').stderr, /--yes must be a word of its own/)
})

test('a --preview hidden inside another argument is refused', () => {
  const r = run('set-title', 'abcdefghijk', 'x --preview')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /--preview must be a word of its own/)
})

test('upload.json files outside the video folder are refused before anything is read', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const root = mkdtempSync(join(tmpdir(), 'ytv-'))
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' } }))
  mkdirSync(join(root, 'packaging'))
  writeFileSync(join(root, 'packaging', 'upload.json'), JSON.stringify({ title: 'T', description: '../../outside.md', thumbnail: '/etc/hosts.png' }))
  const inRoot = (...args) => spawnSync(process.execPath, [YT, 'youtube', ...args], { encoding: 'utf8', cwd: root, input: '', env: { ...process.env, YT_PROJECT: '' } })
  const d = inRoot('set-description', 'abcdefghijk', '--preview')
  assert.equal(d.status, 1)
  assert.match(d.stderr, /description .*outside the video folder/)
  const t = inRoot('set-thumbnail', 'abcdefghijk', '--preview')
  assert.equal(t.status, 1)
  assert.match(t.stderr, /thumbnail .*outside the video folder/)
})

test('reply checks its comment id before anything else', () => {
  const r = run('reply', 'not an id!', 'hi', '--preview')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /is not a comment id/)
  assert.match(run('reply', 'UgxAbcdefghij', '--preview').stderr, /needs a comment id and the reply text/)
})

test('the channel writes take one file and no video id', () => {
  assert.match(run('set-channel-description', '--preview').stderr, /set-channel-description needs a description file/)
  assert.match(run('set-banner', 'a.png', 'b.png', '--preview').stderr, /set-banner needs one image file/)
  assert.match(run('set-channel-description', '/no/such/file.md', '--preview').stderr, /no description file \/no\/such\/file\.md/)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { resolveTool, scoutArgsError, scoutChannel } from '../lib/dispatch.mjs'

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
  for (const name of ['find-outliers', 'add-pitches', 'verdict', 'suggest', 'made', 'shipped', 'wins']) {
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
  assert.equal(scoutArgsError(['sweep']), null)
  assert.equal(scoutArgsError(['sweep', '--fresh']), null)
  assert.equal(scoutArgsError(['wins']), null)
  assert.equal(scoutArgsError(['wins', '--json', '--days', '30']), null)
  assert.equal(scoutArgsError(['--channel', 'agent-devlog', 'sweep', '--fresh']), null)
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

function videoIn(channel) {
  const d = mkdtempSync(join(tmpdir(), 'yt-scout-video-'))
  writeFileSync(join(d, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, ...(channel ? { channel } : {}) }))
  return d
}

test('scoutChannel in a video folder passes the video channel unless the caller gave one', () => {
  const story = videoIn('story')
  assert.deepEqual(scoutChannel(['pack'], { cwd: story, env: {} }).args, ['--channel', 'story', 'pack'])
  assert.deepEqual(scoutChannel(['import-outliers', 'a.json'], { cwd: videoIn(null), env: {} }).args, ['--channel', 'agent-devlog', 'import-outliers', 'a.json'])
  assert.deepEqual(scoutChannel(['--channel', 'agent-devlog', 'pack'], { cwd: story, env: {} }).args, ['--channel', 'agent-devlog', 'pack'])
  assert.deepEqual(scoutChannel(['--summary'], { cwd: story, env: {} }).args, ['--summary'])
})

test('scoutChannel outside a video folder adds nothing', () => {
  const none = mkdtempSync(join(tmpdir(), 'yt-scout-none-'))
  const r = scoutChannel(['pack'], { cwd: none, env: {} })
  assert.deepEqual(r.args, ['pack'])
  assert.equal(r.error, null)
})

test('scoutChannel does not pass YT_CHANNEL on, and reports it', () => {
  const none = mkdtempSync(join(tmpdir(), 'yt-scout-none-'))
  const r = scoutChannel(['pack'], { cwd: none, env: { YT_CHANNEL: 'story', PATH: '/bin' } })
  assert.deepEqual(r.env, { PATH: '/bin' })
  assert.equal(r.ignoredEnv, 'story')
  // in an agent-devlog folder a leftover story export no longer sends the scout to story
  const ad = scoutChannel(['pack'], { cwd: videoIn(null), env: { YT_CHANNEL: 'story' } })
  assert.deepEqual(ad.args, ['--channel', 'agent-devlog', 'pack'])
  assert.equal('YT_CHANNEL' in ad.env, false)
})

test('scoutChannel refuses a folder whose video.json names no known channel', () => {
  const r = scoutChannel(['pack'], { cwd: videoIn('nope'), env: {} })
  assert.match(r.error, /nope/)
})

test('scoutChannel tells the scout which video folder it runs in (YT_VIDEO_ROOT) and drops a leftover export', () => {
  const v = videoIn('story')
  assert.equal(scoutChannel(['verdict', 'a', 'taken'], { cwd: v, env: {} }).env.YT_VIDEO_ROOT, v)
  assert.equal(scoutChannel(['--channel', 'story', 'verdict', 'a', 'taken'], { cwd: v, env: {} }).env.YT_VIDEO_ROOT, v)
  const none = mkdtempSync(join(tmpdir(), 'yt-scout-none-'))
  assert.equal('YT_VIDEO_ROOT' in scoutChannel(['pack'], { cwd: none, env: { YT_VIDEO_ROOT: '/old' } }).env, false)
})

test('yt scout runs idea-brief with one folder', () => {
  assert.equal(scoutArgsError(['idea-brief', '/tmp/x']), null)
  assert.match(scoutArgsError(['idea-brief']), /takes 1 argument/)
})

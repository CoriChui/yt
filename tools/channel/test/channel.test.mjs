// yt channel: the state of each channel and the CLI. Fake keychain, a temp home and fixture video folders only.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadChannelConfig } from '../../core/lib/project.mjs'
import { keychainHas } from '../../core/lib/keychain.mjs'
import { channelState } from '../lib/state.mjs'
import { runChannel } from '../channel.mjs'

const yt = join(fileURLToPath(new URL('../..', import.meta.url)), 'yt', 'yt.mjs')
const home = mkdtempSync(join(tmpdir(), 'yt-channel-home-'))
const none = { exists: () => false, keychain: () => false }

function capture(argv, deps = {}) {
  let out = '', err = ''
  const code = runChannel(argv, { cwd: home, env: {}, home, keychain: () => false, out: (s) => { out += s + '\n' }, err: (s) => { err += s + '\n' }, ...deps })
  return { code, out, err }
}

function videoFolder(channel) {
  const root = mkdtempSync(join(tmpdir(), 'yt-channel-video-'))
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, ...(channel ? { channel } : {}) }))
  return root
}

test('keychainHas asks security for the item without -w, so the secret is never read', () => {
  const calls = []
  assert.equal(keychainHas({ service: 's', account: 'a' }, (cmd, args) => { calls.push([cmd, args]); return '' }), true)
  assert.deepEqual(calls[0], ['security', ['find-generic-password', '-s', 's', '-a', 'a']])
  assert.equal(keychainHas({ service: 's', account: 'a' }, () => { throw new Error('x') }), false)
})

test('channelState for story: not signed in, no data, no own channel id', () => {
  const { config } = loadChannelConfig('story', { home })
  const s = channelState('story', { config, env: {}, ...none })
  assert.deepEqual(s, { id: 'story', name: 'Happy Nothingness', signedIn: false, ownChannelIdSet: false, data: false, legacy: [] })
})

test('channelState looks up the token under the channel account and reports signed in', () => {
  const { config } = loadChannelConfig('agent-devlog', { home })
  const asked = []
  const withId = { exists: (p) => p.endsWith('channel.env'), readText: () => 'OWN_CHANNEL_ID=UCfake\n' }
  const s = channelState('agent-devlog', { config, env: {}, ...withId, keychain: (item) => { asked.push(item); return true } })
  assert.equal(s.signedIn, true)
  assert.equal(s.ownChannelIdSet, true)
  assert.deepEqual(asked, [{ service: 'youtube-oauth-token', account: 'agentdevlog' }])
})

test('a token with no OWN_CHANNEL_ID is not signed in', () => {
  const { config } = loadChannelConfig('agent-devlog', { home })
  const s = channelState('agent-devlog', { config, env: {}, exists: () => false, keychain: () => true })
  assert.equal(s.signedIn, false)
  assert.equal(s.ownChannelIdSet, false)
  const empty = channelState('agent-devlog', { config, env: {}, exists: (p) => p.endsWith('channel.env'), readText: () => 'OWN_CHANNEL_ID=\n', keychain: () => true })
  assert.equal(empty.signedIn, false)
})

test('channelState sees data and old paths for agent-devlog', () => {
  const { config } = loadChannelConfig('agent-devlog', { home })
  const old = join(config.paths.outputBase, 'ideas')
  const s = channelState('agent-devlog', { config, env: {}, keychain: () => false, exists: (p) => p === old })
  assert.equal(s.data, true)
  assert.deepEqual(s.legacy, ['ideas'])
})

test('list shows story as not signed in and exits 0', () => {
  // nothing exists on disk as far as the data check goes, so a stray scout/data folder cannot change the line
  const r = capture(['list'], { exists: () => false })
  assert.equal(r.code, 0, r.err)
  const lines = r.out.trim().split('\n')
  assert.match(lines.find((l) => l.startsWith('story')), /^story {2}Happy Nothingness {2}not signed in {2}no data$/)
  assert.match(lines.find((l) => l.startsWith('agent-devlog')), /^agent-devlog {2}Agent Devlog {2}not signed in {2}(no )?data$/)
})

test('list says signed in when the keychain has the channel token', () => {
  const r = capture(['list'], { keychain: (item) => item.account === 'agentdevlog', exists: (p) => p.endsWith('agent-devlog/channel.env'), readText: () => 'OWN_CHANNEL_ID=UCfake\n' })
  assert.match(r.out, /^agent-devlog {2}Agent Devlog {2}signed in /m)
  assert.match(r.out, /^story .* not signed in /m)
})

test('no subcommand outside a video folder prints the default channel', () => {
  const r = capture([])
  assert.equal(r.code, 0)
  assert.equal(r.out.trim(), 'agent-devlog  Agent Devlog')
})

test('no subcommand in a story video folder prints story', () => {
  const r = capture([], { cwd: videoFolder('story') })
  assert.equal(r.out.trim(), 'story  Happy Nothingness')
})

test('path profile in a story video folder prints the story profile', () => {
  const r = spawnSync(process.execPath, [yt, 'channel', 'path', 'profile'], { cwd: videoFolder('story'), encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', HOME: home } })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout.trim(), join(FOUNDATION_ROOT, 'channels', 'story', 'profile.md'))
})

test('path rules is the foundation rules file; story ideas is the new per-channel path', () => {
  const cwd = videoFolder('story')
  assert.equal(capture(['path', 'rules'], { cwd }).out.trim(), join(FOUNDATION_ROOT, 'channels', 'story', 'rules.md'))
  assert.equal(capture(['path', 'ideas'], { cwd }).out.trim(), join(home, 'Movies', 'yt', 'channels', 'story', 'ideas'))
})

test('path for agent-devlog on old paths gives the old path', () => {
  const base = join(home, 'Movies', 'yt')
  mkdirSync(join(base, 'brand'), { recursive: true })
  writeFileSync(join(base, 'brand', 'a.txt'), 'x')
  const r = capture(['path', 'brand'])
  assert.equal(r.out.trim(), join(base, 'brand'))
})

test('path voice is the channel voice file; a channel without one exits 1 and says so', () => {
  assert.equal(capture(['path', 'voice']).out.trim(), join(FOUNDATION_ROOT, 'channels', 'agent-devlog', 'voice.md'))
  const none = capture(['path', 'voice'], { cwd: videoFolder('story') })
  assert.equal(none.code, 1)
  assert.match(none.err, /no voice\.md/)
})

test('path with an unknown key exits 1 and lists the keys; every named key resolves', () => {
  const r = capture(['path', 'nope'])
  assert.equal(r.code, 1)
  assert.match(r.err, /profile ideas brand ledger ranks rules voice scout-config scout-data/)
  for (const key of ['profile', 'ideas', 'brand', 'ledger', 'ranks', 'rules', 'voice', 'scout-config', 'scout-data']) {
    const k = capture(['path', key])
    assert.equal(k.code, 0, key)
    assert.match(k.out.trim(), /^\//, key)
  }
  assert.equal(capture(['path']).code, 1)
})

test('an unknown subcommand exits 1 with usage', () => {
  const r = capture(['frobnicate'])
  assert.equal(r.code, 1)
  assert.match(r.err, /usage: yt channel/)
})

test('yt channel report maps a recorded path under the old ideas folder to where migrate put it', () => {
  const h = mkdtempSync(join(tmpdir(), 'yt-channel-rep-'))
  const { config } = loadChannelConfig('agent-devlog', { home: h })
  const base = config.paths.outputBase
  const oldPath = join(base, 'ideas', '2026-11-01-a', 'report.html')
  const newPath = join(base, 'channels', 'agent-devlog', 'ideas', '2026-11-01-a', 'report.html')
  const only = (set) => ({ exists: (p) => set.includes(p) })
  assert.equal(capture(['report', oldPath], { home: h, ...only([newPath]) }).out.trim(), newPath)
  assert.equal(capture(['report', oldPath], { home: h, ...only([oldPath, newPath]) }).out.trim(), oldPath)
  assert.equal(capture(['report', oldPath], { home: h, ...only([]) }).out.trim(), oldPath)
  assert.equal(capture(['report'], { home: h }).code, 1)
})

// 20261124-185503-d84b: an empty video folder has no video.json to name its channel
test('--channel names the channel where no video.json does', () => {
  assert.match(capture(['--channel', 'story']).out, /^story  /)
  assert.match(capture(['path', 'rules', '--channel', 'story']).out, /channels\/story\/rules\.md\n$/)
  assert.match(capture(['--channel', 'story', 'path', 'profile']).out, /story/)
  assert.match(capture([]).out, /^agent-devlog  /)
})

test('--channel: an unknown id, a missing id, and a video folder of another channel are errors', () => {
  const bad = capture(['--channel', 'nope'])
  assert.equal(bad.code, 1)
  assert.match(bad.err, /nope/)
  assert.equal(capture(['--channel']).code, 1)
  const cwd = videoFolder('story')
  assert.match(capture(['--channel', 'story'], { cwd }).out, /^story  /)
  const other = capture(['--channel', 'agent-devlog'], { cwd })
  assert.equal(other.code, 1)
  assert.match(other.err, /this video folder is for story/)
})

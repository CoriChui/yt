// The doctor's channel checks run with a temp foundation root and a fake Keychain: no real Keychain, no real scout/.env.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { channelChecks } from '../lib/channel-checks.mjs'
import { channelState, ownChannelIdFor, readLegacyOwnChannelId, readOwnChannelId } from '../../channel/lib/state.mjs'
import { loadChannelConfig } from '../../core/lib/project.mjs'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const body = (id, account, quota, key) => JSON.stringify({ channel: { name: id, keychain: { youtube: { account, ...(key ? { key } : {}) }, scout: { service: `${id}-scout`, account: 'youtube-analytics' } }, paths: { ideas: '/x/ideas', brand: '/x/brand', ledger: '/x/l.jsonl', ranks: '/x/r.jsonl' }, quota } })
const YT = { projectQuota: 10000 }
const ID = 'UCsecretlegacyid0000wxyz'

function root({ legacyEnv, devlogEnv, storyEnv } = {}) {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'ytcc-'))
  for (const [id, account, quota] of [['agent-devlog', 'agentdevlog', 10000], ['story', 'story', 10000]]) {
    fs.mkdirSync(path.join(r, 'channels', id), { recursive: true })
    fs.writeFileSync(path.join(r, 'channels', id, 'config.json'), body(id, account, quota))
  }
  if (devlogEnv) fs.writeFileSync(path.join(r, 'channels', 'agent-devlog', 'channel.env'), devlogEnv)
  if (storyEnv) fs.writeFileSync(path.join(r, 'channels', 'story', 'channel.env'), storyEnv)
  if (legacyEnv !== undefined) { fs.mkdirSync(path.join(r, 'scout'), { recursive: true }); fs.writeFileSync(path.join(r, 'scout', '.env'), legacyEnv) }
  return r
}
const run = (r, keychain = () => true) => channelChecks(YT, { foundationRoot: r, keychain })

test('the channel checks include quota-shares and one channel-signin per channel', () => {
  const rs = run(root({ legacyEnv: `OWN_CHANNEL_ID=${ID}\n`, storyEnv: 'OWN_CHANNEL_ID=UCstory\n' }))
  assert.deepEqual(rs.map(r => [r.name, r.level]), [['quota-shares', 'warn'], ['channel-signin agent-devlog', 'ok'], ['channel-signin story', 'ok']])
})

test('inside a video folder only that channel gets a sign-in line; the quota share still counts every channel', () => {
  const rs = channelChecks(YT, { foundationRoot: root({ legacyEnv: `OWN_CHANNEL_ID=${ID}\n` }), keychain: () => true, only: 'agent-devlog' })
  assert.deepEqual(rs.map(r => [r.name, r.level]), [['quota-shares', 'warn'], ['channel-signin agent-devlog', 'ok']])
  assert.match(rs[0].detail, /story/)
})

test('both channels on one key is a warning; a key item of its own for story makes two projects and passes', () => {
  const r = root()
  assert.equal(run(r)[0].level, 'warn')
  fs.writeFileSync(path.join(r, 'channels', 'story', 'config.json'), body('story', 'story', 10000, { service: 'youtube-api-key', account: 'story' }))
  const q = run(r)[0]
  assert.equal(q.level, 'ok')
  assert.match(q.detail, /youtube-api-key\.story: story 10000/)
})

test('one channel over the project quota fails', () => {
  const r = root()
  fs.writeFileSync(path.join(r, 'channels', 'story', 'config.json'), body('story', 'story', 10001, { service: 'youtube-api-key', account: 'story' }))
  assert.equal(run(r)[0].level, 'fail')
})

test('agent-devlog counts as set from the legacy scout/.env, story never does, and the value is never printed', () => {
  const rs = run(root({ legacyEnv: `OWN_CHANNEL_ID=${ID}\n` }))
  const by = Object.fromEntries(rs.map(x => [x.name, x]))
  assert.equal(by['channel-signin agent-devlog'].level, 'ok')
  assert.equal(by['channel-signin story'].level, 'warn')
  assert.match(by['channel-signin story'].detail, /OWN_CHANNEL_ID is not set/)
  assert.ok(!JSON.stringify(rs).includes(ID))
})

test('agent-devlog with no id anywhere, or an empty legacy value, is not signed in; no token is not signed in either', () => {
  assert.equal(run(root({ legacyEnv: 'OWN_CHANNEL_ID=\n' }))[1].level, 'warn')
  assert.equal(run(root())[1].level, 'warn')
  assert.equal(run(root({ legacyEnv: `OWN_CHANNEL_ID=${ID}\n` }), () => false)[1].level, 'warn')
})

test('channelState and the login fallback use the legacy value for agent-devlog only', () => {
  const r = root({ legacyEnv: `OWN_CHANNEL_ID=${ID}\n`, storyEnv: '' })
  const cfg = (id) => loadChannelConfig(id, { foundationRoot: r }).config
  assert.equal(channelState('agent-devlog', { config: cfg('agent-devlog'), foundationRoot: r, keychain: () => true }).signedIn, true)
  assert.equal(channelState('story', { config: cfg('story'), foundationRoot: r, keychain: () => true }).signedIn, false)
  assert.equal(ownChannelIdFor('agent-devlog', { foundationRoot: r, env: {} }), ID)
  assert.equal(ownChannelIdFor('story', { foundationRoot: r, env: {} }), '')
})

test('the real doctor entry registers the channel checks', () => {
  const src = fs.readFileSync(path.join(FOUNDATION_ROOT, 'tools', 'doctor', 'doctor.mjs'), 'utf8')
  assert.match(src, /\.\.\.channelChecks\(config\.youtube, \{ only: root \? config\.channel\?\.id : undefined \}\)/)
})

test('an empty OWN_CHANNEL_ID line followed by another line is not set (channel.env and the legacy scout/.env)', () => {
  const multi = 'OWN_CHANNEL_ID=\nTELEGRAM_THREAD_ID=5\n'
  const r = root({ legacyEnv: multi, devlogEnv: multi, storyEnv: 'OWN_CHANNEL_ID=   \nTELEGRAM_THREAD_ID=5\n' })
  const cfg = (id) => loadChannelConfig(id, { foundationRoot: r }).config
  assert.equal(readOwnChannelId('agent-devlog', { foundationRoot: r }), '')
  assert.equal(readLegacyOwnChannelId('agent-devlog', { foundationRoot: r }), '')
  assert.equal(ownChannelIdFor('story', { foundationRoot: r, env: {} }), '')
  assert.equal(channelState('story', { config: cfg('story'), foundationRoot: r, keychain: () => true }).signedIn, false)
  assert.equal(channelState('agent-devlog', { config: cfg('agent-devlog'), foundationRoot: r, keychain: () => true }).signedIn, false)
  assert.equal(ownChannelIdFor('agent-devlog', { foundationRoot: r, env: {} }), '')
})

test('the real doctor entry registers the channel-rules-import check for a video folder', () => {
  const src = fs.readFileSync(path.join(FOUNDATION_ROOT, 'tools', 'doctor', 'doctor.mjs'), 'utf8')
  assert.match(src, /checkChannelRulesImport\(config\.channel\?\.id, readOrNull\(join\(root, rt\.instructionsFileName\)\)\)/)
})

// env-secrets: a secret-looking variable in scout/.env or a channel.env fails the doctor. Names only, never values.
import { envSecretCheck } from '../lib/channel-checks.mjs'

test('env-secrets fails on a secret-looking name with a value, naming file and variable but never the value', () => {
  const r = root({ legacyEnv: 'YOUTUBE_API_KEY=value-AAA-111\nTELEGRAM_BOT_TOKEN=value-BBB-222\nOWN_CHANNEL_ID=UCx\n# GITHUB_TOKEN=value-CCC\nGOOGLE_OAUTH_CLIENT_SECRET=\n', storyEnv: 'export DB_PASSWORD="value-DDD-444"\nTELEGRAM_THREAD_ID=5\n' })
  const c = envSecretCheck({ foundationRoot: r })
  assert.equal(c.name, 'env-secrets')
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /scout\/\.env: YOUTUBE_API_KEY, TELEGRAM_BOT_TOKEN/)
  assert.match(c.detail, /channels\/story\/channel\.env: DB_PASSWORD/)
  assert.doesNotMatch(c.detail, /GITHUB_TOKEN|OWN_CHANNEL_ID|CLIENT_SECRET|TELEGRAM_THREAD/)
  assert.doesNotMatch(JSON.stringify(c), /value-/)
  assert.match(c.fix, /Keychain/)
})

test('env-secrets is ok when the env files hold no secret-looking variable, or do not exist', () => {
  assert.equal(envSecretCheck({ foundationRoot: root() }).level, 'ok')
  assert.equal(envSecretCheck({ foundationRoot: root({ legacyEnv: 'OWN_CHANNEL_ID=UCx\nTZ_SCOUT=UTC\n', storyEnv: 'TELEGRAM_THREAD_ID=5\n' }) }).level, 'ok')
})

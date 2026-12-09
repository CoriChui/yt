import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_CHANNEL, ChannelError, listChannels, channelId, loadChannelLayer } from '../lib/channel.mjs'

function fakeFoundation(channels) {
  const root = mkdtempSync(join(tmpdir(), 'yt-channel-'))
  for (const [id, body] of Object.entries(channels)) {
    mkdirSync(join(root, 'channels', id), { recursive: true })
    if (body !== null) writeFileSync(join(root, 'channels', id, 'config.json'), typeof body === 'string' ? body : JSON.stringify(body))
  }
  return root
}
const BLOCK = { name: 'X', keychain: { youtube: { account: 'a' }, scout: { service: 's', account: 'b' } }, paths: { ideas: 'i', brand: 'b', ledger: 'l', ranks: 'r' }, quota: 1 }

test('the default channel is agent-devlog', () => {
  assert.equal(DEFAULT_CHANNEL, 'agent-devlog')
})

test('listChannels lists the real channels, sorted', () => {
  assert.deepEqual(listChannels(), ['agent-devlog', 'ai-commentary', 'ai-stories', 'story'])
})

test('listChannels skips folders without a config.json', () => {
  const root = fakeFoundation({ b: { channel: BLOCK }, a: { channel: BLOCK }, empty: null })
  assert.deepEqual(listChannels(root), ['a', 'b'])
})

test('channelId falls back to the default and names the known ids for an unknown one', () => {
  assert.equal(channelId(null), 'agent-devlog')
  assert.equal(channelId({}), 'agent-devlog')
  assert.equal(channelId({ channel: 'story' }), 'story')
  assert.throws(() => channelId({ channel: 'nope' }), e => e instanceof ChannelError && /agent-devlog, ai-commentary, ai-stories, story/.test(e.message) && /nope/.test(e.message))
})

test('loadChannelLayer returns the parsed layer', () => {
  const { layer, errors } = loadChannelLayer('story')
  assert.deepEqual(errors, [])
  assert.equal(layer.channel.quota, 10000)
})

test('loadChannelLayer reports outputBase, wrong types and bad JSON with the file path', () => {
  const root = fakeFoundation({
    a: { channel: BLOCK, paths: { outputBase: '/x' } },
    b: { channel: { ...BLOCK, quota: 'many' } },
    c: '{ nope',
  })
  for (const id of ['a', 'b', 'c']) {
    const { errors } = loadChannelLayer(id, { foundationRoot: root })
    assert.ok(errors.length > 0, id)
    assert.ok(errors.every(e => e.includes(join(root, 'channels', id, 'config.json'))), id)
  }
})

test('loadChannelLayer refuses an id that is not a plain channel id', () => {
  for (const id of ['../x', 'a/b', '', 'Story']) {
    const { layer, errors } = loadChannelLayer(id)
    assert.deepEqual(layer, {})
    assert.equal(errors.length, 1)
    assert.match(errors[0], /not a valid channel id/)
  }
})

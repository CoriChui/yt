// The voice clone's vendor client with a stubbed fetch and a stubbed Keychain: no network, no real key.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

import { loadConfig } from '../../core/lib/project.mjs'
import { checkOwnVoice, cloneConfig, keyMissingMessage, vendorClient } from '../lib/clone-vendor.mjs'

const { config } = loadConfig(null)
const defaults = JSON.parse(readFileSync(new URL('../../../config/defaults.json', import.meta.url), 'utf8'))
const FAKE = 'stub-key-0000'

/** A fetch stub: replies come from `reply(url, init)`; every call is kept. */
function stubFetch(reply) {
  const calls = []
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    const r = reply(String(url), init)
    const body = r.body ?? Buffer.alloc(0)
    const bytes = Buffer.isBuffer(body) ? body : Buffer.from(String(body))
    return {
      ok: r.status === 200,
      status: r.status,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      text: async () => String(body),
      json: async () => JSON.parse(String(body)),
    }
  }
  return { fetch, calls }
}

test('cloneConfig: the defaults from the spec, the cache expanded', () => {
  const c = cloneConfig(config)
  assert.equal(c.vendor, 'elevenlabs')
  assert.equal(defaults.voice.clone.voiceId, null, 'the foundation default names no voice')
  assert.deepEqual(c.keychain, { service: 'elevenlabs-api-key', account: null })
  assert.equal(c.read.model, 'eleven_v4')
  assert.deepEqual(defaults.voice.clone.read.settings, { stability: 0.45, similarity_boost: 0.8, style: 0.3, use_speaker_boost: true })
  assert.equal(c.revoice.model, 'eleven_multilingual_sts_v2')
  assert.deepEqual(c.revoice.settings, { stability: 0.65, similarity_boost: 0.55, style: 0, use_speaker_boost: false })
  assert.equal(c.revoice.maxGainDb, 12)
  assert.equal(config.voice.clone.revoice.maxGainDb, 12)
  assert.ok(config.voice.clone.why.maxGainDb, 'why.maxGainDb')
  assert.equal(c.format, 'wav_48000')
  assert.ok(!c.cache.startsWith('~'))
  assert.match(c.cache, /Library\/Caches\/yt\/voice\/clone$/)
  for (const k of ['vendor', 'voiceId', 'keychain', 'read', 'revoice', 'cache', 'format']) assert.ok(config.voice.clone.why[k], `why.${k}`)
})

test('the agent-devlog channel gives its videos the owner\'s professional voice on v4 (owner, 2026-11-23: "use this voice")', () => {
  const c = cloneConfig(config)
  assert.equal(c.voiceId, '0NqsNF4249vmfvET4hi3')
  assert.equal(c.read.model, 'eleven_v4')
  assert.deepEqual(c.read.settings, { stability: 0.5, similarity_boost: 0.85, style: 0, use_speaker_boost: true })
})

test('no key: one line naming service and account and the command, with no value in it', () => {
  const msg = keyMissingMessage({ service: 'elevenlabs-api-key', account: 'yt' })
  assert.match(msg, /service elevenlabs-api-key/)
  assert.match(msg, /account yt/)
  assert.match(msg, /security add-generic-password -s elevenlabs-api-key -a yt -w$/)
  assert.equal(msg.split('\n').length, 1)
  assert.match(keyMissingMessage({ service: 's', account: null }), /security add-generic-password -s s -a <account> -w$/)
})

test('a missing key fails the first call with that line, before any request', async () => {
  const { fetch, calls } = stubFetch(() => ({ status: 200, body: '{}' }))
  const client = vendorClient({ keychain: { service: 'svc', account: 'acct' }, fetch, secret: () => { throw new Error('no secret') } })
  await assert.rejects(client.voice('v1'), (e) => e.message === keyMissingMessage({ service: 'svc', account: 'acct' }))
  assert.equal(calls.length, 0)
})

test('speak: the JSON body, the key header, the voice and format in the URL; the key is read once', async () => {
  const { fetch, calls } = stubFetch(() => ({ status: 200, body: Buffer.from('RIFFdata') }))
  let reads = 0
  const client = vendorClient({ keychain: { service: 's', account: null }, fetch, secret: () => { reads++; return FAKE } })
  const body = { text: 'Hello.', model_id: 'eleven_v4', voice_settings: { stability: 0.45 } }
  const got = await client.speak('voice-1', body, 'wav_48000')
  await client.speak('voice-1', body, 'wav_48000')
  assert.ok(Buffer.isBuffer(got))
  assert.equal(got.toString(), 'RIFFdata')
  assert.equal(reads, 1)
  assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/text-to-speech/voice-1?output_format=wav_48000')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.headers['xi-api-key'], FAKE)
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(calls[0].init.body), body)
})

test('revoice: a multipart form with the audio, the model and the settings as a JSON string', async () => {
  const { fetch, calls } = stubFetch(() => ({ status: 200, body: Buffer.from('out') }))
  const client = vendorClient({ keychain: { service: 's', account: null }, fetch, secret: () => FAKE })
  await client.revoice('voice-1', Buffer.from('in'), { model: 'eleven_multilingual_sts_v2', settings: { stability: 0.65 } }, 'wav_48000')
  assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/voice-changer/voice-1?output_format=wav_48000')
  const form = calls[0].init.body
  assert.ok(form instanceof FormData)
  assert.equal(form.get('model_id'), 'eleven_multilingual_sts_v2')
  assert.deepEqual(JSON.parse(form.get('voice_settings')), { stability: 0.65 })
  assert.equal(form.get('remove_background_noise'), 'false')
  assert.equal(Buffer.from(await form.get('audio').arrayBuffer()).toString(), 'in')
})

test('revoice: a seed goes in the form; without one there is no seed field', async () => {
  const { fetch, calls } = stubFetch(() => ({ status: 200, body: Buffer.from('out') }))
  const client = vendorClient({ keychain: { service: 's', account: null }, fetch, secret: () => FAKE })
  await client.revoice('v', Buffer.from('in'), { model: 'm', settings: {}, seed: 7 }, 'wav_48000')
  await client.revoice('v', Buffer.from('in'), { model: 'm', settings: {} }, 'wav_48000')
  assert.equal(calls[0].init.body.get('seed'), '7')
  assert.equal(calls[1].init.body.get('seed'), null)
})

test('cloneConfig: revoice.seeds (line number to seed) defaults to none', () => {
  assert.deepEqual(cloneConfig({ voice: { clone: {} } }).revoice.seeds, {})
  assert.deepEqual(cloneConfig({ voice: { clone: { revoice: { seeds: { 12: 3 } } } } }).revoice.seeds, { 12: 3 })
})

test('a vendor error is one line with the status and the start of the body, never the key', async () => {
  const { fetch } = stubFetch(() => ({ status: 422, body: `{"detail":"bad text ${'x'.repeat(400)}"}` }))
  const client = vendorClient({ keychain: { service: 's', account: null }, fetch, secret: () => FAKE })
  await assert.rejects(client.speak('v', { text: 'a' }, 'wav_48000'), (e) => {
    assert.match(e.message, /^the voice service said HTTP 422: \{"detail":"bad text x+/)
    assert.ok(e.message.length < 300)
    assert.ok(!e.message.includes(FAKE))
    return true
  })
  const down = vendorClient({ keychain: { service: 's', account: null }, fetch: async () => { throw new Error(`refused ${FAKE}`) }, secret: () => FAKE })
  await assert.rejects(down.voice('v'), (e) => !e.message.includes(FAKE) && /could not reach the voice service/.test(e.message))
})

test('checkOwnVoice: a cloned voice passes; a stock voice and other kinds are refused; no voiceId names the key to set', async () => {
  const replyWith = (category) => vendorClient({ keychain: { service: 's', account: null }, secret: () => FAKE, fetch: stubFetch(() => ({ status: 200, body: JSON.stringify({ voice_id: 'v', name: 'Owner', category }) })).fetch })
  assert.deepEqual(await checkOwnVoice(replyWith('cloned'), 'v'), { name: 'Owner', category: 'cloned' })
  assert.deepEqual(await checkOwnVoice(replyWith('professional'), 'v'), { name: 'Owner', category: 'professional' })
  await assert.rejects(checkOwnVoice(replyWith('premade'), 'v'), /stock voice \(category premade\).*only the owner's own clone/)
  await assert.rejects(checkOwnVoice(replyWith('generated'), 'v'), /category generated.*only the owner's own clone/)
  await assert.rejects(checkOwnVoice(replyWith('cloned'), null), /voice\.clone\.voiceId is not set/)
})

test('checkOwnVoice: a professional voice is trained per model, so a model it is not trained for yet is refused before any line is read', async () => {
  const replyWith = (state) => vendorClient({ keychain: { service: 's', account: null }, secret: () => FAKE, fetch: stubFetch(() => ({ status: 200, body: JSON.stringify({ voice_id: 'v', name: 'Owner', category: 'professional', fine_tuning: { state } }) })).fetch })
  const ready = { eleven_multilingual_v2: 'fine_tuned', eleven_v4: 'fine_tuned' }
  assert.deepEqual(await checkOwnVoice(replyWith(ready), 'v', 'eleven_v4'), { name: 'Owner', category: 'professional' })
  await assert.rejects(checkOwnVoice(replyWith({ eleven_multilingual_v2: 'fine_tuned', eleven_v4: 'fine_tuning' }), 'v', 'eleven_v4'),
    /voice v is not trained for eleven_v4 yet \(fine_tuning\)\. Ready: eleven_multilingual_v2\. Wait, or set the model in voice\.clone to a ready one/)
  await assert.rejects(checkOwnVoice(replyWith({ eleven_v4: 'failed' }), 'v', 'eleven_v4'), /not trained for eleven_v4 yet \(failed\)\. Ready: none\./)
  // a model with no entry, no model named, or a record with no training state: nothing to go on, so it passes
  assert.equal((await checkOwnVoice(replyWith(ready), 'v', 'eleven_flash_v2_5')).category, 'professional')
  assert.equal((await checkOwnVoice(replyWith({ eleven_v4: 'queued' }), 'v')).category, 'professional')
  assert.equal((await checkOwnVoice(replyWith(undefined), 'v', 'eleven_v4')).category, 'professional')
})

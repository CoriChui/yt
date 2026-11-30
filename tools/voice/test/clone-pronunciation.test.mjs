// Pronunciation for the clone: config parsing and merging, the locators in the request, the cache key, the dictionary sync.
// Stubbed HTTP and a stubbed Keychain: no network, no real key.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { boothLines } from '../lib/booth-lines.mjs'
import { cloneConfig, vendorClient } from '../lib/clone-vendor.mjs'
import { mergePronunciation, syncDictionary, stateFile } from '../lib/clone-pronunciation.mjs'
import { readItems, runRead } from '../lib/clone.mjs'

const CAUGHT = { word: 'caught', phoneme: 'ˈkɑt', alphabet: 'ipa' }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-pron-'))
const baseCfg = (cache, pronunciation = [CAUGHT]) => ({
  cache, format: 'wav_48000', pronunciationName: 'yt-test', pronunciation: mergePronunciation(pronunciation),
  read: { model: 'eleven_v4', settings: { stability: 0.5 } },
})
const mk = (...texts) => boothLines({ name: 't', beats: texts.map((voice, i) => ({ label: `B${i}`, placeholder: 3, voice })) }, { config: { audio: { lead: 0.25, tail: 0.3 }, timeline: { fps: 30, width: 320, height: 180 } } })

function stubFetch(reply) {
  const calls = []
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init, body: init.body ? JSON.parse(init.body) : null })
    const r = reply(String(url), init)
    const body = r.json ? JSON.stringify(r.json) : (r.body ?? '')
    return { status: r.status ?? 200, text: async () => body, json: async () => JSON.parse(body), arrayBuffer: async () => Buffer.from(body) }
  }
  return { fetch, calls }
}

test('config: the channel list, a video adds and replaces by word, bad entries are named', () => {
  const merged = mergePronunciation([CAUGHT, { word: 'Nginx', alias: 'engine x' }], [{ word: 'CAUGHT', phoneme: 'kɔt' }, { word: 'sql', alias: 'sequel' }])
  assert.deepEqual(merged.map((r) => r.word), ['CAUGHT', 'Nginx', 'sql'])
  assert.equal(merged[0].phoneme, 'kɔt')
  assert.equal(merged[0].alphabet, 'ipa')
  assert.throws(() => mergePronunciation([{ word: 'x' }]), /either a "phoneme" or an "alias"/)
  assert.throws(() => mergePronunciation([{ word: 'x', phoneme: 'a', alias: 'b' }]), /not both/)
  assert.throws(() => mergePronunciation([{ word: 'x', phoneme: 'a', alphabet: 'xsampa' }]), /alphabet/)
  assert.deepEqual(mergePronunciation(undefined, undefined), [])
})

test('config: agent-devlog carries the caught rule with a why; cloneConfig reads pronunciationAdd', () => {
  const { config } = loadConfig(null)
  assert.deepEqual(cloneConfig(config).pronunciation.map((r) => r.word), ['caught'], 'the default channel is agent-devlog')
  const dev = JSON.parse(fs.readFileSync(new URL('../../../channels/agent-devlog/config.json', import.meta.url), 'utf8'))
  assert.deepEqual(dev.voice.clone.pronunciation, [CAUGHT])
  assert.match(dev.voice.clone.why.pronunciation, /2026-11-30/)
  const c = cloneConfig({ channel: { id: 'agent-devlog' }, voice: { clone: { pronunciation: [CAUGHT], pronunciationAdd: [{ word: 'sql', alias: 'sequel' }] } } })
  assert.equal(c.pronunciation.length, 2)
  assert.equal(c.pronunciationName, 'yt-agent-devlog')
})

test('cache key: changes only for lines that hold a listed word', () => {
  const lines = mk('We caught it.', 'Nothing special here.', 'Another plain line.')
  const cache = '/x'
  const none = readItems({ lines, cfg: baseCfg(cache, []), voiceId: 'v' })
  const some = readItems({ lines, cfg: baseCfg(cache), voiceId: 'v' })
  assert.notEqual(some[0].key, none[0].key, 'the line with "caught" gets a new key')
  assert.equal(some[1].key, none[1].key)
  assert.equal(some[2].key, none[2].key)
  // changing the rule changes the key again; a rule for an unrelated word leaves every key alone
  const other = readItems({ lines, cfg: baseCfg(cache, [{ ...CAUGHT, phoneme: 'kɔt' }]), voiceId: 'v' })
  assert.notEqual(other[0].key, some[0].key)
  const unrelated = readItems({ lines, cfg: baseCfg(cache, [CAUGHT, { word: 'zebra', alias: 'zee bra' }]), voiceId: 'v' })
  assert.deepEqual(unrelated.map((i) => i.key), some.map((i) => i.key))
  // whole words, any case
  const w = readItems({ lines: mk('Caught!', 'a caughtx b'), cfg: baseCfg(cache), voiceId: 'v' })
  assert.notEqual(w[0].key, readItems({ lines: mk('Caught!', 'a caughtx b'), cfg: baseCfg(cache, []), voiceId: 'v' })[0].key)
  assert.equal(w[1].key, readItems({ lines: mk('Caught!', 'a caughtx b'), cfg: baseCfg(cache, []), voiceId: 'v' })[1].key)
})

test('sync: creates once, then updates only when the rules change', async () => {
  const cache = tmp()
  const { fetch, calls } = stubFetch((url) => ({ json: url.endsWith('add-from-rules') ? { id: 'dict1', version_id: 'v1' } : { id: 'dict1', version_id: 'v2' } }))
  const client = vendorClient({ keychain: { service: 's', account: null }, fetch, secret: () => 'k' })
  const cfg = baseCfg(cache)
  const a = await syncDictionary({ client, cfg })
  assert.equal(a.action, 'created')
  assert.equal(calls.length, 1)
  assert.match(calls[0].url, /\/v1\/pronunciation-dictionaries\/add-from-rules$/)
  assert.equal(calls[0].body.name, 'yt-test')
  assert.deepEqual(calls[0].body.rules, [{ string_to_replace: 'caught', case_sensitive: false, word_boundaries: true, type: 'phoneme', phoneme: 'ˈkɑt', alphabet: 'ipa' }])
  assert.equal(calls[0].init.headers['xi-api-key'], 'k')
  assert.equal((await syncDictionary({ client, cfg })).action, 'unchanged')
  assert.equal(calls.length, 1, 'same rules: no call')
  const b = await syncDictionary({ client, cfg: baseCfg(cache, [CAUGHT, { word: 'sql', alias: 'sequel' }]) })
  assert.equal(b.action, 'updated')
  assert.equal(calls.length, 2)
  assert.match(calls[1].url, /\/pronunciation-dictionaries\/dict1\/set-rules$/)
  assert.equal(calls[1].body.rules.length, 2)
  assert.equal(JSON.parse(fs.readFileSync(stateFile(cache, 'yt-test'), 'utf8')).versionId, 'v2')
  assert.equal(await syncDictionary({ client, cfg: baseCfg(cache, []) }), null)
})

test('sync: a dictionary deleted at the service is made again', async () => {
  const cache = tmp()
  let n = 0
  const { fetch } = stubFetch((url) => (url.includes('set-rules') ? { status: 404, body: 'gone' } : { json: { id: `d${++n}`, version_id: 'v' } }))
  const client = vendorClient({ keychain: { service: 's', account: null }, fetch, secret: () => 'k' })
  await syncDictionary({ client, cfg: baseCfg(cache) })
  const r = await syncDictionary({ client, cfg: baseCfg(cache, [CAUGHT, { word: 'a', alias: 'b' }]) })
  assert.equal(r.action, 'created')
  assert.equal(r.id, 'd2')
})

test('read: every line sent carries the dictionary locators; a dry run sends nothing', async () => {
  const cache = tmp()
  const lines = mk('We caught it.', 'Plain line.')
  const sent = []
  const client = {
    voice: async () => ({ name: 'me', category: 'professional' }),
    createDictionary: async () => ({ id: 'dict1', version_id: 'v1' }),
    setRules: async () => { throw new Error('not expected') },
    speak: async (id, body) => { sent.push(body); return Buffer.from('x') },
  }
  const cfg = baseCfg(cache)
  const dry = await runRead({ lines, cfg, voiceId: 'v', outDir: path.join(cache, 'out'), dryRun: true, client })
  assert.equal(dry.toMake, 2)
  assert.equal(sent.length, 0)
  await runRead({ lines, cfg, voiceId: 'v', outDir: path.join(cache, 'out'), client, decode: () => new Float32Array(4800) })
  assert.equal(sent.length, 2)
  for (const b of sent) assert.deepEqual(b.pronunciation_dictionary_locators, [{ pronunciation_dictionary_id: 'dict1', version_id: 'v1' }])
  assert.equal(sent[0].model_id, 'eleven_v4')
  // no rules: no locators, no dictionary call
  const sent2 = []
  const c2 = { ...client, createDictionary: async () => { throw new Error('not expected') }, speak: async (id, b) => { sent2.push(b); return Buffer.from('x') } }
  await runRead({ lines, cfg: baseCfg(tmp(), []), voiceId: 'v', outDir: path.join(cache, 'o2'), client: c2, decode: () => new Float32Array(4800) })
  assert.equal(sent2.length, 2)
  assert.ok(sent2.every((b) => !('pronunciation_dictionary_locators' in b)))
})

test('read: only the line with a listed word is made again when a rule is added', async () => {
  const cache = tmp()
  const lines = mk('We caught it.', 'Plain line.')
  const sent = []
  const client = {
    voice: async () => ({ name: 'me', category: 'professional' }),
    createDictionary: async () => ({ id: 'd', version_id: 'v1' }),
    setRules: async () => ({ id: 'd', version_id: 'v2' }),
    speak: async (id, body) => { sent.push(body.text); return Buffer.from('x') },
  }
  const dec = () => new Float32Array(4800)
  await runRead({ lines, cfg: baseCfg(cache, []), voiceId: 'v', outDir: path.join(cache, 'o'), client, decode: dec })
  sent.length = 0
  await runRead({ lines, cfg: baseCfg(cache), voiceId: 'v', outDir: path.join(cache, 'o'), client, decode: dec })
  assert.deepEqual(sent, ['We caught it.'])
})

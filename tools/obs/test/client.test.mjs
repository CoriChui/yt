import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { createChapter, ObsError, obsRequests, readPasswordOnce, repointWindow, windowRegex } from '../lib/obs.mjs'
import { reach } from '../lib/reach.mjs'

const { config } = loadConfig(null)
const URL = 'ws://localhost:4455'

test('reach: connected is ok', async () => {
  assert.deepEqual(await reach(URL, { connect: async () => ({ ok: true }), obsRunning: () => true }), { ok: true })
})

test('reach: OBS closed, websocket off and a blocked port each say something different', async () => {
  const at = (code, running) => reach(URL, { connect: async () => ({ ok: false, code }), obsRunning: () => running })
  const closed = await at('ECONNREFUSED', false)
  assert.equal(closed.why, 'not-running')
  assert.match(closed.message, /OBS is not running/)
  const off = await at('ECONNREFUSED', true)
  assert.equal(off.why, 'websocket-off')
  assert.match(off.message, /websocket server is off/)
  for (const [code, running] of [['EPERM', true], ['EACCES', false], ['TIMEOUT', true]]) {
    const r = await at(code, running)
    assert.equal(r.why, 'blocked', code)
    assert.match(r.message, /can't reach OBS from here/)
    assert.match(r.message, /says nothing about whether OBS is recording/)
  }
})

// A stand-in for the browser-style WebSocket Node ships: `serve(msg, reply, close)` answers each message the client sends.
function fakeSocket(serve, { hello = {} } = {}) {
  const sent = []
  class Fake {
    constructor(url) {
      this.url = url
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ op: 0, d: { rpcVersion: 1, ...hello } }) }))
    }
    send(data) {
      const msg = JSON.parse(data)
      sent.push(msg)
      const reply = (op, d) => queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ op, d }) }))
      const close = code => queueMicrotask(() => this.onclose?.({ code }))
      serve(msg, reply, close)
    }
    close() {}
  }
  return { Fake, sent }
}

const ok = (msg, reply) => {
  if (msg.op === 1) reply(2, { negotiatedRpcVersion: 1 })
  if (msg.op === 6) reply(7, { requestType: msg.d.requestType, requestId: msg.d.requestId, requestStatus: { result: true, code: 100 }, responseData: { echo: msg.d.requestType } })
}

test('obsRequests: Hello, Identify with the auth string, then each request in order', async () => {
  const { Fake, sent } = fakeSocket(ok, { hello: { authentication: { challenge: 'ch', salt: 'sa' } } })
  const out = await obsRequests([['GetVersion'], ['GetSceneList']], { config, WebSocketImpl: Fake, readPassword: () => 'pw' })
  assert.deepEqual(out, [{ echo: 'GetVersion' }, { echo: 'GetSceneList' }])
  const sha = s => crypto.createHash('sha256').update(s).digest('base64')
  assert.equal(sent[0].op, 1)
  assert.equal(sent[0].d.authentication, sha(sha('pwsa') + 'ch'))
  assert.deepEqual(sent.slice(1).map(m => m.d.requestType), ['GetVersion', 'GetSceneList'])
})

test('obsRequests: the Keychain is read only when OBS asks for a password', async () => {
  const { Fake } = fakeSocket(ok)
  let reads = 0
  await obsRequests([['GetVersion']], { config, WebSocketImpl: Fake, readPassword: () => { reads++; return 'pw' } })
  assert.equal(reads, 0)
})

test('obsRequests: a failed request is an ObsError naming the request and the reason', async () => {
  const { Fake } = fakeSocket((msg, reply) => {
    if (msg.op === 1) reply(2, {})
    if (msg.op === 6) reply(7, { requestId: msg.d.requestId, requestStatus: { result: false, code: 600, comment: 'no such scene' } })
  })
  await assert.rejects(obsRequests([['SetCurrentProgramScene', { sceneName: 'x' }]], { config, WebSocketImpl: Fake }), e => e instanceof ObsError && e.message === 'SetCurrentProgramScene failed: no such scene')
})

test('obsRequests: a wrong password names the Keychain entry, never the value', async () => {
  const { Fake } = fakeSocket((msg, _reply, close) => { if (msg.op === 1) close(4009) }, { hello: { authentication: { challenge: 'c', salt: 's' } } })
  await assert.rejects(obsRequests([['GetVersion']], { config, WebSocketImpl: Fake, readPassword: () => 'secret-pw' }), e => {
    assert.ok(e instanceof ObsError)
    assert.match(e.message, /refused the websocket password/)
    assert.match(e.message, /service obs-websocket, account yt/)
    assert.doesNotMatch(e.message, /secret-pw/)
    return true
  })
})

test('obsRequests: no Keychain entry names the entry', async () => {
  const { Fake } = fakeSocket(ok, { hello: { authentication: { challenge: 'c', salt: 's' } } })
  const readPassword = () => { throw new Error('no secret in the Keychain for service obs-websocket, account yt') }
  await assert.rejects(obsRequests([['GetVersion']], { config, WebSocketImpl: Fake, readPassword }), /no OBS websocket password in the Keychain \(service obs-websocket, account yt\)/)
})

test('obsRequests: a connection error is explained by reach', async () => {
  class Broken { constructor() { queueMicrotask(() => this.onerror?.({})) } close() {} }
  await assert.rejects(obsRequests([['GetVersion']], { config, WebSocketImpl: Broken, explain: async () => "can't reach OBS from here" }), /can't reach OBS from here/)
})

test('obsRequests: a 1006 close before Identified is explained by reach, with or without an error first', async () => {
  class ErrorThenClose { constructor() { queueMicrotask(() => { this.onerror?.({}); this.onclose?.({ code: 1006 }) }) } close() {} }
  class CloseOnly { constructor() { queueMicrotask(() => this.onclose?.({ code: 1006 })) } close() {} }
  for (const WS of [ErrorThenClose, CloseOnly]) {
    await assert.rejects(obsRequests([['GetVersion']], { config, WebSocketImpl: WS, explain: async () => "can't reach OBS from here" }), /can't reach OBS from here/, WS.name)
  }
})

test('the Keychain password is read once per process for each entry; a failed read is tried again', () => {
  let reads = 0
  const read = () => { reads++; return 'pw' }
  const k = { service: 'yt-test-once', account: String(process.pid) }
  assert.equal(readPasswordOnce(k, read), 'pw')
  assert.equal(readPasswordOnce(k, read), 'pw')
  assert.equal(reads, 1)
  readPasswordOnce({ ...k, account: 'other' }, read)
  assert.equal(reads, 2)
  const failing = { service: 'yt-test-once', account: 'missing' }
  assert.throws(() => readPasswordOnce(failing, () => { throw new Error('none') }))
  assert.equal(readPasswordOnce(failing, read), 'pw')
})

test('createChapter sends CreateRecordChapter with the name', async () => {
  const { Fake, sent } = fakeSocket(ok)
  await createChapter('first test run', { config, WebSocketImpl: Fake })
  assert.deepEqual(sent[1].d, { requestType: 'CreateRecordChapter', requestId: '0', requestData: { chapterName: 'first test run' } })
})

test('the recording config validates, and a scene kind or window pattern that is wrong is named', () => {
  const base = { slug: 's', title: 'S', pitch: { id: 'p' } }
  assert.deepEqual(validate('video', { ...base, recording: { scenes: { App: { input: 'App window', kind: 'window', window: '^\\[Browser\\] App' } } } }), [])
  assert.notDeepEqual(validate('video', { ...base, recording: { scenes: { App: { input: 'App window', kind: 'camera' } } } }), [])
  assert.notDeepEqual(validate('video', { ...base, obs: { keychain: { service: 'obs-websocket' } } }), [], 'the keychain entry needs an account')
  assert.ok(config.obs.keychain.service && config.obs.keychain.account)
  assert.equal(config.recording.scenes[config.recording.liveScene].kind, 'window')
})

test('windowRegex fills in the session name, escaped, and falls back to <slug>-rec', () => {
  const scene = { kind: 'window', window: '^\\[Ghostty\\] {session}\\b' }
  assert.ok(windowRegex(scene, { slug: 'tiny.timer', recording: { session: null } }).test('[Ghostty] tiny.timer-rec | agent'))
  assert.ok(!windowRegex(scene, { slug: 'tiny.timer', recording: { session: null } }).test('[Ghostty] tinyXtimer-rec | agent'))
  // the owner's own window, named after the video, is not the recording window
  assert.ok(!windowRegex(scene, { slug: 'tiny.timer', recording: { session: null } }).test('[Ghostty] tiny.timer | agent'))
  assert.ok(windowRegex(scene, { slug: 's', recording: { session: 'rec' } }).test('[Ghostty] rec | agent'))
})

test('repointWindow points the input at the newest matching window without removing it', async () => {
  const calls = []
  const obs = async reqs => {
    calls.push(...reqs)
    return reqs.map(([type]) => (type === 'GetInputPropertiesListPropertyItems'
      ? { propertyItems: [{ itemEnabled: true, itemName: '[Browser] App', itemValue: 10 }, { itemEnabled: true, itemName: '[Browser] App', itemValue: 12 }, { itemEnabled: true, itemName: '[Other] x', itemValue: 30 }] }
      : type === 'GetInputSettings' ? { inputKind: 'screen_capture', inputSettings: { type: 1, window: 7 } }
      : {}))
  }
  const id = await repointWindow(obs, { input: 'App window', kind: 'window' }, /^\[Browser\] App/, { sleep: async () => {} })
  assert.equal(id, 12)
  assert.deepEqual(calls.map(c => c[0]), ['GetInputSettings', 'GetInputPropertiesListPropertyItems', 'SetInputSettings', 'SetInputSettings'])
  assert.deepEqual(calls[2][1].inputSettings, { type: 1, window: 0 })
  assert.deepEqual(calls[3][1].inputSettings, { type: 1, window: 12, show_cursor: false })
  assert.ok(!calls.some(c => /Remove/.test(c[0])))
  await assert.rejects(repointWindow(obs, { input: 'Screen', kind: 'display' }, /x/, { sleep: async () => {} }), /not a window capture/)
  await assert.rejects(repointWindow(obs, { input: 'App window', kind: 'window' }, /^\[None\]/, { sleep: async () => {} }), /no window matching/)
})

test('repointWindow refuses an input that is not a window capture in OBS, and never changes its type', async () => {
  for (const answer of [{ inputKind: 'browser_source', inputSettings: { url: 'x' } }, { inputKind: 'screen_capture', inputSettings: { type: 0 } }, { inputKind: 'screen_capture', inputSettings: {} }]) {
    const calls = []
    const obs = async reqs => { calls.push(...reqs); return reqs.map(([type]) => (type === 'GetInputSettings' ? answer : { propertyItems: [{ itemEnabled: true, itemName: 'App', itemValue: 3 }] })) }
    await assert.rejects(repointWindow(obs, { input: 'App window', kind: 'window' }, /App/, { sleep: async () => {} }), /is not a window capture in OBS/, JSON.stringify(answer))
    assert.ok(!calls.some(c => c[0] === 'SetInputSettings'), 'no settings change')
  }
})

test('a scene window pattern that is not a valid regex is named by the config loader', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'yt-obs-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 's', title: 'S', pitch: { id: 'p' }, recording: { scenes: { App: { input: 'App window', kind: 'window', window: '^[Browser' } } } }))
  const { errors } = loadConfig(dir, { lenient: true })
  assert.match(errors.join('\n'), /\/recording\/scenes\/App\/window is not a valid pattern/)
  assert.throws(() => loadConfig(dir), /recording\/scenes\/App\/window is not a valid pattern/)
})

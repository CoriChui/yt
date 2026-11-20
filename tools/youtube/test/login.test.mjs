// yt youtube login: loopback OAuth with PKCE. The browser opener and the local server are stubbed; the refresh token
// goes to the Keychain store and is never printed.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'

import { authUrl, loopback, pkcePair, runLogin } from '../lib/login.mjs'
import { CLIENT_SECRET, fakeFetch, fakeSecret, json, noSecretIn } from './fakes.mjs'

const NEW_REFRESH = '1//new-refresh-SECRET-9'
const OWN = 'UCownchannelid00000abcd'
const CHANNELS = 'https://www.googleapis.com/youtube/v3/channels'
const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

test('pkcePair makes a long verifier and its S256 challenge', () => {
  const { verifier, challenge } = pkcePair()
  assert.ok(verifier.length >= 43 && verifier.length <= 128)
  assert.match(verifier, /^[A-Za-z0-9_-]+$/)
  assert.equal(challenge, b64url(createHash('sha256').update(verifier).digest()))
  assert.notEqual(pkcePair().verifier, verifier)
})

test('authUrl asks for both scopes, offline access, consent, S256 and the state', () => {
  const u = new URL(authUrl({ clientId: 'cid.apps', redirect: 'http://127.0.0.1:5555', challenge: 'ch', state: 'st' }))
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  const q = u.searchParams
  assert.equal(q.get('client_id'), 'cid.apps')
  assert.equal(q.get('redirect_uri'), 'http://127.0.0.1:5555')
  assert.equal(q.get('response_type'), 'code')
  assert.equal(q.get('scope'), 'https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/youtube.force-ssl https://www.googleapis.com/auth/yt-analytics.readonly')
  assert.equal(q.get('code_challenge'), 'ch')
  assert.equal(q.get('code_challenge_method'), 'S256')
  assert.equal(q.get('state'), 'st')
  assert.equal(q.get('access_type'), 'offline')
  assert.equal(q.get('prompt'), 'consent')
  assert.ok(!u.href.includes(CLIENT_SECRET))
})

/** A fake loopback: the opener reads the state from the auth URL and the "browser" comes back with `reply(state)`. */
function fakeFlow(reply) {
  let resolve
  const got = new Promise((r) => { resolve = r })
  const listen = async () => ({ redirect: 'http://127.0.0.1:5555', waitForQuery: () => got, close: () => {} })
  const opened = []
  const open = (url) => {
    opened.push(url)
    resolve(reply(new URL(url).searchParams.get('state')))
  }
  return { listen, open, opened }
}

test('runLogin exchanges the code with the verifier and stores the refresh token, printing no secret', async () => {
  const stored = []
  let keychain = null
  const flow = fakeFlow((state) => ({ code: 'the-code', state }))
  const fetch = fakeFetch({ token: () => json(200, { access_token: 'ya29.x', refresh_token: NEW_REFRESH }), [CHANNELS]: () => json(200, { items: [{ id: OWN }] }) })
  const logs = []
  await runLogin({
    ownChannelId: OWN,
    secret: (item) => (item.service === 'youtube-oauth-token' ? keychain : fakeSecret()(item)),
    store: (item, v) => { stored.push(item); keychain = v },
    fetch, open: flow.open, listen: flow.listen, log: (m) => logs.push(m),
  })
  assert.equal(keychain, NEW_REFRESH)
  assert.deepEqual(stored, [{ service: 'youtube-oauth-token', account: 'agentdevlog' }])
  const form = new URLSearchParams(fetch.calls.find((c) => c.url.startsWith('https://oauth2.googleapis.com/token')).init.body)
  assert.equal(form.get('grant_type'), 'authorization_code')
  assert.equal(form.get('code'), 'the-code')
  assert.equal(form.get('redirect_uri'), 'http://127.0.0.1:5555')
  const challenge = new URL(flow.opened[0]).searchParams.get('code_challenge')
  assert.equal(challenge, b64url(createHash('sha256').update(form.get('code_verifier')).digest()))
  for (const l of logs) { noSecretIn(l); assert.ok(!l.includes(NEW_REFRESH)) }
  assert.match(logs.at(-1), /Logged in/)
})

test('a wrong state, a refused login or a reply with no refresh token stores nothing', async () => {
  const cases = [
    [(state) => ({ code: 'c', state: state + 'x' }), /state/],
    [() => ({ error: 'access_denied' }), /refused: access_denied/],
  ]
  for (const [reply, re] of cases) {
    const flow = fakeFlow(reply)
    let stored = false
    await assert.rejects(runLogin({ ownChannelId: OWN, secret: fakeSecret(), store: () => { stored = true }, fetch: fakeFetch({}), open: flow.open, listen: flow.listen, log: () => {} }), re)
    assert.equal(stored, false)
  }
  const flow = fakeFlow((state) => ({ code: 'c', state }))
  await assert.rejects(runLogin({ ownChannelId: OWN, secret: fakeSecret(), store: () => assert.fail('stored'), fetch: fakeFetch({ token: () => json(200, { access_token: 'a' }) }), open: flow.open, listen: flow.listen, log: () => {} }),
    /no refresh token/)
})

test('the real loopback listens on 127.0.0.1 and hands back the query from the redirect', async () => {
  const lb = await loopback({ timeoutMs: 5000 })
  assert.match(lb.redirect, /^http:\/\/127\.0\.0\.1:\d+$/)
  const waiting = lb.waitForQuery()
  await globalThis.fetch(`${lb.redirect}/favicon.ico`).then((r) => r.text())
  const r = await globalThis.fetch(`${lb.redirect}/?code=abc&state=s1`)
  assert.match(await r.text(), /You can close this tab/)
  assert.deepEqual(await waiting, { code: 'abc', state: 's1' })
  lb.close()
})

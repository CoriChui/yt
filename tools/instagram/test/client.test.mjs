// The client: the token from the Keychain as a header, the 7-day expiry warning, the user id, and errors with no secret in them.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { accountFor, expiryLine, instagramClient, itemsFor, parseTimes } from '../lib/client.mjs'
import { DAY, fakeFetch, fakeKeychain, G, ITEMS, json, noSecretIn, NOW, TOKEN } from './fakes.mjs'

const mk = (kc, routes, extra = {}) => {
  const fetch = fakeFetch(routes)
  const warnings = []
  return { c: instagramClient({ fetch, secret: kc.secret.bind(kc), items: ITEMS, now: () => NOW, warn: (m) => warnings.push(m), ...extra }), fetch, warnings }
}

test('the account comes from channel.keychain.instagram, else from the youtube account', () => {
  assert.equal(accountFor({ channel: { keychain: { youtube: { account: 'yt' } } } }), 'yt')
  assert.equal(accountFor({ channel: { keychain: { youtube: { account: 'yt' }, instagram: { account: 'ig' } } } }), 'ig')
  assert.throws(() => accountFor({ channel: { id: 'x', keychain: {} } }), /no channel.keychain.instagram.account/)
  assert.deepEqual(itemsFor({ channel: { keychain: { instagram: { account: 'ig', userId: '17841474576183412' } } } }), { token: { service: 'instagram-token', account: 'ig' }, times: { service: 'instagram-token-times', account: 'ig' }, user: { service: 'instagram-user-id', account: 'ig' }, appSecret: { service: 'instagram-app-secret', account: 'ig' }, userId: '17841474576183412', appId: null })
})

test('parseTimes reads issued:expires and nothing else', () => {
  assert.deepEqual(parseTimes('1790000000000:1795000000000'), { issued: 1790000000000, expires: 1795000000000, estimated: false })
  assert.deepEqual(parseTimes('1790000000000:1795000000000:est'), { issued: 1790000000000, expires: 1795000000000, estimated: true })
  assert.deepEqual(parseTimes('1790000000000:0'), { issued: 1790000000000, expires: null, estimated: false })
  assert.equal(parseTimes('x'), null)
  assert.equal(parseTimes(undefined), null)
})

test('a call sends the token as a Bearer header and never in the URL', async () => {
  const kc = fakeKeychain({ token: TOKEN, times: `${NOW - 5 * DAY}:${NOW + 55 * DAY}` })
  const { c, fetch } = mk(kc, { [`${G}me`]: () => json(200, { username: 'a' }) })
  assert.deepEqual(await c.graph('me', { params: { fields: 'username' } }), { username: 'a' })
  assert.equal(fetch.calls[0].init.headers.Authorization, `Bearer ${TOKEN}`)
  assert.ok(!fetch.calls[0].url.includes(TOKEN))
  assert.equal(fetch.calls.length, 1)
})

test('a token with under 7 days left warns once with the steps to regenerate; no refresh call is made', async () => {
  const kc = fakeKeychain({ token: TOKEN, times: `${NOW - 54 * DAY}:${NOW + 5 * DAY}` })
  const { c, fetch, warnings } = mk(kc, { [`${G}me`]: () => json(200, {}) })
  await c.graph('me')
  await c.graph('me')
  assert.equal(fetch.calls.length, 2)
  assert.ok(fetch.calls.every((x) => x.url.startsWith('https://graph.facebook.com/v27.0/')))
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /expires 2026-12-06 \(5 days left\).*Generate token.*yt instagram login/)
  assert.deepEqual(kc.stored, [])
})

test('a token with more than 7 days left, or one that never expires, does not warn', async () => {
  for (const times of [`${NOW - 2 * DAY}:${NOW + 58 * DAY}`, `${NOW - 2 * DAY}:0`]) {
    const { c, warnings } = mk(fakeKeychain({ token: TOKEN, times }), { [`${G}me`]: () => json(200, {}) })
    await c.graph('me')
    assert.deepEqual(warnings, [])
  }
})

test('expiryLine says the date, the days and the steps', () => {
  assert.equal(expiryLine({ issued: NOW, expires: null }, NOW), 'token expiry: never')
  assert.match(expiryLine({ issued: NOW, expires: NOW + 30 * DAY }, NOW), /^token expires 2026-12-31 \(30 days left\)$/)
  assert.match(expiryLine({ issued: NOW, expires: NOW - DAY }, NOW), /^token expired on 2026-11-30\. /)
  assert.match(expiryLine(null, NOW), /unknown/)
})

test('userId: the config wins, then the Keychain item, then the account assigned to the token', async () => {
  assert.equal(await mk(fakeKeychain({ token: TOKEN }), {}, { items: { ...ITEMS, userId: '111111' } }).c.userId(), '111111')
  assert.equal(await mk(fakeKeychain({ token: TOKEN, user: '222222' }), {}).c.userId(), '222222')
  const { c, fetch } = mk(fakeKeychain({ token: TOKEN }), { [`${G}me/assigned_instagram_accounts`]: () => json(200, { data: [{ id: '333333', username: 'a' }] }) })
  assert.equal(await c.userId(), '333333')
  assert.equal(await c.userId(), '333333')
  assert.equal(fetch.calls.length, 1)
})

test('userId: none or several assigned accounts is a clear error', async () => {
  const none = mk(fakeKeychain({ token: TOKEN }), { [`${G}me/assigned_instagram_accounts`]: () => json(200, { data: [] }) })
  await assert.rejects(none.c.userId(), /no Instagram account/)
  const two = mk(fakeKeychain({ token: TOKEN }), { [`${G}me/assigned_instagram_accounts`]: () => json(200, { data: [{ id: '1', username: 'a' }, { id: '2', username: 'b' }] }) })
  await assert.rejects(two.c.userId(), /assigned 2 Instagram accounts \(@a, @b\).*userId/)
})

test('an expired token says to log in again without calling anything', async () => {
  const kc = fakeKeychain({ token: TOKEN, times: `${NOW - 70 * DAY}:${NOW - DAY}` })
  const { c, fetch } = mk(kc, {})
  await assert.rejects(c.graph('me'), /run yt instagram login again/)
  assert.equal(fetch.calls.length, 0)
})

test('no token in the Keychain says to log in', async () => {
  const { c } = mk(fakeKeychain({}), {})
  await assert.rejects(c.graph('me'), /no Instagram login in the Keychain yet: run yt instagram login/)
})

test('an error reply keeps Meta\'s message and scrubs secrets; code 190 is a lapsed login', async () => {
  const kc = fakeKeychain({ token: TOKEN })
  const { c } = mk(kc, {
    [`${G}a`]: () => json(400, { error: { message: `bad value ${TOKEN}`, code: 100, error_subcode: 2207 } }),
    [`${G}b`]: () => json(400, { error: { message: 'Invalid OAuth access token', code: 190 } }),
  })
  await assert.rejects(c.graph('a'), (e) => /HTTP 400 \(code 100\/2207\): bad value <secret>/.test(e.message) && !e.message.includes(TOKEN))
  await assert.rejects(c.graph('b'), (e) => /run yt instagram login again/.test(e.message) && e.code === 190)
})

test('the upload goes only to rupload.facebook.com, with OAuth, offset and file_size headers', async () => {
  const kc = fakeKeychain({ token: TOKEN })
  const { c, fetch } = mk(kc, { 'https://rupload.facebook.com/': () => json(200, { success: true }) })
  const bytes = Buffer.from('abcd')
  assert.deepEqual(await c.rupload('https://rupload.facebook.com/ig-api-upload/v27.0/55', { bytes }), { success: true })
  assert.deepEqual(fetch.calls[0].init.headers, { Authorization: `OAuth ${TOKEN}`, offset: '0', file_size: '4' })
  await assert.rejects(c.rupload('https://evil.example/x', { bytes }), /refused to send the video anywhere/)
  assert.equal(fetch.calls.length, 1)
})

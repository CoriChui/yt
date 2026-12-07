// yt instagram login: hidden prompts (stubbed), the checks by use (/me, /me/permissions, the account) and the optional app secret.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hiddenPrompt, runLogin } from '../lib/login.mjs'
import { DAY, fakeFetch, fakeKeychain, G, ITEMS, json, noSecretIn, NOW, TOKEN } from './fakes.mjs'

const answers = (...a) => async () => a.shift()
const APP = '988721343902165'
const SECRET = 'APPSECRET-1'
const BAD400 = { error: { code: 100, message: '(#100) You must provide an app access token, or a user access token that is an owner or developer of the app' } }
const PERMS = { data: ['instagram_basic', 'instagram_content_publish', 'instagram_manage_insights'].map((permission) => ({ permission, status: 'granted' })) }
const ROUTES = {
  [`${G}me/permissions`]: () => json(200, PERMS),
  [`${G}me/assigned_instagram_accounts`]: () => json(200, { data: [{ id: '17841474576183412', username: 'agent_devlog' }] }),
  [`${G}me`]: (u, init) => { assert.equal(init.headers.Authorization, `Bearer ${TOKEN}`); return json(200, { id: '1', name: 'yt publish' }) },
  [`${G}17841474576183412`]: () => json(200, { id: '17841474576183412', username: 'agent_devlog', media_count: 0 }),
  [`${G}debug_token`]: () => json(400, BAD400), // Meta refuses a system-user token that checks itself
}
const go = async (routes, a, items = ITEMS) => {
  const kc = fakeKeychain()
  const out = []
  const fetch = fakeFetch(routes)
  const err = await runLogin({ items, ask: answers(...a), fetch, store: kc.store.bind(kc), secret: kc.secret.bind(kc), now: () => NOW, log: (l) => out.push(l) }).catch((e) => e)
  return { kc, out, fetch, err }
}
const expires = NOW + 60 * DAY

test('a system-user token is checked without /debug_token, stored with an estimated end, and never printed', async () => {
  const { kc, out, fetch, err } = await go(ROUTES, [TOKEN, ''])
  assert.ok(!(err instanceof Error), err?.message)
  assert.deepEqual(kc.stored, [['token', TOKEN], ['times', `${NOW}:${expires}:est`], ['user', '17841474576183412']])
  assert.match(out.join('\n'), /Logged in as @agent_devlog \(id 17841474576183412\)/)
  assert.match(out.join('\n'), /token expires about 2027-01-30 \(60 days from login, 60 days left\)/)
  noSecretIn(out.join())
  assert.ok(!fetch.calls.some((c) => c.url.includes('debug_token')))
  // the token only goes out in the Authorization header
  assert.ok(!fetch.calls.some((c) => c.url.includes(TOKEN) || String(c.init.body ?? '').includes(TOKEN)))
  assert.ok(fetch.calls.every((c) => c.init.headers.Authorization === `Bearer ${TOKEN}`))
})

test('the #100 debug_token refusal is never hit: no call to /debug_token without the app secret', async () => {
  const { err, fetch } = await go(ROUTES, [TOKEN])
  assert.ok(!(err instanceof Error))
  assert.equal(fetch.calls.filter((c) => c.url.includes('debug_token')).length, 0)
})

test('with the app secret, /debug_token runs with the app token in the header and gives the exact end and scopes', async () => {
  const exact = Math.floor((NOW + 59 * DAY) / 1000)
  const routes = {
    ...ROUTES,
    [`${G}debug_token`]: (u, init) => {
      assert.equal(init.method, 'POST')
      assert.equal(init.headers.Authorization, `Bearer ${APP}|${SECRET}`)
      assert.ok(!u.includes(TOKEN) && !u.includes(SECRET))
      assert.equal(new URLSearchParams(init.body).get('input_token'), TOKEN)
      return json(200, { data: { is_valid: true, expires_at: exact, scopes: ['instagram_basic', 'instagram_content_publish'] } })
    },
  }
  const { kc, out, err } = await go(routes, [TOKEN, SECRET, APP])
  assert.ok(!(err instanceof Error), err?.message)
  assert.deepEqual(kc.stored[1], ['times', `${NOW}:${exact * 1000}`])
  assert.deepEqual(kc.stored[3], ['appSecret', SECRET])
  assert.match(out.join('\n'), /token expires 2027-01-29 \(59 days left\)/)
  assert.match(out.join('\n'), /warning: the token lacks instagram_manage_insights/)
  assert.ok(!out.join().includes(SECRET))
})

test('an app secret that /debug_token refuses is a warning: the estimate is used and the secret is not stored', async () => {
  const { kc, out, err } = await go(ROUTES, [TOKEN, SECRET, APP])
  assert.ok(!(err instanceof Error), err?.message)
  assert.deepEqual(kc.stored.map((x) => x[0]), ['token', 'times', 'user'])
  assert.match(out.join('\n'), /warning: the app secret did not work with \/debug_token \(HTTP 400\)/)
  assert.match(out.join('\n'), /expires about/)
  assert.ok(!out.join().includes(SECRET))
})

test('when Instagram lists no account, the user id is asked for and checked', async () => {
  const none = { ...ROUTES, [`${G}me/assigned_instagram_accounts`]: () => json(200, { data: [] }) }
  const ok = await go(none, [TOKEN, '17841474576183412', ''])
  assert.deepEqual(ok.kc.stored[2], ['user', '17841474576183412'])
  const bad = await go(none, [TOKEN, 'abc'])
  assert.match(bad.err.message, /digits only/)
  assert.deepEqual(bad.kc.stored, [])
})

test('the user id from the channel config skips the account lookup', async () => {
  const r = await go(ROUTES, [TOKEN, ''], { ...ITEMS, userId: '17841474576183412' })
  assert.ok(!(r.err instanceof Error))
  assert.ok(!r.fetch.calls.some((c) => c.url.includes('assigned_instagram_accounts')))
})

test('several accounts, a rejected token, an unreadable account and an empty paste store nothing', async () => {
  const two = await go({ ...ROUTES, [`${G}me/assigned_instagram_accounts`]: () => json(200, { data: [{ id: '1', username: 'a' }, { id: '2', username: 'b' }] }) }, [TOKEN])
  assert.match(two.err.message, /2 Instagram accounts \(@a, @b\).*userId/)
  const rejected = await go({ ...ROUTES, [`${G}me`]: () => json(400, { error: { code: 190, message: `Invalid OAuth access token ${TOKEN}` } }) }, [TOKEN])
  assert.match(rejected.err.message, /did not accept the token \(HTTP 400\): Invalid OAuth access token <secret>/)
  const unreadable = await go({ ...ROUTES, [`${G}17841474576183412`]: () => json(400, { error: { code: 100, message: 'Unsupported get request' } }) }, [TOKEN])
  assert.match(unreadable.err.message, /would not show account 17841474576183412 .*Unsupported get request/)
  const nothing = await go({}, [''])
  assert.match(nothing.err.message, /no token typed/)
  for (const r of [two, rejected, unreadable, nothing]) {
    assert.deepEqual(r.kc.stored, [])
    noSecretIn(r.err.message)
  }
})

test('missing permissions are a warning, and a /me/permissions that fails is skipped', async () => {
  const lacking = { data: [{ permission: 'instagram_basic', status: 'granted' }] }
  const a = await go({ ...ROUTES, [`${G}me/permissions`]: () => json(200, lacking) }, [TOKEN, ''])
  assert.ok(!(a.err instanceof Error))
  assert.match(a.out.join('\n'), /warning: the token does not list instagram_content_publish, instagram_manage_insights \(posting may fail\)/)
  const b = await go({ ...ROUTES, [`${G}me/permissions`]: () => json(400, BAD400) }, [TOKEN, ''])
  assert.ok(!(b.err instanceof Error))
  assert.ok(!b.out.join('\n').includes('warning'))
})

test('a Keychain that does not keep the token is an error', async () => {
  await assert.rejects(runLogin({ items: ITEMS, ask: answers(TOKEN, ''), fetch: fakeFetch(ROUTES), store: () => {}, secret: () => 'other', now: () => NOW, log: () => {} }), /Keychain did not keep the login/)
})

test('without a terminal the hidden prompt says to use the owner\'s own terminal tab, not !', async () => {
  const err = await hiddenPrompt('x', { input: { isTTY: false } }).catch((e) => e)
  assert.match(err.message, /own terminal tab/)
  assert.doesNotMatch(err.message, /! yt/)
})

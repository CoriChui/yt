// The YouTube client: secrets from a stubbed Keychain, sent only as headers; one token refresh per run; units counted
// per Data API call; a lapsed login gives one sentence; no error or URL ever carries a secret.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { LOGIN_AGAIN, youtubeClient } from '../lib/client.mjs'
import { addUnits, readUsed } from '../lib/quota.mjs'
import { ACCESS, REFRESH, fakeFetch, fakeSecret, json, noSecretIn, tmpLedger } from './fakes.mjs'

const ledger = tmpLedger

test('a Data API read refreshes the token once, sends it as a bearer header and counts 1 unit', async () => {
  const fetch = fakeFetch({ 'https://www.googleapis.com/youtube/v3/channels': () => json(200, { items: [{ id: 'UC1' }] }) })
  const file = ledger()
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: file })
  const r1 = await c.data('channels.list', 'channels', { params: { part: 'snippet', mine: 'true' } })
  await c.data('channels.list', 'channels', { params: { part: 'snippet', mine: 'true' } })
  assert.equal(r1.items[0].id, 'UC1')
  const tokenCalls = fetch.calls.filter((x) => x.url.startsWith('https://oauth2'))
  assert.equal(tokenCalls.length, 1)
  const form = new URLSearchParams(tokenCalls[0].init.body)
  assert.equal(form.get('grant_type'), 'refresh_token')
  assert.equal(form.get('refresh_token'), REFRESH)
  const api = fetch.calls.find((x) => x.url.includes('/youtube/v3/'))
  assert.equal(api.url, 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true')
  assert.equal(api.init.headers.Authorization, `Bearer ${ACCESS}`)
  for (const x of fetch.calls) noSecretIn(x.url)
  assert.equal(readUsed(file), 2)
})

test('invalid_grant at the token endpoint says to log in again, in one sentence', async () => {
  const fetch = fakeFetch({ token: () => json(400, { error: 'invalid_grant', error_description: `Token has been expired or revoked. ${REFRESH}` }) })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: ledger() })
  await assert.rejects(c.data('channels.list', 'channels', { params: {} }), { message: LOGIN_AGAIN })
  assert.match(LOGIN_AGAIN, /yt youtube login/)
  assert.match(LOGIN_AGAIN, /7 days/)
})

test('no login in the Keychain names the command to run, and a missing client names the item', async () => {
  const c1 = youtubeClient({ fetch: fakeFetch({}), secret: fakeSecret({ 'youtube-oauth-token': null }), ledger: ledger() })
  await assert.rejects(c1.data('channels.list', 'channels', { params: {} }), /no YouTube login in the Keychain.*yt youtube login/)
  const c2 = youtubeClient({ fetch: fakeFetch({}), secret: fakeSecret({ 'youtube-oauth-client': null }), ledger: ledger() })
  await assert.rejects(c2.data('channels.list', 'channels', { params: {} }), /youtube-oauth-client/)
})

test('an API error gives the status, the reason and the message, with any echoed secret cut out', async () => {
  const fetch = fakeFetch({ 'https://www.googleapis.com/youtube/v3/videos': () => json(403, { error: { code: 403, message: `Nope ${ACCESS}`, errors: [{ reason: 'forbidden' }] } }) })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: ledger() })
  await assert.rejects(c.data('videos.list', 'videos', { params: { id: 'v' } }), (e) => {
    assert.match(e.message, /HTTP 403 \(forbidden\): Nope <secret>/)
    noSecretIn(e.message)
    assert.equal(e.status, 403)
    return true
  })
})

test('a 401 on a call is a lapsed login too', async () => {
  const fetch = fakeFetch({ 'https://www.googleapis.com/youtube/v3/videos': () => json(401, { error: { code: 401, message: 'Invalid Credentials', errors: [{ reason: 'authError' }] } }) })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: ledger() })
  await assert.rejects(c.data('videos.list', 'videos', { params: { id: 'v' } }), { message: LOGIN_AGAIN })
})

test('the quota warning fires once a run, above 80%', async () => {
  const file = ledger()
  addUnits(file, 'videos.update', 7990)
  const warnings = []
  const fetch = fakeFetch({ 'https://www.googleapis.com/youtube/v3/videos': () => json(200, { items: [] }) })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: file, warn: (m) => warnings.push(m) })
  await c.data('videos.update', 'videos', { method: 'PUT', params: { part: 'snippet' }, body: {} })
  await c.data('videos.list', 'videos', { params: {} })
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /8040 of 10000/)
})

test('a call that would pass the limit is refused before it is sent, and the units stay unspent', async () => {
  const file = ledger()
  addUnits(file, 'videos.list', 9980) // another program on the same project already spent these
  const fetch = fakeFetch({ 'https://www.googleapis.com/youtube/v3/videos': () => json(200, { items: [] }) })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: file })
  await assert.rejects(c.data('videos.update', 'videos', { method: 'PUT', params: { part: 'snippet' }, body: {} }), /would pass the 10000 units a day.*9980 used/)
  assert.equal(fetch.calls.filter((x) => x.url.includes('/youtube/v3/')).length, 0)
  assert.equal(readUsed(file), 9980)
  await c.data('videos.list', 'videos', { params: {} }) // 1 unit still fits
  assert.equal(readUsed(file), 9981)
})

test('the limit can be a channel quota below 10000', async () => {
  const file = ledger()
  addUnits(file, 'videos.list', 4990)
  const fetch = fakeFetch({ 'https://www.googleapis.com/youtube/v3/videos': () => json(200, { items: [] }) })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: file, limit: 5000 })
  await assert.rejects(c.data('videos.update', 'videos', { method: 'PUT', params: { part: 'snippet' }, body: {} }), /would pass the 5000 units a day/)
})

test('an unknown Data API method is refused before any call, so every call is counted', async () => {
  const fetch = fakeFetch({})
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: ledger() })
  await assert.rejects(c.data('search.list', 'search', { params: {} }), /no quota cost known for search.list/)
  assert.equal(fetch.calls.length, 0)
})

test('analytics and reporting calls use the bearer header and are not counted; downloads stay on the reporting host', async () => {
  const file = ledger()
  const fetch = fakeFetch({
    'https://youtubeanalytics.googleapis.com/v2/reports': () => json(200, { rows: [[1, 2]] }),
    'https://youtubereporting.googleapis.com/v1/jobs': () => json(200, { jobs: [] }),
    'https://youtubereporting.googleapis.com/v1/media/': () => ({ status: 200, ok: true, text: async () => 'a,b\n1,2\n' }),
  })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: file })
  assert.deepEqual((await c.analytics({ ids: 'channel==MINE', metrics: 'views' })).rows, [[1, 2]])
  assert.deepEqual(await c.reporting('jobs'), { jobs: [] })
  assert.equal(await c.download('https://youtubereporting.googleapis.com/v1/media/CHANNEL/x?alt=media'), 'a,b\n1,2\n')
  await assert.rejects(c.download('https://evil.example/x'), /only downloads from youtubereporting.googleapis.com/)
  for (const x of fetch.calls.filter((y) => !y.url.startsWith('https://oauth2'))) assert.equal(x.init.headers.Authorization, `Bearer ${ACCESS}`)
  assert.equal(fs.existsSync(file), false)
})

test('scrub takes control characters out of text from outside (a login error, a reply)', async () => {
  const { scrub } = await import('../lib/client.mjs')
  assert.equal(scrub('access_denied\u001b[2J\u009bx', []), 'access_denied [2J x')
})

// Per-channel Keychain items: a channel config may name its own OAuth client, API key and refresh token items.
import { ACCOUNT, ITEMS, itemsFor } from '../lib/client.mjs'

test('itemsFor defaults to the shared client and key items and the channel account for the token', () => {
  const it = itemsFor({ channel: { id: 'x', keychain: { youtube: { account: 'acct' } } } })
  assert.deepEqual(it.client, { service: ITEMS.client, account: ACCOUNT })
  assert.deepEqual(it.key, { service: ITEMS.key, account: ACCOUNT })
  assert.deepEqual(it.token, { service: ITEMS.token, account: 'acct' })
})

test('itemsFor takes the items the channel config names', () => {
  const youtube = { account: 'acct', client: { service: 'c-svc', account: 'c-acct' }, key: { service: 'k-svc', account: 'k-acct' }, token: { service: 't-svc', account: 't-acct' } }
  const it = itemsFor({ channel: { id: 'x', keychain: { youtube } } })
  assert.deepEqual(it.client, { service: 'c-svc', account: 'c-acct' })
  assert.deepEqual(it.key, { service: 'k-svc', account: 'k-acct' })
  assert.deepEqual(it.token, { service: 't-svc', account: 't-acct' })
})

test('the client reads the channel items for the OAuth client and the refresh token', async () => {
  const asked = []
  const secret = (item) => {
    asked.push(`${item.service}/${item.account}`)
    if (item.service === 'c-svc') return JSON.stringify({ installed: { client_id: 'cid', client_secret: 'csec' } })
    if (item.service === 't-svc') return 'refresh-x'
    throw new Error('no secret')
  }
  const fetch = fakeFetch({ token: () => json(200, { access_token: ACCESS }), 'https://www.googleapis.com/youtube/v3/channels': () => json(200, { items: [] }) })
  const items = itemsFor({ channel: { keychain: { youtube: { account: 'a', client: { service: 'c-svc', account: 'c-acct' }, token: { service: 't-svc', account: 't-acct' } } } } })
  const c = youtubeClient({ fetch, secret, ledger: ledger(), items })
  await c.data('channels.list', 'channels', { params: {} })
  assert.deepEqual(asked, ['c-svc/c-acct', 't-svc/t-acct'])
})

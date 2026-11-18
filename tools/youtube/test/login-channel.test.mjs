// Sign-in per channel: the token is checked against the channel's own id before anything reaches the Keychain, and
// each channel keeps its own Keychain account. Fake fetch and fake Keychain only; no real login, no network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { readOwnChannelId, ownChannelIdFor } from '../../channel/lib/state.mjs'
import { loadChannelConfig } from '../../core/lib/project.mjs'
import { ACCOUNT, ITEMS, accountFor, youtubeClient } from '../lib/client.mjs'
import { checkTokenChannel, runLogin } from '../lib/login.mjs'
import { readUsed } from '../lib/quota.mjs'
import { ACCESS, CLIENT_SECRET, REFRESH, fakeFetch, json, tmpLedger } from './fakes.mjs'

const NEW_REFRESH = '1//new-refresh-SECRET-9'
const OWN = 'UCownchannelid00000abcd'
const OTHER = 'UCotherchannelid0000wxyz'
const CH = 'https://www.googleapis.com/youtube/v3/channels'
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ytlc-'))
const cfg = (id) => loadChannelConfig(id, { home }).config

function flow() {
  let resolve
  const got = new Promise((r) => { resolve = r })
  const state = { opened: 0, listened: 0 }
  return {
    state,
    listen: async () => { state.listened++; return { redirect: 'http://127.0.0.1:5555', waitForQuery: () => got, close: () => {} } },
    open: (url) => { state.opened++; resolve({ code: 'the-code', state: new URL(url).searchParams.get('state') }) },
  }
}

function harness({ channelIds = [OWN] } = {}) {
  const f = flow()
  const stored = []
  const fetch = fakeFetch({
    token: () => json(200, { access_token: ACCESS, refresh_token: NEW_REFRESH }),
    [CH]: () => json(200, { items: channelIds.map((id) => ({ id })) }),
  })
  const secret = ({ service, account }) => {
    if (service === ITEMS.client) {
      assert.equal(account, ACCOUNT, 'the OAuth client stays one shared item')
      return JSON.stringify({ installed: { client_id: 'cid.apps', client_secret: CLIENT_SECRET } })
    }
    const hit = stored.find((s) => s.item.service === service && s.item.account === account)
    if (hit) return hit.value
    throw new Error('no secret')
  }
  const store = (item, value) => stored.push({ item, value })
  return { f, stored, fetch, secret, store }
}

const run = (h, config, ownChannelId, extra = {}) => {
  const logs = []
  const p = runLogin({ config, ownChannelId, secret: h.secret, store: h.store, fetch: h.fetch, open: h.f.open, listen: h.f.listen, log: (m) => logs.push(m), ...extra })
  return { p, logs }
}

test('accountFor reads the channel config; agent-devlog keeps agentdevlog and the constant matches', () => {
  assert.equal(accountFor(cfg('agent-devlog')), 'agentdevlog')
  assert.equal(accountFor(cfg('agent-devlog')), ACCOUNT)
  assert.equal(accountFor(cfg('story')), 'story')
  assert.throws(() => accountFor({ channel: { id: 'x' } }), /keychain/)
})

test('a login for another channel is refused and nothing is written to the Keychain', async () => {
  const h = harness({ channelIds: [OTHER] })
  const { p, logs } = run(h, cfg('story'), OWN)
  await assert.rejects(p, (e) => {
    assert.match(e.message, /the login is for channel …wxyz, but this channel is …abcd: sign in again and pick the right channel/)
    assert.ok(!e.message.includes(OWN) && !e.message.includes(OTHER), 'only the last 4 characters')
    assert.ok(!e.message.includes(ACCESS) && !e.message.includes(NEW_REFRESH))
    return true
  })
  assert.deepEqual(h.stored, [])
  for (const l of logs) assert.ok(!l.includes(OWN) && !l.includes(OTHER) && !l.includes(NEW_REFRESH))
})

test('a login with no channel at all is refused and nothing is written', async () => {
  const h = harness({ channelIds: [] })
  await assert.rejects(run(h, cfg('story'), OWN).p, /no channel/)
  assert.deepEqual(h.stored, [])
})

test('a matching login stores the token under the channel\'s own account', async () => {
  const h = harness()
  const { p, logs } = run(h, cfg('story'), OWN)
  await p
  assert.deepEqual(h.stored, [{ item: { service: 'youtube-oauth-token', account: 'story' }, value: NEW_REFRESH }])
  const call = h.fetch.calls.find((c) => c.url.startsWith(CH))
  assert.equal(new URL(call.url).searchParams.get('mine'), 'true')
  assert.equal(new URL(call.url).searchParams.get('part'), 'id')
  assert.equal(call.init.headers.Authorization, `Bearer ${ACCESS}`)
  for (const l of logs) assert.ok(!l.includes(OWN) && !l.includes(NEW_REFRESH))
})

test('agent-devlog still stores under account agentdevlog, so the existing sign-in keeps working', async () => {
  const h = harness()
  await run(h, cfg('agent-devlog'), OWN).p
  assert.deepEqual(h.stored.map((s) => s.item), [{ service: 'youtube-oauth-token', account: 'agentdevlog' }])
})

test('an empty OWN_CHANNEL_ID refuses before the browser, the server or any fetch', async () => {
  for (const empty of ['', '  ', undefined]) {
    const h = harness()
    await assert.rejects(run(h, cfg('story'), empty).p, /set OWN_CHANNEL_ID in channels\/story\/channel\.env first/)
    assert.equal(h.f.state.opened + h.f.state.listened, 0)
    assert.equal(h.fetch.calls.length, 0)
    assert.deepEqual(h.stored, [])
  }
})

test('checkTokenChannel makes one channels.list call and counts 1 unit in the ledger', async () => {
  const ledger = tmpLedger()
  const fetch = fakeFetch({ [CH]: () => json(200, { items: [{ id: OWN }] }) })
  await checkTokenChannel({ fetch, accessToken: ACCESS, ownChannelId: OWN, ledger })
  assert.equal(fetch.calls.length, 1)
  assert.equal(readUsed(ledger), 1)
})

test('checkTokenChannel error for a refused call carries no token', async () => {
  const fetch = fakeFetch({ [CH]: () => json(403, { error: { message: `bad ${ACCESS}` } }) })
  await assert.rejects(checkTokenChannel({ fetch, accessToken: ACCESS, ownChannelId: OWN }), (e) => !e.message.includes(ACCESS) && /403/.test(e.message))
})

test('the client reads the channel\'s own token account and the shared OAuth client account', async () => {
  const seen = []
  const secret = ({ service, account }) => {
    seen.push([service, account])
    return service === ITEMS.client ? JSON.stringify({ installed: { client_id: 'c', client_secret: CLIENT_SECRET } }) : REFRESH
  }
  const c = youtubeClient({ fetch: fakeFetch({}), secret, account: 'story' })
  await c.token()
  assert.deepEqual(seen, [[ITEMS.client, ACCOUNT], [ITEMS.token, 'story']])
})

test('own channel id: channel.env first; only agent-devlog falls back to the env; the value is never required in the file for the fallback', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ytlc-root-'))
  fs.mkdirSync(path.join(root, 'channels', 'story'), { recursive: true })
  fs.mkdirSync(path.join(root, 'channels', 'agent-devlog'), { recursive: true })
  fs.writeFileSync(path.join(root, 'channels', 'story', 'channel.env'), `# note\nOWN_CHANNEL_ID="${OWN}"\n`)
  assert.equal(readOwnChannelId('story', { foundationRoot: root }), OWN)
  assert.equal(ownChannelIdFor('story', { foundationRoot: root, env: { OWN_CHANNEL_ID: OTHER } }), OWN)
  assert.equal(ownChannelIdFor('agent-devlog', { foundationRoot: root, env: { OWN_CHANNEL_ID: OTHER } }), OTHER)
  assert.equal(ownChannelIdFor('agent-devlog', { foundationRoot: root, env: {} }), '')
  fs.rmSync(path.join(root, 'channels', 'story', 'channel.env'))
  assert.equal(ownChannelIdFor('story', { foundationRoot: root, env: { OWN_CHANNEL_ID: OTHER } }), '')
})

test('login reads and writes the items the channel config names', async () => {
  const f = flow()
  const stored = []
  const asked = []
  const fetch = fakeFetch({
    token: () => json(200, { access_token: ACCESS, refresh_token: NEW_REFRESH }),
    [CH]: () => json(200, { items: [{ id: OWN }] }),
  })
  const secret = ({ service, account }) => {
    asked.push(`${service}/${account}`)
    if (service === 'c-svc') return JSON.stringify({ installed: { client_id: 'cid.apps', client_secret: CLIENT_SECRET } })
    const hit = stored.find((s) => s.item.service === service && s.item.account === account)
    if (hit) return hit.value
    throw new Error('no secret')
  }
  const config = { channel: { id: 'sep', keychain: { youtube: { account: 'sep', client: { service: 'c-svc', account: 'c-acct' }, token: { service: 't-svc', account: 't-acct' } } } } }
  await runLogin({ config, ownChannelId: OWN, fetch, secret, store: (item, value) => stored.push({ item, value }), open: f.open, listen: f.listen, log: () => {} })
  assert.deepEqual(stored.map((s) => s.item), [{ service: 't-svc', account: 't-acct' }])
  assert.ok(asked.includes('c-svc/c-acct'))
})

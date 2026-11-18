// yt youtube login: the browser login for the channel (OAuth for installed apps, loopback redirect, PKCE). It opens the
// browser, waits on 127.0.0.1 at a free port for the redirect, swaps the code for tokens and stores the refresh token in
// the Keychain. Nothing secret is printed. The opener, the server, fetch and the Keychain are injectable for tests.
import { createHash, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import http from 'node:http'

import { keychainSecret, keychainStore } from '../../core/lib/keychain.mjs'
import { ACCOUNT, DATA, ITEMS, SCOPES, TOKEN_URL, UNITS, accountFor, itemsFor, readOAuthClient, scrub } from './client.mjs'
import { addUnits } from './quota.mjs'

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** A PKCE verifier (64 characters) and its S256 challenge. */
export function pkcePair(rand = randomBytes) {
  const verifier = b64url(rand(48))
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) }
}

export function authUrl({ clientId, redirect, challenge, state }) {
  const q = new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '),
    code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent',
  })
  return `${AUTH}?${q}`
}

/** A one-shot server on 127.0.0.1 at a free port: { redirect, waitForQuery(), close() }. Gives up after timeoutMs. */
export function loopback({ timeoutMs = 5 * 60 * 1000 } = {}) {
  return new Promise((resolveServer, rejectServer) => {
    let done
    const got = new Promise((resolve, reject) => { done = { resolve, reject } })
    const server = http.createServer((req, res) => {
      const q = Object.fromEntries(new URL(req.url, 'http://127.0.0.1').searchParams)
      const final = 'code' in q || 'error' in q
      res.writeHead(final ? 200 : 404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(final ? ('code' in q ? 'Done. You can close this tab.' : 'The login did not finish.') : '')
      if (final) done.resolve(q)
    })
    const timer = setTimeout(() => done.reject(new Error('no login came back within 5 minutes; run yt youtube login again')), timeoutMs)
    timer.unref()
    server.on('error', rejectServer)
    server.listen(0, '127.0.0.1', () => {
      resolveServer({
        redirect: `http://127.0.0.1:${server.address().port}`,
        waitForQuery: () => got,
        close: () => {
          clearTimeout(timer)
          server.close()
          server.closeAllConnections?.()
        },
      })
    })
  })
}

const last4 = (id) => `…${String(id).slice(-4)}`

/**
 * The login's token must belong to the channel it is for. One channels.list?part=id&mine=true call (1 unit, counted in
 * `ledger` when given) names the channel the token serves; a different one throws, showing only the last 4 characters
 * of each id. Call it before anything is stored.
 */
export async function checkTokenChannel({ fetch = globalThis.fetch, accessToken, ownChannelId, ledger = null, now = () => new Date() }) {
  if (ledger) addUnits(ledger, 'channels.list', UNITS['channels.list'], now())
  let r
  try {
    r = await fetch(`${DATA}/channels?part=id&mine=true`, { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } })
  } catch (e) {
    throw new Error(`could not check which channel the login is for: ${scrub(e?.message ?? e, [accessToken])}`)
  }
  if (r.status < 200 || r.status >= 300) throw new Error(`could not check which channel the login is for: YouTube said HTTP ${r.status}`)
  let d = {}
  try {
    d = await r.json()
  } catch { /* no JSON */ }
  const got = d.items?.[0]?.id
  if (!got) throw new Error('this login has no channel: sign in again and pick the right channel')
  if (got !== ownChannelId) throw new Error(`the login is for channel ${last4(got)}, but this channel is ${last4(ownChannelId)}: sign in again and pick the right channel`)
}

const openInBrowser = (url) => execFileSync('open', [url], { stdio: 'ignore' })

/**
 * config: the channel's loaded config (its Keychain account and name). ownChannelId: the channel's own YouTube channel id
 * (channel.env OWN_CHANNEL_ID); empty refuses before anything starts. ledger: the quota file for the channel check.
 */
export async function runLogin({
  config = null, ownChannelId = '', ledger = null, secret = keychainSecret, store = keychainStore, fetch = globalThis.fetch, open = openInBrowser, listen = loopback, log = console.log,
} = {}) {
  const id = config?.channel?.id ?? 'agent-devlog'
  if (!String(ownChannelId ?? '').trim()) throw new Error(`set OWN_CHANNEL_ID in channels/${id}/channel.env first`)
  const items = config ? itemsFor(config) : { client: { service: ITEMS.client, account: ACCOUNT }, token: { service: ITEMS.token, account: ACCOUNT } }
  const c = readOAuthClient(secret, items.client)
  const { verifier, challenge } = pkcePair()
  const state = b64url(randomBytes(16))
  const lb = await listen()
  let q
  try {
    log(`Opening the browser for the login. Pick the ${config?.channel?.name ?? 'Agent Devlog'} channel and accept the "unverified app" warning.`)
    const waiting = lb.waitForQuery()
    open(authUrl({ clientId: c.client_id, redirect: lb.redirect, challenge, state }))
    q = await waiting
  } finally {
    lb.close()
  }
  if (q.error) throw new Error(`the login was refused: ${scrub(q.error, [])}`)
  if (q.state !== state) throw new Error('the login came back with the wrong state, so it was ignored; run yt youtube login again')
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: c.client_id, client_secret: c.client_secret, code: q.code, code_verifier: verifier,
      grant_type: 'authorization_code', redirect_uri: lb.redirect,
    }).toString(),
  })
  let d = {}
  try {
    d = await r.json()
  } catch { /* no JSON */ }
  if (r.status !== 200) throw new Error(`Google's login service said HTTP ${r.status}${d.error ? ` (${scrub(d.error, [c.client_secret])})` : ''}`)
  if (!d.refresh_token) throw new Error('no refresh token came back; run yt youtube login again')
  if (!d.access_token) throw new Error('no access token came back, so the channel could not be checked; run yt youtube login again')
  // Before any Keychain write: the token must serve this channel. A mismatch throws and nothing is stored.
  await checkTokenChannel({ fetch, accessToken: d.access_token, ownChannelId: ownChannelId.trim(), ledger })
  const item = items.token
  store(item, d.refresh_token)
  let back = null
  try {
    back = secret(item)
  } catch { /* checked below */ }
  if (back !== d.refresh_token) throw new Error(`the Keychain did not keep the login (service ${item.service}, account ${item.account})`)
  log('Logged in; the refresh token is in the Keychain. Logins last 7 days while the app is in Testing mode.')
}

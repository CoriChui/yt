// yt youtube login: the browser login for the channel (OAuth for installed apps, loopback redirect, PKCE). It opens the
// browser, waits on 127.0.0.1 at a free port for the redirect, swaps the code for tokens and stores the refresh token in
// the Keychain. Nothing secret is printed. The opener, the server, fetch and the Keychain are injectable for tests.
import { createHash, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import http from 'node:http'

import { keychainSecret, keychainStore } from '../../core/lib/keychain.mjs'
import { ACCOUNT, ITEMS, SCOPES, TOKEN_URL, readOAuthClient, scrub } from './client.mjs'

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

const openInBrowser = (url) => execFileSync('open', [url], { stdio: 'ignore' })

export async function runLogin({
  secret = keychainSecret, store = keychainStore, fetch = globalThis.fetch, open = openInBrowser, listen = loopback, log = console.log,
} = {}) {
  const c = readOAuthClient(secret)
  const { verifier, challenge } = pkcePair()
  const state = b64url(randomBytes(16))
  const lb = await listen()
  let q
  try {
    log('Opening the browser for the login. Pick the Agent Devlog account (not Graded Agents) and accept the "unverified app" warning.')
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
  const item = { service: ITEMS.token, account: ACCOUNT }
  store(item, d.refresh_token)
  let back = null
  try {
    back = secret(item)
  } catch { /* checked below */ }
  if (back !== d.refresh_token) throw new Error(`the Keychain did not keep the login (service ${ITEMS.token}, account ${ACCOUNT})`)
  log('Logged in; the refresh token is in the Keychain. Logins last 7 days while the app is in Testing mode.')
}

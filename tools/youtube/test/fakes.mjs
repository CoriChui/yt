// Stubs for the YouTube tests: a Keychain with fake secrets and a fetch that routes by URL start and records calls.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const CLIENT_SECRET = 'cs-SECRET-1'
export const REFRESH = '1//refresh-SECRET-2'
export const ACCESS = 'ya29.access-SECRET-3'
export const SECRETS = [CLIENT_SECRET, REFRESH, ACCESS]

export const fakeSecret = (items = {}) => ({ service, account }) => {
  assert.equal(account, 'agentdevlog')
  const v = {
    'youtube-oauth-client': JSON.stringify({ installed: { client_id: 'cid.apps', client_secret: CLIENT_SECRET } }),
    'youtube-oauth-token': REFRESH,
    ...items,
  }[service]
  if (v == null) throw new Error(`no secret in the Keychain for service ${service}`)
  return v
}

export const json = (status, body) => ({ status, ok: status < 300, json: async () => body, text: async () => JSON.stringify(body) })

/** routes: { urlPrefix: (url, init) => response }; `token` replaces the token endpoint's reply. */
export function fakeFetch(routes) {
  const calls = []
  const fn = async (url, init = {}) => {
    const u = String(url)
    calls.push({ url: u, init })
    if (u.startsWith('https://oauth2.googleapis.com/token')) return routes.token ? routes.token(init) : json(200, { access_token: ACCESS, expires_in: 3599 })
    const prefix = Object.keys(routes).filter((p) => p !== 'token' && u.startsWith(p)).sort((a, b) => b.length - a.length)[0]
    if (prefix) return routes[prefix](u, init)
    throw new Error(`no route for ${u}`)
  }
  fn.calls = calls
  return fn
}

export const tmpLedger = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ytc-')), 'quota.json')

export const noSecretIn = (s) => SECRETS.forEach((x) => assert.ok(!String(s).includes(x), `a secret leaked: ${s}`))

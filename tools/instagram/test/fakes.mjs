// Stubs for the Instagram tests: an in-memory Keychain and a fetch that routes by URL start and records calls.
import assert from 'node:assert/strict'

export const TOKEN = 'IGAA-token-SECRET-1'
export const NEW_TOKEN = 'IGAA-new-token-SECRET-2'
export const SECRETS = [TOKEN, NEW_TOKEN]
export const ITEMS = { token: { service: 'instagram-token', account: 'agentdevlog' }, times: { service: 'instagram-token-times', account: 'agentdevlog' }, user: { service: 'instagram-user-id', account: 'agentdevlog' }, appSecret: { service: 'instagram-app-secret', account: 'agentdevlog' }, userId: null, appId: null }
export const DAY = 24 * 3600 * 1000
export const NOW = Date.parse('2026-12-01T12:00:00Z')

export const json = (status, body) => ({ status, ok: status < 300, json: async () => body, text: async () => JSON.stringify(body) })

const nameOf = (i) => (i.service === ITEMS.token.service ? 'token' : i.service === ITEMS.times.service ? 'times' : i.service === ITEMS.appSecret.service ? 'appSecret' : 'user')

/** A Keychain: secret(item) and store(item, value) over a map. start: { token, times }. */
export function fakeKeychain(start = {}) {
  const m = new Map(Object.entries(start))
  const key = (i) => `${i.service}|${i.account}`
  return {
    stored: [],
    secret(i) {
      const k = key(i)
      const name = nameOf(i)
      if (!m.has(name)) throw new Error('no secret in the Keychain')
      assert.equal(k, key(ITEMS[name]))
      return m.get(name)
    },
    store(i, v) {
      const name = nameOf(i)
      m.set(name, v)
      this.stored.push([name, v])
    },
  }
}

/** routes: { 'https://graph.facebook.com/v27.0/1784': (url, init) => response }, longest prefix wins. */
export function fakeFetch(routes) {
  const calls = []
  const fn = async (url, init = {}) => {
    const u = String(url)
    calls.push({ url: u, init })
    const prefix = Object.keys(routes).filter((p) => u.startsWith(p)).sort((a, b) => b.length - a.length)[0]
    if (prefix) return routes[prefix](u, init)
    throw new Error(`no route for ${u}`)
  }
  fn.calls = calls
  return fn
}

export const noSecretIn = (s) => SECRETS.forEach((x) => assert.ok(!String(s).includes(x), `a secret leaked: ${s}`))
export const form = (init) => Object.fromEntries(new URLSearchParams(init.body))
export const G = 'https://graph.facebook.com/v27.0/'

// The channel's Instagram access (Instagram API with Unified Login: Facebook Login for Business, graph.facebook.com, a system-user
// access token). The token comes from the Keychain at call time and goes out as a header. It cannot be extended from here:
// near its end the client warns with the steps to generate a new one (yt instagram login), and past its end it stops.
// No secret goes in a file, a log or an error message. fetch, the Keychain and the clock are injected, so tests stay offline.
import { keychainSecret } from '../../core/lib/keychain.mjs'
import { scrub } from '../../youtube/lib/client.mjs'
import { localDate } from '../../core/lib/local-date.mjs'

export const GRAPH = 'https://graph.facebook.com'
export const RUPLOAD = 'https://rupload.facebook.com/ig-api-upload'
/** Graph API version in every path. Meta retires a version about two years after its release. */
export const API_VERSION = 'v27.0'
export const ITEMS = { token: 'instagram-token', times: 'instagram-token-times', user: 'instagram-user-id', appSecret: 'instagram-app-secret' }
/** A system-user token lasts 60 days; with no app secret to ask Meta, login assumes this. */
export const TOKEN_DAYS = 60
export const DAY = 24 * 3600 * 1000
/** A command warns when the token has less than this left. */
export const WARN_WITHIN = 7 * DAY
export const LOGIN_AGAIN = 'The Instagram login has expired or was cut off: generate a new token in the Meta app dashboard and run yt instagram login again.'
export const REGENERATE = 'In developers.facebook.com open the app, Use cases, Instagram, API setup with Unified login, Generate token (system-user token, 60 days), then run yt instagram login in your own terminal tab (a normal terminal, not the agent session)'

/** The Keychain account for a channel: channel.keychain.instagram.account, else its YouTube account (one account per channel). */
export function accountFor(config) {
  const k = config?.channel?.keychain
  const account = k?.instagram?.account ?? k?.youtube?.account
  if (typeof account !== 'string' || !account) throw new Error(`channel ${config?.channel?.id ?? '?'} has no channel.keychain.instagram.account in its config.json`)
  return account
}

/** The Keychain items: token, times ("<issuedMs>:<expiresMs>", plain numbers, expires 0 = never; ":est" after them when the end is login + 60 days, not from Meta), user (the Instagram user id, not secret). userId: the id from the channel config, if set. */
export function itemsFor(config) {
  const named = config?.channel?.keychain?.instagram ?? {}
  const account = accountFor(config)
  const pick = (v, service) => (v && typeof v.service === 'string' && typeof v.account === 'string' ? { service: v.service, account: v.account } : { service, account })
  return {
    token: pick(named.token, ITEMS.token), times: pick(named.times, ITEMS.times), user: pick(named.user, ITEMS.user), appSecret: pick(named.appSecret, ITEMS.appSecret),
    userId: typeof named.userId === 'string' && /^\d{5,30}$/.test(named.userId) ? named.userId : null,
    appId: typeof named.appId === 'string' && /^\d{5,30}$/.test(named.appId) ? named.appId : null,
  }
}

/** "<issuedMs>:<expiresMs>[:est]" to { issued, expires, estimated }, or null when it is missing or not that. expires is null for a token that never expires (stored as 0). est: login guessed the end (issued + 60 days). */
export function parseTimes(text) {
  const m = /^(\d{10,}):(\d+)(:est)?$/.exec(String(text ?? '').trim())
  if (!m) return null
  const expires = Number(m[2])
  return { issued: Number(m[1]), expires: expires > 0 ? expires : null, estimated: Boolean(m[3]) }
}

/** One line for a token's end: "expires 2027-01-29 (59 days left)", with the steps when it is close. */
export function expiryLine(times, at) {
  if (!times) return 'token expiry: unknown (login stored no dates)'
  if (!times.expires) return 'token expiry: never'
  const days = Math.floor((times.expires - at) / DAY)
  const date = localDate(times.expires)
  if (days < 0) return `token expired on ${date}. ${REGENERATE}`
  if (times.estimated) return `token expires about ${date} (${TOKEN_DAYS} days from login, ${days} days left)${times.expires - at < WARN_WITHIN ? `. ${REGENERATE}` : ''}`
  return `token expires ${date} (${days} days left)${times.expires - at < WARN_WITHIN ? `. ${REGENERATE}` : ''}`
}

const query = (params = {}) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])).toString()
const url = (path, params) => {
  const q = query(params)
  return `${GRAPH}/${API_VERSION}/${path.replace(/^\//, '')}${q ? `?${q}` : ''}`
}

/** The error a non-2xx reply becomes. Meta's own message is kept (cut to one line, secrets removed); code 190 is a lapsed login. */
async function replyError(r, secrets) {
  let body = ''
  try {
    body = await r.text()
  } catch { /* no body */ }
  let e = {}
  try {
    e = JSON.parse(body).error ?? {}
  } catch { /* plain text */ }
  if (r.status === 401 || e.code === 190) return Object.assign(new Error(LOGIN_AGAIN), { status: r.status, code: 190 })
  const detail = e.error_user_msg ?? e.message ?? body
  return Object.assign(new Error(`Instagram said HTTP ${r.status}${e.code ? ` (code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ''})` : ''}: ${scrub(detail, secrets)}`), { status: r.status, code: e.code })
}

/**
 * Returns { token, times, userId, graph, rupload, secrets }. graph(path, { params, method, form }) calls graph.facebook.com with the
 * token as a Bearer header; form is sent as a form body. rupload(uri, { bytes }) sends a file's bytes to the upload host.
 * userId() is the Instagram user id: the channel config, else the Keychain item the login wrote, else the account the token is assigned.
 */
export function instagramClient({ fetch = globalThis.fetch, secret = keychainSecret, items, now = () => Date.now(), warn = () => {} } = {}) {
  const secrets = []
  let access = null
  let userId = null

  const readTimes = () => {
    try {
      return parseTimes(secret(items.times))
    } catch {
      return null // an item with no times: used as it is, and a 190 says when it is over
    }
  }

  async function token() {
    if (access) return access
    let t
    try {
      t = secret(items.token)
    } catch {
      throw new Error('no Instagram login in the Keychain yet: run yt instagram login')
    }
    if (!t) throw new Error('no Instagram login in the Keychain yet: run yt instagram login')
    secrets.push(t)
    const times = readTimes()
    if (times?.expires) {
      const at = now()
      if (at >= times.expires) throw new Error(LOGIN_AGAIN)
      if (times.expires - at < WARN_WITHIN) warn(expiryLine(times, at))
    }
    access = t
    return t
  }

  async function call(u, init) {
    let r
    try {
      r = await fetch(u, init)
    } catch (e) {
      throw new Error(`could not reach Instagram: ${scrub(e?.message ?? e, secrets)}`)
    }
    if (r.status < 200 || r.status >= 300) throw await replyError(r, secrets)
    return r
  }

  const self = {
    token,
    secrets,
    times: readTimes,
    now,
    async userId() {
      if (userId) return userId
      if (items.userId) return (userId = items.userId)
      try {
        const k = secret(items.user)
        if (/^\d{5,30}$/.test(k ?? '')) return (userId = k)
      } catch { /* not stored: ask Instagram */ }
      const d = await self.graph('me/assigned_instagram_accounts', { params: { fields: 'id,username' } })
      const rows = d.data ?? []
      if (rows.length !== 1) throw new Error(rows.length ? `the token is assigned ${rows.length} Instagram accounts (${rows.map((r) => `@${r.username}`).join(', ')}); set channel.keychain.instagram.userId in the channel config.json` : 'the token has no Instagram account: add the account as an asset of the login configuration, then run yt instagram login')
      return (userId = rows[0].id)
    },
    async graph(path, { params, method = 'GET', form } = {}) {
      const t = await token()
      const init = { method, headers: { Authorization: `Bearer ${t}` } }
      if (form) {
        init.headers['Content-Type'] = 'application/x-www-form-urlencoded'
        init.body = query(form)
      }
      return (await call(url(path, params), init)).json()
    },
    /** The file's bytes to the upload host (the container's own uri when Meta gave one, else the documented path for the container). */
    async rupload(target, { bytes }) {
      const t = await token()
      const u = String(target)
      if (!/^https:\/\/rupload\.facebook\.com\//.test(u)) throw new Error('refused to send the video anywhere but rupload.facebook.com')
      const r = await call(u, { method: 'POST', headers: { Authorization: `OAuth ${t}`, offset: '0', file_size: String(bytes.length) }, body: bytes })
      return r.json()
    },
  }
  return self
}

export const uploadUrl = (containerId) => `${RUPLOAD}/${API_VERSION}/${containerId}`
// The channel's YouTube access: the OAuth client and the refresh token come from the Keychain at call time, the access
// token is refreshed once per run, and every call sends it as an Authorization header. No secret goes in a URL, a log,
// a file or an error message. Each Data API call adds its units to the project's quota ledger (lib/quota.mjs) before it is
// sent, and is refused when the project's day total would pass the limit; Analytics and Reporting have their own quotas. fetch and the Keychain read are injected, so tests stay offline.
import fs from 'node:fs'

import { keychainSecret } from '../../core/lib/keychain.mjs'
import { addUnits, DAILY, quotaWarning, readUsed } from './quota.mjs'

/** Agent Devlog's Keychain account. It is also the account of the one shared OAuth client item and API key. */
export const ACCOUNT = 'agentdevlog'
export const ITEMS = { client: 'youtube-oauth-client', token: 'youtube-oauth-token', key: 'youtube-api-key' }
export const SCOPES = ['https://www.googleapis.com/auth/youtube', 'https://www.googleapis.com/auth/youtube.force-ssl', 'https://www.googleapis.com/auth/yt-analytics.readonly']

export const DATA = 'https://www.googleapis.com/youtube/v3'
export const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3'
export const ANALYTICS = 'https://youtubeanalytics.googleapis.com/v2/reports'
export const REPORTING = 'https://youtubereporting.googleapis.com/v1'
export const TOKEN_URL = 'https://oauth2.googleapis.com/token'

/** Units per Data API method (developers.google.com/youtube/v3/determine_quota_cost). A method not here is refused. */
export const UNITS = {
  'channels.list': 1,
  'playlistItems.list': 1,
  'videos.list': 1,
  'commentThreads.list': 1,
  'captions.list': 50,
  'comments.insert': 50,
  'videos.update': 50,
  'channels.update': 50,
  'channelBanners.insert': 50,
  'thumbnails.set': 50,
  'captions.insert': 400,
  'captions.update': 450,
  // its own daily bucket (100 uploads a day since 2026-06-01), so it takes nothing from the 10,000
  'videos.insert': 0,
}

// one piece of a resumable upload: a multiple of 256 KB
const PIECE = 32 * 1024 * 1024
const TRIES = 6

/** The Keychain account that holds the channel's sign-in token: channel.keychain.youtube.account in its config. */
export function accountFor(config) {
  const account = config?.channel?.keychain?.youtube?.account
  if (typeof account !== 'string' || !account) throw new Error(`channel ${config?.channel?.id ?? '?'} has no channel.keychain.youtube.account in its config.json`)
  return account
}

/**
 * The Keychain items for a channel: client (OAuth client JSON), key (public-read API key), token (refresh token).
 * The channel config may name its own under channel.keychain.youtube.{client,key,token} (each { service, account });
 * without that the client and key are the shared items and the token is under the channel's own account.
 */
export function itemsFor(config) {
  const named = config?.channel?.keychain?.youtube ?? {}
  const pick = (v, fallback) => (v && typeof v.service === 'string' && typeof v.account === 'string' ? { service: v.service, account: v.account } : fallback)
  return {
    client: pick(named.client, { service: ITEMS.client, account: ACCOUNT }),
    key: pick(named.key, { service: ITEMS.key, account: ACCOUNT }),
    token: pick(named.token, { service: ITEMS.token, account: accountFor(config) }),
  }
}

export const LOGIN_AGAIN = 'The YouTube login has expired (logins last 7 days while the app is in Testing mode): run yt youtube login again.'

/** The OAuth client ({ client_id, client_secret }) from its Keychain item (the shared one unless `item` names another). */
export function readOAuthClient(secret = keychainSecret, item = { service: ITEMS.client, account: ACCOUNT }) {
  let raw
  try {
    raw = secret(item)
  } catch {
    throw new Error(`no OAuth client in the Keychain (service ${item.service}, account ${item.account}); see docs/how-to/use-the-youtube-api.md`)
  }
  let c
  try {
    const d = JSON.parse(raw)
    c = d.installed ?? d.web
  } catch { /* not JSON */ }
  if (!c?.client_id || !c?.client_secret) throw new Error(`the Keychain item ${item.service} is not an OAuth client JSON with client_id and client_secret`)
  return c
}

/** A short one-line text with every known secret cut out. */
export function scrub(text, secrets) {
  let s = String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()
  for (const x of secrets) if (x) s = s.split(x).join('<secret>')
  return s.slice(0, 300)
}

/** The error a non-2xx reply becomes: status, the platform's reason and message. A 401 is a lapsed login. */
async function replyError(r, secrets) {
  let body = ''
  try {
    body = await r.text()
  } catch { /* no body */ }
  if (r.status === 401) return Object.assign(new Error(LOGIN_AGAIN), { status: 401 })
  let reason = ''
  let message = body
  try {
    const d = JSON.parse(body)
    reason = d.error?.errors?.[0]?.reason ?? d.error?.status ?? ''
    message = d.error?.message ?? body
  } catch { /* plain text */ }
  return Object.assign(new Error(`YouTube said HTTP ${r.status}${reason ? ` (${reason})` : ''}: ${scrub(message, secrets)}`), { status: r.status, reason })
}

const withQuery = (base, params = {}) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])).toString()
  return q ? `${base}?${q}` : base
}

/**
 * fetch, secret: injectable. account: the channel's token account (accountFor(config)). items: itemsFor(config), for a channel with its own client or token item; without it the client item is the shared one. ledger: the project's quota folder (lib/quota.mjs), or null to not count. limit: the most units a day this run may bring the project's total to (the channel's quota; 10000 by default); a call that would pass it is refused before it is sent. warn: gets the quota warning once a run.
 * Returns { token, data, upload, uploadVideo, analytics, reporting, download }.
 */
export function youtubeClient({ fetch = globalThis.fetch, secret = keychainSecret, ledger = null, limit = DAILY, warn = () => {}, now = () => new Date(), account = ACCOUNT, items = null } = {}) {
  const tokenItem = items?.token ?? { service: ITEMS.token, account }
  const secrets = []
  let access = null
  let warned = false

  async function token() {
    if (access) return access
    const c = readOAuthClient(secret, items?.client)
    secrets.push(c.client_secret)
    let refresh
    try {
      refresh = secret(tokenItem)
    } catch {
      throw new Error('no YouTube login in the Keychain yet: run yt youtube login')
    }
    if (!refresh) throw new Error('no YouTube login in the Keychain yet: run yt youtube login')
    secrets.push(refresh)
    let r
    try {
      r = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: c.client_id, client_secret: c.client_secret, refresh_token: refresh, grant_type: 'refresh_token' }).toString(),
      })
    } catch (e) {
      throw new Error(`could not reach Google's login service: ${scrub(e?.message ?? e, secrets)}`)
    }
    let d = {}
    try {
      d = await r.json()
    } catch { /* no JSON */ }
    if (d.error === 'invalid_grant') throw new Error(LOGIN_AGAIN)
    if (r.status !== 200 || !d.access_token) throw new Error(`Google's login service said HTTP ${r.status}${d.error ? ` (${scrub(d.error, secrets)})` : ''}`)
    access = d.access_token
    secrets.push(access)
    return access
  }

  async function call(url, init = {}) {
    const t = await token()
    let r
    try {
      r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t}` } })
    } catch (e) {
      throw new Error(`could not reach YouTube: ${scrub(e?.message ?? e, secrets)}`)
    }
    if (r.status < 200 || r.status >= 300) throw await replyError(r, secrets)
    return r
  }

  function count(method) {
    if (!Object.hasOwn(UNITS, method)) throw new Error(`no quota cost known for ${method}; add it to UNITS in tools/youtube/lib/client.mjs first`)
    if (!ledger) return
    const before = readUsed(ledger, now())
    if (before + UNITS[method] > limit) throw new Error(`quota: ${method} costs ${UNITS[method]} units and would pass the ${limit} units a day (${before} used today by every program on this Google Cloud project); try again after midnight Pacific time`)
    const used = addUnits(ledger, method, UNITS[method], now())
    const w = quotaWarning(used, limit)
    if (w && !warned) {
      warned = true
      warn(w)
    }
  }

  const asJson = async (r) => (r.status === 204 ? {} : r.json())

  return {
    token,
    /** A Data API call: method names the quota cost ("videos.list"); path is relative to /youtube/v3. */
    async data(method, path, { params = {}, method: verb = 'GET', body } = {}) {
      count(method)
      const init = { method: verb }
      if (body !== undefined) {
        init.headers = { 'Content-Type': 'application/json' }
        init.body = JSON.stringify(body)
      }
      return asJson(await call(withQuery(`${DATA}/${path}`, params), init))
    },
    /** A media upload to /upload/youtube/v3 (a thumbnail or a caption file): body and its headers as given. */
    async upload(method, path, { params = {}, method: verb = 'POST', headers = {}, body }) {
      count(method)
      return asJson(await call(withQuery(`${UPLOAD}/${path}`, params), { method: verb, headers, body }))
    },
    /**
     * A new video by the resumable protocol: one request opens the session, the file goes up in pieces, and a broken
     * piece is picked up where YouTube says it stopped. Returns the video resource. The session address is never
     * logged, and only a googleapis.com upload address gets the login.
     */
    async uploadVideo({ params = {}, meta, file, type, piece = PIECE, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), onProgress = () => {} }) {
      count('videos.insert')
      const size = fs.statSync(file).size
      const open = await call(withQuery(`${UPLOAD}/videos`, { ...params, uploadType: 'resumable' }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': type },
        body: JSON.stringify(meta),
      })
      const session = open.headers?.get?.('location') ?? ''
      if (!/^https:\/\/([a-z0-9-]+\.)*googleapis\.com\/upload\/youtube\//.test(session)) throw new Error('YouTube opened no upload session at googleapis.com; nothing was uploaded')
      secrets.push(session)
      const put = async (headers, body) => {
        const t = await token()
        return fetch(session, { method: 'PUT', redirect: 'manual', headers: { ...headers, Authorization: `Bearer ${t}` }, body })
      }
      // the next byte YouTube wants, from a 308's Range header ("bytes=0-999"); no Range means it holds nothing yet
      const nextByte = (r) => {
        const m = /(\d+)\s*$/.exec(r.headers?.get?.('range') ?? '')
        return m ? Number(m[1]) + 1 : 0
      }
      const fd = fs.openSync(file, 'r')
      try {
        let at = 0
        let failed = 0
        let ask = false // ask where it stopped before sending more
        for (;;) {
          const n = Math.min(piece, size - at)
          let r
          try {
            if (ask || n <= 0) r = await put({ 'Content-Range': `bytes */${size}` })
            else {
              const buf = Buffer.alloc(n)
              fs.readSync(fd, buf, 0, n, at)
              r = await put({ 'Content-Type': type, 'Content-Range': `bytes ${at}-${at + n - 1}/${size}` }, buf)
            }
          } catch (e) {
            if (++failed >= TRIES) throw new Error(`the upload broke off at ${at} of ${size} bytes: ${scrub(e?.message ?? e, secrets)}`)
            ask = true
            await sleep(1000 * 2 ** failed)
            continue
          }
          if (r.status >= 200 && r.status < 300) return r.json()
          if (r.status === 308) {
            const next = nextByte(r)
            if (next > at) failed = 0
            else if (!ask && ++failed >= TRIES) throw new Error(`YouTube took no more than ${next} of ${size} bytes; the upload was not finished`)
            at = next
            ask = false
            onProgress(at, size)
            continue
          }
          if ((r.status === 401 || r.status === 429 || r.status >= 500) && ++failed < TRIES) {
            if (r.status === 401) access = null // a long upload outlives the hour an access token lasts
            ask = true
            await sleep(1000 * 2 ** failed)
            continue
          }
          throw await replyError(r, secrets)
        }
      } finally {
        fs.closeSync(fd)
      }
    },
    async analytics(params) {
      return asJson(await call(withQuery(ANALYTICS, params), { method: 'GET' }))
    },
    async reporting(path, { params = {}, method = 'GET', body } = {}) {
      const init = { method }
      if (body !== undefined) {
        init.headers = { 'Content-Type': 'application/json' }
        init.body = JSON.stringify(body)
      }
      return asJson(await call(withQuery(`${REPORTING}/${path}`, params), init))
    },
    /** A report file's text. Only the reporting host gets the token. */
    async download(url) {
      if (!String(url).startsWith('https://youtubereporting.googleapis.com/')) throw new Error('only downloads from youtubereporting.googleapis.com get the login token')
      return (await call(url, { method: 'GET' })).text()
    },
  }
}

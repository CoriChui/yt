// yt instagram login: the owner pastes the system-user access token that Meta's dashboard shows after "Generate token" (Instagram API
// with Unified Login) at a hidden prompt. /debug_token refuses such a token without an app token (app_id|app_secret), so the token is
// checked by use: GET /me (is it accepted), GET /me/permissions (warns), GET /<ig user id> (can it read @username: that is "valid").
// The account id comes from the channel config, /me/assigned_instagram_accounts, or a prompt.
// Expiry: login + 60 days, stored with an :est mark, unless the owner also gives the app secret (optional hidden prompt): then
// /debug_token with the app token gives the exact end and scopes, and the secret goes in the Keychain. The token and the app token
// only ever travel in the Authorization header. Nothing secret is printed or kept anywhere else.
import readline from 'node:readline'
import { Writable } from 'node:stream'

import { keychainSecret, keychainStore } from '../../core/lib/keychain.mjs'
import { scrub } from '../../youtube/lib/client.mjs'
import { API_VERSION, DAY, expiryLine, GRAPH, TOKEN_DAYS } from './client.mjs'

export const NEEDED = ['instagram_basic', 'instagram_content_publish']
export const WANTED = ['instagram_manage_insights']

/** A prompt that does not echo what is typed. Needs a terminal. */
export function hiddenPrompt(question, { input = process.stdin, output = process.stdout } = {}) {
  if (!input.isTTY) return Promise.reject(new Error(NO_TTY))
  return new Promise((resolve) => {
    const muted = new Writable({ write: (c, e, cb) => cb() })
    const rl = readline.createInterface({ input, output: muted, terminal: true })
    output.write(question)
    rl.question('', (answer) => {
      rl.close()
      output.write('\n')
      resolve(answer.trim())
    })
  })
}

export const NO_TTY = 'the login asks for secrets at a hidden prompt, which needs a terminal: run yt instagram login in your own terminal tab (a normal terminal, not the agent session; cd out of the video folder if needed)'

async function getJson(fetch, u, init, secrets) {
  let r
  try {
    r = await fetch(u, init)
  } catch (e) {
    throw new Error(`could not reach Instagram: ${scrub(e?.message ?? e, secrets)}`)
  }
  let d = {}
  try {
    d = await r.json()
  } catch { /* no JSON */ }
  return { status: r.status, d }
}

/** ask(question) returns the typed text. store, secret: the Keychain. items: { token, times, user, appSecret, userId, appId }. */
export async function runLogin({ items, ask = hiddenPrompt, fetch = globalThis.fetch, store = keychainStore, secret = keychainSecret, now = () => Date.now(), log = console.log } = {}) {
  const secrets = []
  const token = (await ask('Instagram system-user access token (hidden): ')).trim()
  if (!token) throw new Error('no token typed')
  secrets.push(token)
  const call = (path, params, init) => getJson(fetch, `${GRAPH}/${API_VERSION}/${path}${params ? `?${new URLSearchParams(params)}` : ''}`, { method: 'GET', headers: { Authorization: `Bearer ${token}` }, ...init }, secrets)
  const g = (path, params) => call(path, params)
  const why = (r) => (r.d.error?.message ? `: ${scrub(r.d.error.message, secrets)}` : '')
  const rejected = (r) => r.status === 401 || r.d.error?.code === 190 || r.d.error?.code === 102
  const warnings = []

  const me = await g('me', { fields: 'id,name' })
  if (rejected(me)) throw new Error(`Instagram did not accept the token (HTTP ${me.status})${why(me)}; generate a new one`)

  // permissions, where the API shows them for this token type; a gap is a warning, the first publish is the real proof
  const perms = await g('me/permissions')
  const granted = perms.status === 200 && Array.isArray(perms.d.data) ? perms.d.data.filter((p) => !p.status || p.status === 'granted').map((p) => p.permission) : []
  if (granted.length) {
    const lack = [...NEEDED, ...WANTED].filter((x) => !granted.includes(x))
    if (lack.length) warnings.push(`the token does not list ${lack.join(', ')} (${NEEDED.some((x) => lack.includes(x)) ? 'posting may fail' : 'yt instagram stats will not work'}); add them to the login configuration if a call is refused`)
  }

  let id = items.userId
  if (!id) {
    const list = await g('me/assigned_instagram_accounts', { fields: 'id,username' })
    const rows = list.status === 200 ? (list.d.data ?? []) : []
    if (rows.length === 1) id = rows[0].id
    else if (rows.length > 1) throw new Error(`the token is assigned ${rows.length} Instagram accounts (${rows.map((r) => `@${r.username}`).join(', ')}); set channel.keychain.instagram.userId in the channel config.json to the one to use`)
    else {
      id = (await ask('Instagram user id (digits; Instagram did not list the account for this token): ')).trim()
      if (!/^\d{5,30}$/.test(id)) throw new Error('the Instagram user id is digits only')
    }
  }
  const acct = await g(id, { fields: 'id,username,media_count' })
  if (rejected(acct)) throw new Error(`Instagram did not accept the token (HTTP ${acct.status})${why(acct)}; generate a new one`)
  if (acct.status !== 200 || !acct.d.username) throw new Error(`Instagram would not show account ${id} for this token (HTTP ${acct.status})${why(acct)}`)

  const at = now()
  let expires = at + TOKEN_DAYS * DAY
  let estimated = true
  let exactScopes = null
  let appSecret = null

  // optional: the app secret turns the guess into Meta's own expiry date and scope list
  const typed = ((await ask('App secret (hidden; optional, Enter to skip: expiry is then login + 60 days): ')) ?? '').trim()
  if (typed) {
    secrets.push(typed)
    let appId = items.appId
    if (!appId) {
      appId = ((await ask('App id (digits; set channel.keychain.instagram.appId in the channel config.json to skip this next time): ')) ?? '').trim()
      if (!/^\d{5,30}$/.test(appId)) throw new Error('the app id is digits only')
    }
    const appToken = `${appId}|${typed}`
    secrets.push(appToken)
    const dbg = await call('debug_token', null, {
      method: 'POST',
      headers: { Authorization: `Bearer ${appToken}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ input_token: token }).toString(),
    })
    const info = dbg.d.data
    if (dbg.status !== 200 || !info) warnings.push(`the app secret did not work with /debug_token (HTTP ${dbg.status})${why(dbg)}; expiry is login + 60 days, and the secret was not stored`)
    else if (info.is_valid === false) throw new Error(`the token is not valid${info.error?.message ? `: ${scrub(info.error.message, secrets)}` : ''}; generate a new one`)
    else {
      appSecret = typed
      if (Number(info.expires_at) > 0) {
        expires = Number(info.expires_at) * 1000
        estimated = false
      } else if (info.expires_at === 0) {
        expires = 0
        estimated = false
      }
      if (expires && expires <= at) throw new Error('the token has already expired; generate a new one')
      if (Array.isArray(info.scopes)) exactScopes = info.scopes
    }
  }
  if (exactScopes) {
    const missing = NEEDED.filter((x) => !exactScopes.includes(x))
    if (missing.length) throw new Error(`the token lacks ${missing.join(', ')}: add them to the login configuration, then generate a new token`)
    const lack = WANTED.filter((x) => !exactScopes.includes(x))
    if (lack.length) warnings.push(`the token lacks ${lack.join(', ')}; yt instagram stats will not work`)
  }

  store(items.token, token)
  store(items.times, `${at}:${expires}${estimated ? ':est' : ''}`)
  store(items.user, String(id))
  if (appSecret) store(items.appSecret, appSecret)
  let back = null
  try {
    back = secret(items.token)
  } catch { /* checked below */ }
  if (back !== token) throw new Error(`the Keychain did not keep the login (service ${items.token.service}, account ${items.token.account})`)
  log(`Logged in as @${acct.d.username} (id ${id}). The token is in the Keychain.`)
  log(expiryLine({ issued: at, expires: expires || null, estimated }, at))
  warnings.forEach((w) => log(`warning: ${w}`))
  log('The real proof is the first post: yt instagram post <file.mp4> --caption-file <txt> --dry-run checks the account and the limit first.')
}

// Google Trends interest over time, searches on YouTube only (gprop youtube). Unofficial endpoints, relative 0-100.
// Flow (checked live 2026-12-09): GET the explore page. Google answers it 429 but still sets the NID cookie. With that
// cookie, /trends/api/explore returns widgets with a token, and /trends/api/widgetdata/multiline returns the series.
// Up to 5 keywords go in one request, so they share one 0-100 scale.
import { RateLimited, readCache, writeCache } from './net.mjs'

const BASE = 'https://trends.google.com/trends'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
export const MAX_KEYWORDS = 5

/** The JSON after Google's `)]}'` guard line. */
export function parseGuarded(text) {
  return JSON.parse(text.replace(/^\)\]\}',?\s*/, ''))
}

/** NID=... from a response's Set-Cookie headers, or null. */
export function nidCookie(res) {
  const list = typeof res.headers?.getSetCookie === 'function' ? res.headers.getSetCookie() : []
  const nid = list.map(c => c.split(';')[0]).find(c => c.startsWith('NID='))
  return nid ?? null
}

/** Rows [{time, values:[...]}] from a multiline reply; hasData false counts as 0. */
export function parseSeries(body, n) {
  const rows = body?.default?.timelineData
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('Google Trends sent no data points')
  return rows.map(r => ({ time: Number(r.time), values: Array.from({ length: n }, (_, i) => (r.hasData?.[i] === false ? 0 : Number(r.value?.[i] ?? 0))) }))
}

const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0)

/** For one keyword's weekly values: { mean, recent, earlier, direction }. Recent is the last 8 weeks, earlier the 8 before. */
export function summarize(values) {
  const recent = mean(values.slice(-8))
  const earlier = mean(values.slice(-16, -8))
  let direction = 'flat'
  if (recent < 0.5 && earlier < 0.5) direction = 'no data'
  else if (earlier < 0.5 || recent / earlier > 1.25) direction = 'rising'
  else if (recent / earlier < 0.8) direction = 'falling'
  return { mean: Number(mean(values).toFixed(1)), recent: Number(recent.toFixed(1)), earlier: Number(earlier.toFixed(1)), direction }
}

async function get(fetchFn, url, headers, what) {
  const res = await fetchFn(url, { headers })
  if (res.status === 429) throw new RateLimited(what)
  if (!res.ok) throw new Error(`${what} answered ${res.status}`)
  return res
}

/**
 * One request for up to 5 keywords on a shared scale.
 * Returns [{ keyword, ...summarize, series: [numbers] }] in the order given. Throws RateLimited on a 429.
 */
export async function trendsFor(keywords, { fetchFn = fetch, pace = async () => {}, refresh = false, geo = '', cacheOpts = {} } = {}) {
  if (keywords.length === 0 || keywords.length > MAX_KEYWORDS) throw new Error(`Trends takes 1 to ${MAX_KEYWORDS} keywords at a time`)
  const key = `trends:${geo}:${keywords.map(k => k.toLowerCase()).join('|')}`
  if (!refresh) {
    const hit = readCache(key, cacheOpts)
    if (hit) return hit
  }
  const req = { comparisonItem: keywords.map(keyword => ({ keyword, geo, time: 'today 12-m' })), category: 0, property: 'youtube' }
  await pace()
  // the page itself answers 429 and still sets the cookie; any other outcome without a cookie is a failure
  const page = await fetchFn(`${BASE}/explore?gprop=youtube&q=${encodeURIComponent(keywords[0])}`, { headers: { 'user-agent': UA } })
  const cookie = nidCookie(page)
  if (!cookie) {
    if (page.status === 429) throw new RateLimited('Google Trends')
    throw new Error('Google Trends gave no session cookie')
  }
  const headers = { 'user-agent': UA, cookie }
  await pace()
  const q = new URLSearchParams({ hl: 'en-US', tz: '0', req: JSON.stringify(req) })
  const explore = parseGuarded(await (await get(fetchFn, `${BASE}/api/explore?${q}`, headers, 'Google Trends explore')).text())
  const widget = explore.widgets?.find(w => w.id === 'TIMESERIES')
  if (!widget?.token) throw new Error('Google Trends explore sent no time series widget (the endpoint may have changed)')
  await pace()
  const m = new URLSearchParams({ hl: 'en-US', tz: '0', req: JSON.stringify(widget.request), token: widget.token })
  const rows = parseSeries(parseGuarded(await (await get(fetchFn, `${BASE}/api/widgetdata/multiline?${m}`, headers, 'Google Trends data')).text()), keywords.length)
  const out = keywords.map((keyword, i) => {
    const series = rows.map(r => r.values[i])
    return { keyword, ...summarize(series), series }
  })
  writeCache(key, out, cacheOpts)
  return out
}

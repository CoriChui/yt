// YouTube search suggestions as a demand signal. The same endpoint the scout uses (scout/src/hooks/suggest.ts):
// the more people type a search, the sooner YouTube offers it, so a keyword that shows from a short prefix is wanted.
import { RateLimited, readCache, writeCache } from './net.mjs'

const URL_BASE = 'https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q='
// prefix lengths tried (those shorter than the keyword), then the whole keyword
export const PREFIX_LENGTHS = [3, 5, 8, 12, 16, 24]

const norm = s => s.toLowerCase().replace(/\s+/g, ' ').trim()

/** The suggestion list from a `[query, [suggestion, ...], ...]` reply; [] for anything else. */
export function parseSuggest(body) {
  if (!Array.isArray(body) || !Array.isArray(body[1])) return []
  return body[1].every(s => typeof s === 'string') ? body[1] : []
}

/** Suggestions for one query, from the cache or the network (paced). Throws RateLimited on a 429. */
export async function suggest(query, { fetchFn = fetch, pace = async () => {}, refresh = false, cacheOpts = {} } = {}) {
  const key = `suggest:${norm(query)}`
  if (!refresh) {
    const hit = readCache(key, cacheOpts)
    if (hit) return hit
  }
  await pace()
  const res = await fetchFn(URL_BASE + encodeURIComponent(query))
  if (res.status === 429) throw new RateLimited('YouTube suggestions')
  if (!res.ok) throw new Error(`YouTube suggestions answered ${res.status}`)
  let body
  try {
    body = JSON.parse(await res.text())
  } catch {
    throw new Error('YouTube suggestions sent something that is not JSON')
  }
  const list = parseSuggest(body)
  writeCache(key, list, cacheOpts)
  return list
}

/** The prefixes of keyword to try, shortest first. */
export function prefixesFor(keyword) {
  const k = norm(keyword)
  return PREFIX_LENGTHS.filter(n => n < k.length).map(n => k.slice(0, n).trimEnd()).filter((p, i, a) => p.length >= 2 && a.indexOf(p) === i)
}

/**
 * Asks for each prefix and the whole keyword.
 * Result: { shortestPrefix, rank, ratio, probes: [{prefix, rank}], suggestions } where shortestPrefix is the shortest
 * prefix whose list holds the keyword itself, rank its 1-based place there, ratio prefix length over keyword length.
 * suggestions is the list for the whole keyword (long-tail ideas), keyword itself left out.
 */
export async function autocompleteFor(keyword, opts = {}) {
  const k = norm(keyword)
  const probes = []
  let hit = null
  for (const prefix of prefixesFor(k)) {
    const list = (await suggest(prefix, opts)).map(norm)
    const i = list.indexOf(k)
    probes.push({ prefix, rank: i === -1 ? null : i + 1 })
    if (i !== -1 && !hit) hit = { prefix, rank: i + 1 }
  }
  const full = (await suggest(k, opts)).map(norm)
  const suggestions = full.filter(s => s !== k)
  const selfRank = full.indexOf(k)
  probes.push({ prefix: k, rank: selfRank === -1 ? null : selfRank + 1 })
  if (!hit && selfRank !== -1) hit = { prefix: k, rank: selfRank + 1 }
  return {
    shortestPrefix: hit?.prefix ?? null,
    rank: hit?.rank ?? null,
    ratio: hit ? Number((hit.prefix.length / k.length).toFixed(2)) : null,
    probes,
    suggestions,
    startsWith: suggestions.filter(s => s.startsWith(`${k} `)).length,
  }
}

/** strong, medium, weak or none, from how early the keyword shows. */
export function autocompleteTier(ac) {
  if (!ac.shortestPrefix) return ac.startsWith > 0 ? 'weak' : 'none'
  if (ac.ratio <= 0.35 || ac.shortestPrefix.length <= 4) return 'strong'
  if (ac.ratio <= 0.7) return 'medium'
  return 'weak'
}

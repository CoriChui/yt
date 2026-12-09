#!/usr/bin/env node
// yt demand <keyword> [<keyword>...] [--json] [--geo US] [--refresh] [--no-trends]
//   How much people search a keyword on YouTube, from two free relative signals (no tool gives real counts):
//   YouTube autocomplete (how short a prefix makes YouTube offer the keyword, plus its long-tail suggestions) and
//   Google Trends on YouTube search (12 months, direction; several keywords are compared in one request, up to 5).
//   About 1 s between calls; answers are cached for a day (--refresh fetches again). Trends failing leaves autocomplete only.
// How-to: docs/how-to/check-search-demand.md.
import { pathToFileURL } from 'node:url'

import { autocompleteFor, autocompleteTier } from './lib/autocomplete.mjs'
import { CAVEAT, demandLabel } from './lib/label.mjs'
import { makePacer, RateLimited } from './lib/net.mjs'
import { MAX_KEYWORDS, trendsFor } from './lib/trends.mjs'

export function parseArgs(argv) {
  const o = { keywords: [], json: false, refresh: false, trends: true, geo: '' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') o.json = true
    else if (a === '--refresh') o.refresh = true
    else if (a === '--no-trends') o.trends = false
    else if (a === '--geo') {
      o.geo = (argv[++i] ?? '').toUpperCase()
      if (!/^[A-Z]{2}$/.test(o.geo)) return { error: '--geo needs a two-letter country code, like US' }
    } else if (a.startsWith('--')) return { error: `unknown option ${a}` }
    else if (a.trim()) o.keywords.push(a.trim().replace(/\s+/g, ' '))
  }
  const seen = new Set()
  o.keywords = o.keywords.filter(k => !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase()))
  if (o.keywords.length === 0) return { error: 'give at least one keyword: yt demand "cursor editor" "vibe coding"' }
  return o
}

/** Trends for the keywords in groups of 5; a group shares one scale. Returns { byKeyword, error }. */
async function allTrends(keywords, opts) {
  const byKeyword = new Map()
  for (let g = 0; g * MAX_KEYWORDS < keywords.length; g++) {
    const group = keywords.slice(g * MAX_KEYWORDS, (g + 1) * MAX_KEYWORDS)
    const rows = await trendsFor(group, opts)
    const leader = Math.max(...rows.map(r => r.mean))
    for (const r of rows) byKeyword.set(r.keyword, { ...r, group: g + 1, leaderMean: leader, compared: group.length > 1 })
  }
  return byKeyword
}

export async function demand(o, deps = {}) {
  const pace = deps.pace ?? makePacer({ sleep: deps.sleep })
  const base = { fetchFn: deps.fetchFn ?? fetch, pace, refresh: o.refresh, cacheOpts: deps.cacheOpts ?? {} }
  const notes = []
  const acs = []
  for (const k of o.keywords) acs.push(await autocompleteFor(k, base))
  let trends = new Map()
  let trendsStatus = { ok: false, reason: 'skipped (--no-trends)' }
  if (o.trends) {
    try {
      trends = await allTrends(o.keywords, { ...base, geo: o.geo })
      trendsStatus = { ok: true }
      if (o.keywords.length > MAX_KEYWORDS) notes.push(`Trends compares ${MAX_KEYWORDS} keywords at a time, so the scale is shared only inside a group.`)
    } catch (e) {
      trendsStatus = { ok: false, reason: e.message }
      notes.push(`Trends not used: ${e.message}`)
    }
  }
  const results = o.keywords.map((keyword, i) => {
    const ac = acs[i]
    const tier = autocompleteTier(ac)
    const t = trends.get(keyword) ?? null
    const { label, reasons } = demandLabel(tier, t, t?.leaderMean ?? 0)
    return {
      keyword,
      label,
      reasons,
      autocomplete: { tier, shortestPrefix: ac.shortestPrefix, rank: ac.rank, probes: ac.probes, suggestions: ac.suggestions },
      trends: t && { group: t.group, compared: t.compared, mean: t.mean, recent: t.recent, earlier: t.earlier, direction: t.direction, series: t.series },
    }
  })
  return { geo: o.geo || 'worldwide', trends: trendsStatus, results, notes, caveat: CAVEAT }
}

export function render(r) {
  const lines = []
  for (const x of r.results) {
    const a = x.autocomplete
    lines.push(`${x.keyword}: demand ${x.label} (${x.reasons.join('; ')})`)
    lines.push(a.shortestPrefix
      ? `  autocomplete: offered from "${a.shortestPrefix}" (${a.shortestPrefix.length} chars of ${x.keyword.length}), rank ${a.rank}`
      : '  autocomplete: not offered for any prefix tried')
    if (x.trends) lines.push(`  trends (YouTube, 12 months, ${r.geo}): ${x.trends.direction}, last 8 weeks ${x.trends.recent} vs ${x.trends.earlier} before, mean ${x.trends.mean}${x.trends.compared ? ' (shared scale with the others)' : ' (own scale)'}`)
    if (a.suggestions.length) lines.push(`  long tail: ${a.suggestions.slice(0, 10).join(' | ')}`)
  }
  for (const n of r.notes) lines.push(`note: ${n}`)
  lines.push(r.caveat)
  return lines.join('\n')
}

export async function main(argv, deps = {}) {
  const out = deps.out ?? console.log
  const err = deps.err ?? console.error
  const o = parseArgs(argv)
  if (o.error) {
    err(`yt demand: ${o.error}`)
    return 2
  }
  try {
    const r = await demand(o, deps)
    out(o.json ? JSON.stringify(r, null, 2) : render(r))
    return 0
  } catch (e) {
    err(`yt demand: ${e.message}`)
    return e instanceof RateLimited ? 3 : 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2))

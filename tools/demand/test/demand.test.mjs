import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { autocompleteFor, autocompleteTier, parseSuggest, prefixesFor } from '../lib/autocomplete.mjs'
import { demandLabel } from '../lib/label.mjs'
import { makePacer, RateLimited } from '../lib/net.mjs'
import { nidCookie, parseGuarded, parseSeries, summarize, trendsFor } from '../lib/trends.mjs'
import { main, parseArgs } from '../demand.mjs'

const freshCache = () => ({ dir: mkdtempSync(join(tmpdir(), 'yt-demand-')) })
const res = (body, { status = 200, cookies = [] } = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { getSetCookie: () => cookies },
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
})

// a suggest server: keyword shows from its first 5 chars at rank 2, and has long-tail suggestions
function suggestFetch(table) {
  const calls = []
  const fn = async url => {
    const q = decodeURIComponent(url.split('&q=')[1])
    calls.push(q)
    return res([q, table[q] ?? []])
  }
  fn.calls = calls
  return fn
}

test('parseSuggest takes the list and ignores anything else', () => {
  assert.deepEqual(parseSuggest(['q', ['a', 'b']]), ['a', 'b'])
  assert.deepEqual(parseSuggest(['q', [1, 2]]), [])
  assert.deepEqual(parseSuggest('nope'), [])
})

test('prefixesFor gives short to long prefixes under the keyword length', () => {
  assert.deepEqual(prefixesFor('cursor editor'), ['cur', 'curso', 'cursor e', 'cursor edito'])
  assert.deepEqual(prefixesFor('ai'), [])
})

test('autocompleteFor finds the shortest prefix and rank, and the long tail', async () => {
  const f = suggestFetch({
    cursor: ['cursor', 'cursor editor'],
    'cursor editor': ['cursor editor', 'cursor editor tutorial', 'cursor editor vs cursor'],
    'cursor e': ['cursor editor', 'cursor chat'],
    cur: ['cursor', 'curse words'],
    curso: ['cursor', 'cursor editor'],
  })
  const ac = await autocompleteFor('Cursor Editor', { fetchFn: f, cacheOpts: freshCache() })
  assert.equal(ac.shortestPrefix, 'curso')
  assert.equal(ac.rank, 2)
  assert.equal(ac.ratio, 0.38)
  assert.deepEqual(ac.suggestions, ['cursor editor tutorial', 'cursor editor vs cursor'])
  assert.equal(ac.startsWith, 2)
  assert.equal(autocompleteTier(ac), 'medium')
})

test('tiers: a very short prefix is strong, only at the full keyword is weak, nothing is none', () => {
  assert.equal(autocompleteTier({ shortestPrefix: 'cur', ratio: 0.9, startsWith: 0 }), 'strong')
  assert.equal(autocompleteTier({ shortestPrefix: 'vibe coding', ratio: 1, startsWith: 0 }), 'weak')
  assert.equal(autocompleteTier({ shortestPrefix: null, startsWith: 3 }), 'weak')
  assert.equal(autocompleteTier({ shortestPrefix: null, startsWith: 0 }), 'none')
})

test('repeat calls come from the cache', async () => {
  const f = suggestFetch({ 'x y': ['x y'] })
  const cacheOpts = freshCache()
  await autocompleteFor('x y', { fetchFn: f, cacheOpts })
  const n = f.calls.length
  await autocompleteFor('x y', { fetchFn: f, cacheOpts })
  assert.equal(f.calls.length, n)
  await autocompleteFor('x y', { fetchFn: f, cacheOpts, refresh: true })
  assert.equal(f.calls.length, n * 2)
})

test('a 429 from suggestions throws RateLimited with a clear message', async () => {
  await assert.rejects(autocompleteFor('cursor editor', { fetchFn: async () => res('', { status: 429 }), cacheOpts: freshCache() }), e => e instanceof RateLimited && /429/.test(e.message))
})

test('the pacer waits to keep one call a second', async () => {
  let t = 1000
  const waits = []
  const pace = makePacer({ now: () => t, sleep: async ms => { waits.push(ms); t += ms } })
  await pace()
  t += 200
  await pace()
  assert.deepEqual(waits, [800])
})

test('parseGuarded strips the guard line; nidCookie reads NID', () => {
  assert.deepEqual(parseGuarded(")]}'\n{\"a\":1}"), { a: 1 })
  assert.equal(nidCookie(res('', { cookies: ['NID=abc; path=/; HttpOnly', 'X=1'] })), 'NID=abc')
  assert.equal(nidCookie(res('')), null)
})

test('summarize: rising, falling, flat, no data', () => {
  const weeks = (a, b) => [...Array(36).fill(5), ...Array(8).fill(a), ...Array(8).fill(b)]
  assert.equal(summarize(weeks(10, 20)).direction, 'rising')
  assert.equal(summarize(weeks(20, 10)).direction, 'falling')
  assert.equal(summarize(weeks(10, 10)).direction, 'flat')
  assert.equal(summarize(Array(52).fill(0)).direction, 'no data')
})

test('parseSeries reads values per keyword and treats hasData false as 0', () => {
  const rows = parseSeries({ default: { timelineData: [{ time: '1', value: [7, 5], hasData: [true, false] }] } }, 2)
  assert.deepEqual(rows, [{ time: 1, values: [7, 0] }])
  assert.throws(() => parseSeries({ default: { timelineData: [] } }, 1), /no data points/)
})

function trendsFetch({ pageStatus = 429, cookie = true, exploreStatus = 200, widget = true } = {}) {
  const calls = []
  const fn = async url => {
    calls.push(url)
    if (url.includes('/trends/explore?')) return res('', { status: pageStatus, cookies: cookie ? ['NID=abc; path=/'] : [] })
    if (url.includes('/api/explore?')) {
      if (exploreStatus !== 200) return res('', { status: exploreStatus })
      return res(")]}'\n" + JSON.stringify({ widgets: widget ? [{ id: 'TIMESERIES', token: 'tok', request: { r: 1 } }] : [] }))
    }
    const timelineData = Array.from({ length: 20 }, (_, i) => ({ time: String(i), value: [i < 12 ? 10 : 30, 4], hasData: [true, true] }))
    return res(")]}'\n" + JSON.stringify({ default: { timelineData } }))
  }
  fn.calls = calls
  return fn
}

test('trendsFor runs the cookie, explore, multiline flow and summarizes each keyword', async () => {
  const f = trendsFetch()
  const out = await trendsFor(['cursor editor', 'vibe coding'], { fetchFn: f, cacheOpts: freshCache() })
  assert.equal(f.calls.length, 3)
  assert.match(f.calls[1], /property%22%3A%22youtube/)
  assert.match(f.calls[2], /token=tok/)
  assert.equal(out[0].direction, 'rising')
  assert.equal(out[1].direction, 'flat')
  assert.equal(out[0].series.length, 20)
})

test('trendsFor: a 429 with no cookie is RateLimited; a missing widget is a clear error', async () => {
  await assert.rejects(trendsFor(['a'], { fetchFn: trendsFetch({ cookie: false }), cacheOpts: freshCache() }), RateLimited)
  await assert.rejects(trendsFor(['a'], { fetchFn: trendsFetch({ exploreStatus: 429 }), cacheOpts: freshCache() }), RateLimited)
  await assert.rejects(trendsFor(['a'], { fetchFn: trendsFetch({ widget: false }), cacheOpts: freshCache() }), /endpoint may have changed/)
  await assert.rejects(trendsFor(['a', 'b', 'c', 'd', 'e', 'f'], { fetchFn: trendsFetch() }), /1 to 5/)
})

test('demandLabel: tier first, then the Trends rules', () => {
  assert.equal(demandLabel('strong', null, 0).label, 'high')
  assert.equal(demandLabel('none', { mean: 3 }, 3).label, 'low')
  assert.equal(demandLabel('none', null, 0).label, 'none')
  assert.equal(demandLabel('strong', { mean: 2 }, 40).label, 'medium')
  assert.equal(demandLabel('weak', { mean: 2 }, 40).label, 'low')
})

test('parseArgs', () => {
  assert.deepEqual(parseArgs(['a b', 'A B', 'c', '--json']).keywords, ['a b', 'c'])
  assert.match(parseArgs([]).error, /at least one keyword/)
  assert.match(parseArgs(['x', '--geo', 'usa']).error, /two-letter/)
  assert.match(parseArgs(['x', '--what']).error, /unknown option/)
  assert.equal(parseArgs(['x', '--geo', 'us']).geo, 'US')
})

function bothFetch(trendsOpts) {
  const s = suggestFetch({ 'cursor editor': ['cursor editor', 'cursor editor tutorial'], cur: ['cursor editor'], curso: ['cursor editor'], 'cursor e': ['cursor editor'] })
  const t = trendsFetch(trendsOpts)
  return async url => (url.includes('suggestqueries') ? s(url) : t(url))
}

async function runMain(argv, fetchFn) {
  const out = []
  const err = []
  const code = await main(argv, { fetchFn, sleep: async () => {}, out: s => out.push(s), err: s => err.push(s), cacheOpts: freshCache() })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

test('main --json gives label, autocomplete, trends and the caveat', async () => {
  const r = await runMain(['cursor editor', 'vibe coding', '--json'], bothFetch())
  assert.equal(r.code, 0, r.err)
  const j = JSON.parse(r.out)
  assert.equal(j.trends.ok, true)
  const c = j.results[0]
  assert.equal(c.keyword, 'cursor editor')
  assert.equal(c.label, 'high')
  assert.equal(c.autocomplete.shortestPrefix, 'cur')
  assert.deepEqual(c.autocomplete.suggestions, ['cursor editor tutorial'])
  assert.equal(c.trends.direction, 'rising')
  assert.equal(c.trends.compared, true)
  assert.match(j.caveat, /relative signals, not search counts/)
})

test('main text output names the caveat; Trends failing leaves autocomplete only and says so', async () => {
  const r = await runMain(['cursor editor'], bothFetch({ cookie: false }))
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /cursor editor: demand high/)
  assert.match(r.out, /note: Trends not used: .*429/)
  assert.match(r.out, /relative signals/)
})

test('main exits 3 with the message when suggestions answer 429', async () => {
  const r = await runMain(['cursor editor'], async () => res('', { status: 429 }))
  assert.equal(r.code, 3)
  assert.match(r.err, /429/)
})

test('main --no-trends skips Trends, and usage errors exit 2', async () => {
  const r = await runMain(['cursor editor', '--no-trends', '--json'], bothFetch())
  assert.equal(JSON.parse(r.out).trends.ok, false)
  assert.equal((await runMain([], bothFetch())).code, 2)
})

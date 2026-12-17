import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { trendingCandidates, makeSearch } from '../lib/trending.mjs'
import { WINDOWS } from '../../outliers/lib/windows.mjs'

const NOW = Date.parse('2026-12-17T12:00:00Z')
const HOUR = 3600 * 1000
const DAY = 24 * HOUR
const iso = ago => new Date(NOW - ago).toISOString()
const config = { refs: {} }
const doc = qs => ({ schema_version: 1, format: 'long', channel: 'c', queries: qs.map(q => ({ q, from: 'owner' })), hash: 'h' })
const flat = (id, ch, o = {}) => ({ id, title: id, channel: ch, channel_id: ch, view_count: 1, duration: 600, ...o })
// An old row set: n rows 20 days old with the given views.
const old = (n, views) => Array.from({ length: n }, (_, i) => ({ id: `old${i}`, published_at: iso(20 * DAY + i * DAY), views }))
const run = (hits, feeds, over = {}) =>
  trendingCandidates({
    queriesDoc: doc(['q']), config, now: NOW,
    search: async (q, sp) => (sp === WINDOWS.today.sp ? hits : []),
    fetchFeed: async (id, format) => { assert.equal(format, 'all'); return feeds[id] ?? null },
    ...over,
  })
const get = (out, id) => out.find(c => c.id === id)

test('a 3-hour-old 400k row drops for age', async () => {
  const out = await run([flat('a', 'A')], { A: [{ id: 'a', published_at: iso(3 * HOUR), views: 400000 }, ...old(6, 1000)] })
  assert.equal(get(out, 'a').drop, 'age under 6 h')
  assert.equal(get(out, 'a').lane, 'trending')
})

test('2-day-old 25k on a channel with median 5k is kept at ratio 5', async () => {
  const out = await run([flat('a', 'A')], { A: [{ id: 'a', published_at: iso(2 * DAY), views: 25000 }, ...old(6, 5000)] })
  const c = get(out, 'a')
  assert.equal(c.drop, null)
  assert.equal(c.multiple, 5)
  assert.deepEqual(c.baseline, { median: 5000, videos: 6, age_skip: 'feed' })
  assert.equal(c.published_at, iso(2 * DAY))
})

test('2-day-old 25k with median 20k drops', async () => {
  const out = await run([flat('a', 'A')], { A: [{ id: 'a', published_at: iso(2 * DAY), views: 25000 }, ...old(6, 20000)] })
  assert.equal(get(out, 'a').drop, 'views too low')
})

test('a fourth row from one channel drops', async () => {
  const fresh = [1, 2, 3, 4].map(i => ({ id: `v${i}`, published_at: iso(2 * DAY), views: 200000 * i }))
  const out = await run(fresh.map(f => flat(f.id, 'A')), { A: [...fresh, ...old(6, 1000)] })
  assert.equal(out.filter(c => !c.drop).length, 3)
  assert.match(get(out, 'v1').drop, /a channel/)
  assert.equal(out[0].id, 'v4')
})

test('velocity of a 100-hour-old 200k row is 2000, and young rows floor at 6 h', async () => {
  const out = await run([flat('a', 'A')], { A: [{ id: 'a', published_at: iso(100 * HOUR), views: 200000 }, ...old(6, 1000)] })
  assert.equal(get(out, 'a').velocity, 2000)
  const young = await run([flat('b', 'B')], { B: [{ id: 'b', published_at: iso(7 * HOUR), views: 120000 }, ...old(6, 1000)] })
  assert.equal(get(young, 'b').velocity, 120000 / 7)
})

test('live, long, not-in-feed, old and thin-baseline rows drop with a reason', async () => {
  const feeds = {
    A: [{ id: 'ok', published_at: iso(2 * DAY), views: 300000 }, { id: 'oldie', published_at: iso(9 * DAY), views: 300000 }, ...old(6, 1000)],
    B: [{ id: 'thin', published_at: iso(2 * DAY), views: 300000 }, ...old(2, 1000)],
  }
  const hits = [
    flat('ok', 'A'), flat('oldie', 'A'), flat('thin', 'B'), flat('gone', 'A'),
    flat('live1', 'A', { live_status: 'is_live' }), flat('live2', 'A', { was_live: true }), flat('long', 'A', { duration: 7201 }),
  ]
  const out = await run(hits, feeds)
  assert.equal(get(out, 'ok').drop, null)
  assert.equal(get(out, 'oldie').drop, 'age over 7 days')
  assert.equal(get(out, 'thin').drop, 'feed baseline under 5')
  assert.equal(get(out, 'gone').drop, 'not in feed')
  assert.equal(get(out, 'gone').published_at, null)
  assert.equal(get(out, 'live1').drop, 'live')
  assert.equal(get(out, 'live2').drop, 'live')
  assert.equal(get(out, 'long').drop, 'duration over 2 hours')
})

test('both windows run per query and hits merge by id', async () => {
  const seen = []
  const out = await run([], { A: [{ id: 'a', published_at: iso(2 * DAY), views: 300000 }, ...old(6, 1000)] }, {
    queriesDoc: doc(['q1', 'q2']),
    search: async (q, sp) => { seen.push(`${q}:${sp}`); return [flat('a', 'A')] },
  })
  assert.deepEqual(seen.sort(), [`q1:${WINDOWS.today.sp}`, `q1:${WINDOWS.week.sp}`, `q2:${WINDOWS.today.sp}`, `q2:${WINDOWS.week.sp}`].sort())
  assert.equal(out.length, 1)
  assert.deepEqual(out[0].queries, ['q1', 'q2'])
})

test('at most 10 rows are kept', async () => {
  const hits = [], feeds = {}
  for (let i = 0; i < 12; i++) {
    const ch = `C${i}`
    hits.push(flat(`v${i}`, ch))
    feeds[ch] = [{ id: `v${i}`, published_at: iso(2 * DAY), views: 200000 + i }, ...old(6, 1000)]
  }
  const out = await run(hits, feeds)
  assert.equal(out.filter(c => !c.drop).length, 10)
  assert.equal(out.filter(c => c.drop).length, 2)
})

test('makeSearch builds the results-page call, target after --, and reads the fixture', async () => {
  const fixture = fs.readFileSync(new URL('./fixtures/flat-search.json', import.meta.url), 'utf8')
  let call
  const search = makeSearch({ config, run: async (bin, args, target) => { call = { bin, args, target }; return { status: 0, stdout: fixture } } })
  const entries = await search('my query', WINDOWS.week.sp)
  assert.equal(entries.length, 3)
  assert.ok(call.args.includes('--flat-playlist') && call.args.includes('-J'))
  assert.equal(call.args[call.args.indexOf('--playlist-end') + 1], '15')
  assert.equal(call.target, `https://www.youtube.com/results?search_query=my%20query&sp=${WINDOWS.week.sp}`)
  const dead = makeSearch({ config, run: async () => ({ status: 1, stdout: '', stderr: 'x' }) })
  assert.deepEqual([...(await dead('q', 'sp'))], [])
})

test('a refused search says why, and the run counts refused searches', async () => {
  const lines = []
  const search = makeSearch({ config, log: (l) => lines.push(l), run: async () => ({ status: 1, stdout: '', stderr: 'ERROR: HTTP Error 429: Too Many Requests' }) })
  const got = await search('snake', 'x')
  assert.deepEqual([...got], [])
  assert.match(got.refused, /refused/)
  assert.equal(lines.length, 1)
  assert.match(lines[0], /snake/)
  const out = []
  await trendingCandidates({ queriesDoc: doc(['a', 'b', 'c']), config, now: NOW, search, fetchFeed: async () => null, log: (l) => out.push(l) })
  assert.ok(out.includes('trending: 6 of 6 searches refused by YouTube'), out.join('|'))
})

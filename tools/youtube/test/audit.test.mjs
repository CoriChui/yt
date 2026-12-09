// yt youtube audit: the windows, the splits, the ranks and the stand-out rules. All offline through the fetch stub.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { audit, isoSeconds, standOut } from '../lib/audit.mjs'
import { youtubeClient } from '../lib/client.mjs'
import { fakeFetch, fakeSecret, json, tmpLedger } from './fakes.mjs'

const D = 'https://www.googleapis.com/youtube/v3/'
const A = 'https://youtubeanalytics.googleapis.com/v2/reports'
const R = 'https://youtubereporting.googleapis.com/v1/'
const q = (url) => Object.fromEntries(new URL(url).searchParams)
const H = (names) => names.map((name) => ({ name }))
const NOW = { startDate: '2026-11-08', endDate: '2026-12-07' }
const BEFORE = { startDate: '2026-10-09', endDate: '2026-11-07' }
const METRICS = ['views', 'estimatedMinutesWatched', 'averageViewPercentage', 'subscribersGained', 'subscribersLost']

// relative retention mean per video: L1 is the worst of the long videos, L5 the best
const REL = { L1: 0.2, L2: 0.4, L3: 0.6, L4: 0.8, L5: 1, S1: 0.5 }
const VIDEOS = [
  ['L1', 1000, 30, 0], ['L2', 800, 28, 4], ['L3', 700, 35, 3], ['L4', 600, 40, 3], ['L5', 500, 45, 8], ['S1', 3000, 80, 0], ['L6', 10, 50, 0],
]
const meta = (id) => ({ id, snippet: { title: `Title ${id}`, publishedAt: '2026-10-01T10:00:00Z' }, contentDetails: { duration: id.startsWith('S') ? 'PT45S' : 'PT9M30S' } })

function analytics(url) {
  const p = q(url)
  const win = p.startDate === NOW.startDate ? 'now' : 'before'
  assert.ok(p.endDate === NOW.endDate || p.endDate === BEFORE.endDate, `unexpected window ${p.startDate} ${p.endDate}`)
  const lifetime = p.startDate < BEFORE.startDate
  if (!p.dimensions && !lifetime) {
    return json(200, { columnHeaders: H(METRICS), rows: [win === 'now' ? [6610, 5000, 41.5, 46, 12] : [3000, 2000, 38, 10, 5]] })
  }
  if (p.dimensions === 'creatorContentType') {
    return json(200, { columnHeaders: H(['creatorContentType', ...METRICS]), rows: win === 'now'
      ? [['shorts', 3000, 600, 80, 0, 0], ['videoOnDemand', 3610, 4400, 30, 44, 10], ['creatorContentTypeUnspecified', 0, 0, 0, 2, 2]]
      : [['shorts', 1000, 100, 70, 0, 0], ['videoOnDemand', 2000, 1900, 35, 10, 5]] })
  }
  if (p.dimensions === 'insightTrafficSourceType') {
    return json(200, { columnHeaders: H(['insightTrafficSourceType', 'views']), rows: win === 'now'
      ? [['SHORTS', 3000], ['YT_SEARCH', 2000], ['RELATED_VIDEO', 1610]]
      : [['SHORTS', 1000], ['YT_SEARCH', 1500], ['RELATED_VIDEO', 500]] })
  }
  if (p.dimensions === 'video') {
    assert.ok(lifetime)
    return json(200, { columnHeaders: H(['video', 'views', 'estimatedMinutesWatched', 'averageViewPercentage', 'subscribersGained']), rows: VIDEOS.map(([id, v, avg, subs]) => [id, v, v, avg, subs]) })
  }
  if (p.dimensions === 'elapsedVideoTimeRatio') {
    const id = p.filters.replace('video==', '')
    return json(200, { columnHeaders: H(['elapsedVideoTimeRatio', 'relativeRetentionPerformance']), rows: [[0.01, REL[id] - 0.1], [0.5, REL[id] + 0.1]] })
  }
  throw new Error(`unexpected analytics query ${url}`)
}

const JOBS = { jobs: [{ id: 'J1', reportTypeId: 'channel_reach_basic_a1', createTime: '2026-11-01T00:00:00Z' }] }
const row = (date, video, imp, ctr) => `${date},UC,${video},${imp},${ctr}`
const REACH = ['date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr',
  row('20261120', 'L1', 1000, 0.04), row('20261121', 'S1', 3000, 0.02), row('20261020', 'L1', 1000, 0.08), row('20261020', 'OLD', 1000, 0.08)].join('\n') + '\n'

const routes = (extra = {}) => ({
  [A]: analytics,
  [`${D}videos`]: (url) => json(200, { items: q(url).id.split(',').filter((id) => id !== 'OLD').map(meta) }),
  [`${R}jobs`]: () => json(200, JOBS),
  [`${R}jobs/J1/reports`]: () => json(200, { reports: [{ id: 'r1', startTime: '2026-11-20T08:00:00Z', endTime: '2026-11-21T08:00:00Z', downloadUrl: `${R}media/CHANNEL/r1?alt=media` }] }),
  [`${R}media/`]: () => ({ status: 200, ok: true, text: async () => REACH }),
  ...extra,
})
const client = (r) => youtubeClient({ fetch: fakeFetch(r), secret: fakeSecret(), ledger: tmpLedger() })
const cache = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yta-'))

test('isoSeconds reads a YouTube duration', () => {
  assert.equal(isoSeconds('PT45S'), 45)
  assert.equal(isoSeconds('PT9M30S'), 570)
  assert.equal(isoSeconds('PT1H2M3S'), 3723)
  assert.equal(isoSeconds('P0D'), 0)
  assert.equal(isoSeconds(undefined), null)
})

test('audit compares the last 30 days with the 30 before, ending two days back', async () => {
  const r = await audit(client(routes()), { today: '2026-12-09', cacheDir: cache() })
  assert.deepEqual(r.data.windows, { current: { from: NOW.startDate, to: NOW.endDate }, prior: { from: BEFORE.startDate, to: BEFORE.endDate } })
  const t = r.data.totals
  assert.equal(t.current.views, 6610)
  assert.equal(t.prior.views, 3000)
  assert.equal(t.current.subsNet, 34)
  assert.equal(t.current.subsPer1k, Number(((46 / 6610) * 1000).toFixed(2)))
  assert.ok(r.lines.some((l) => /views.*6610.*3000/.test(l)), r.lines.join('\n'))
})

test('audit splits long videos and Shorts, and says what YouTube leaves unattributed', async () => {
  const r = await audit(client(routes()), { today: '2026-12-09', cacheDir: cache() })
  assert.equal(r.data.formats.short.current.views, 3000)
  assert.equal(r.data.formats.long.current.views, 3610)
  assert.equal(r.data.formats.long.prior.subsGained, 10)
  assert.ok(r.data.notes.some((n) => /2 gained and 2 lost/.test(n)), r.data.notes.join('\n'))
})

test('audit takes impressions and click rate from the reach files, by window and format', async () => {
  const r = await audit(client(routes()), { today: '2026-12-09', cacheDir: cache() })
  const t = r.data.totals
  assert.equal(t.current.impressions, 4000)
  assert.equal(t.prior.impressions, 2000)
  assert.equal(t.current.ctr, (1000 * 0.04 + 3000 * 0.02) / 4000)
  assert.equal(r.data.formats.short.current.impressions, 3000)
  assert.equal(r.data.formats.long.prior.impressions, 1000, 'a video the Data API no longer lists is counted in the totals only')
  assert.equal(r.data.formats.long.prior.ctr, 0.08)
})

test('audit still runs with no reach job, and says so', async () => {
  const r = await audit(client(routes({ [`${R}jobs`]: () => json(200, { jobs: [] }) })), { today: '2026-12-09', cacheDir: cache() })
  assert.equal(r.data.totals.current.impressions, null)
  assert.ok(r.data.notes.some((n) => /no reach job/.test(n)))
  assert.ok(r.lines.some((l) => /impressions.*not available/.test(l)))
})

test('audit ranks each format against its own videos by relative retention, and leaves out videos with too few views', async () => {
  const r = await audit(client(routes()), { today: '2026-12-09', cacheDir: cache() })
  const by = Object.fromEntries(r.data.videos.map((v) => [v.id, v]))
  assert.equal(by.L5.rank, 1)
  assert.equal(by.L1.rank, 5)
  assert.equal(by.L1.of, 5)
  assert.equal(by.L5.format, 'long')
  assert.equal(by.S1.format, 'short')
  assert.equal(by.S1.rank, null, 'one Short is nothing to rank against')
  assert.equal(by.L6.rank, null)
  assert.match(by.L6.why, /under 50 views/)
  assert.equal(by.L1.subsPer1k, 0)
  assert.equal(by.L2.subsPer1k, Number(((4 / 800) * 1000).toFixed(2)))
  assert.equal(by.L5.relative, 1)
})

test('audit shows traffic as shares of views for both windows', async () => {
  const r = await audit(client(routes()), { today: '2026-12-09', cacheDir: cache() })
  const now = Object.fromEntries(r.data.traffic.current.map((t) => [t.source, t]))
  assert.equal(now.SHORTS.share, 3000 / 6610)
  assert.equal(r.data.traffic.prior.find((t) => t.source === 'SHORTS').share, 1000 / 3000)
  assert.ok(r.lines.some((l) => /Shorts feed/.test(l)))
})

test('stand-out rules: big moves, quartiles, traffic shifts, subscriber rate', async () => {
  const r = await audit(client(routes()), { today: '2026-12-09', cacheDir: cache() })
  const s = r.data.standOut.join('\n')
  assert.match(s, /views up 120%/)
  assert.match(s, /Title L1.*bottom quartile/)
  assert.match(s, /Title L5.*top quartile/)
  assert.match(s, /Shorts feed.*up 12\.1 points/)
  assert.match(s, /Title L1.*no subscribers/)
  assert.match(s, /Title L5.*subscribers per 1K views.*2\.3 times/)
  assert.ok(!/Title L3.*quartile/.test(s))
  assert.ok(!/Title S1.*no subscribers/.test(s))
})

test('standOut says nothing when nothing crosses a rule', () => {
  const same = { views: 100, minutes: 100, avgViewPct: 40, subsNet: 1, ctr: 0.05 }
  const out = standOut({ totals: { current: same, prior: same }, traffic: { current: [{ source: 'YT_SEARCH', share: 0.5 }], prior: [{ source: 'YT_SEARCH', share: 0.5 }] }, videos: [], channelSubsPer1k: 10 })
  assert.deepEqual(out, [])
})

test('standOut compares nothing when the 30 days before had no views', () => {
  const empty = { views: 0, minutes: 0, avgViewPct: 0, subsNet: 0, ctr: null }
  const now = { views: 100, minutes: 100, avgViewPct: 40, subsNet: 1, ctr: 0.05 }
  const out = standOut({ totals: { current: now, prior: empty }, traffic: { current: [{ source: 'YT_SEARCH', share: 1 }], prior: [] }, videos: [], channelSubsPer1k: 10 })
  assert.deepEqual(out, [])
})

test('audit says so when there is nothing before to compare with', async () => {
  const zero = (url) => { const p = q(url); return p.startDate === BEFORE.startDate && !p.dimensions ? json(200, { columnHeaders: H(METRICS), rows: [] }) : analytics(url) }
  const r = await audit(client(routes({ [A]: zero })), { today: '2026-12-09', cacheDir: cache() })
  assert.ok(r.data.notes.some((n) => /no views in the 30 days before/.test(n)))
  assert.ok(!r.data.standOut.some((x) => /up \d+(\.\d+)?%|points of views/.test(x)))
})

test('audit asks Analytics for a handful of queries, never more than one per video plus eight', async () => {
  const fetch = fakeFetch(routes())
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: tmpLedger() })
  await audit(c, { today: '2026-12-09', cacheDir: cache() })
  const asks = fetch.calls.filter((x) => x.url.startsWith(A)).length
  assert.ok(asks <= VIDEOS.length + 8, `${asks} analytics calls`)
  assert.ok(fetch.calls.filter((x) => x.url.startsWith(D)).every((x) => x.url.startsWith(`${D}videos`)))
})

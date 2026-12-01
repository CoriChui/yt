// The reads: what each one asks the platform and the lines it prints. All offline through the fetch stub.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { youtubeClient } from '../lib/client.mjs'
import { comments, parseCsv, reach, reportsCreatePlan, reportsFetch, reportsList, retention, stats, whoami } from '../lib/reads.mjs'
import { fakeFetch, fakeSecret, json, tmpLedger } from './fakes.mjs'

const D = 'https://www.googleapis.com/youtube/v3/'
const A = 'https://youtubeanalytics.googleapis.com/v2/reports'
const R = 'https://youtubereporting.googleapis.com/v1/'
const client = (routes) => {
  const fetch = fakeFetch(routes)
  return { c: youtubeClient({ fetch, secret: fakeSecret(), ledger: tmpLedger() }), fetch }
}
const q = (url) => Object.fromEntries(new URL(url).searchParams)

const CHANNEL = { id: 'UCUM_x', snippet: { title: 'Agent Devlog' }, statistics: { videoCount: '2', subscriberCount: '10', viewCount: '300' }, contentDetails: { relatedPlaylists: { uploads: 'UUx' } } }
const VIDEO = (id, title, privacy) => ({ id, snippet: { title, publishedAt: '2026-11-10T15:00:00Z' }, status: { privacyStatus: privacy }, statistics: { viewCount: '120', likeCount: '9', commentCount: '3' } })

test('whoami names the channel, its id and counts', async () => {
  const { c, fetch } = client({ [`${D}channels`]: () => json(200, { items: [CHANNEL] }) })
  const r = await whoami(c)
  assert.deepEqual(r.lines, ['Agent Devlog | UCUM_x | videos 2 | subscribers 10 | views 300'])
  assert.equal(r.data.title, 'Agent Devlog')
  assert.deepEqual(q(fetch.calls[1].url), { part: 'snippet,statistics', mine: 'true' })
})

test('whoami with no channel says which account to log in with', async () => {
  const { c } = client({ [`${D}channels`]: () => json(200, { items: [] }) })
  await assert.rejects(whoami(c), /no channel.*Agent Devlog/)
})

test('stats of one video says where its processing is and what stops it', async () => {
  const parts = []
  const one = (extra) => client({ [`${D}videos`]: (url) => { parts.push(q(url).part); return json(200, { items: [{ ...VIDEO('v1', 'One', 'private'), ...extra, status: { ...VIDEO('v1', 'One', 'private').status, ...extra.status } }] }) } }).c
  const busy = await stats(one({ status: { uploadStatus: 'uploaded' }, processingDetails: { processingStatus: 'processing', processingProgress: { partsTotal: '10', partsProcessed: '4' } } }), 'v1')
  assert.match(busy.lines[1], /processing: processing \(4 of 10 parts\)/)
  assert.match(parts[0], /processingDetails/)
  assert.match(parts[0], /contentDetails/)
  const done = await stats(one({ status: { uploadStatus: 'processed', containsSyntheticMedia: true, selfDeclaredMadeForKids: false }, processingDetails: { processingStatus: 'succeeded' }, contentDetails: { definition: 'hd', regionRestriction: { blocked: ['DE', 'US'] } } }), 'v1')
  assert.match(done.lines[1], /processing: succeeded/)
  assert.match(done.lines[1], /blocked in 2 countries/)
  assert.match(done.lines[1], /altered or synthetic: yes/)
  assert.match(done.lines[1], /made for kids: no/)
  assert.match(done.lines[2], /Content ID/)
  assert.equal(done.data.videos[0].processing.status, 'succeeded')
  const bad = await stats(one({ status: { uploadStatus: 'rejected', rejectionReason: 'copyright' } }), 'v1')
  assert.match(bad.lines[1], /upload: rejected \(copyright\)/)
  const failed = await stats(one({ status: { uploadStatus: 'failed', failureReason: 'codec' }, processingDetails: { processingStatus: 'failed', processingFailureReason: 'transcodeFailed' } }), 'v1')
  assert.match(failed.lines[1], /upload: failed \(codec\)/)
  assert.match(failed.lines[1], /processing: failed \(transcodeFailed\)/)
})

test('stats of one video, and of every upload when no id is given', async () => {
  const { c } = client({ [`${D}videos`]: () => json(200, { items: [VIDEO('v1', 'One', 'unlisted')] }) })
  const one = await stats(c, 'v1')
  assert.equal(one.lines[0], 'v1 | unlisted | 120 views | 9 likes | 3 comments | One')
  const all = client({
    [`${D}channels`]: () => json(200, { items: [CHANNEL] }),
    [`${D}playlistItems`]: (url) => { assert.equal(q(url).playlistId, 'UUx'); return json(200, { items: [{ contentDetails: { videoId: 'v1' } }, { contentDetails: { videoId: 'v2' } }] }) },
    [`${D}videos`]: (url) => { assert.equal(q(url).id, 'v1,v2'); return json(200, { items: [VIDEO('v1', 'One', 'public'), VIDEO('v2', 'Two', 'private')] }) },
  })
  const r = await stats(all.c)
  assert.equal(r.lines.length, 2)
  assert.equal(r.data.videos[1].privacy, 'private')
  const missing = client({ [`${D}videos`]: () => json(200, { items: [] }) })
  await assert.rejects(stats(missing.c, 'nope'), /no video nope/)
})

test('retention asks for the summary and the curve from the publish day, and prints the curve every 10%', async () => {
  const curve = Array.from({ length: 100 }, (_, i) => [(i + 1) / 100, 1 - i / 200, 0.5])
  const { c, fetch } = client({
    [`${D}videos`]: () => json(200, { items: [VIDEO('v1', 'One', 'public')] }),
    [A]: (url) => {
      const p = q(url)
      assert.equal(p.ids, 'channel==MINE')
      assert.equal(p.filters, 'video==v1')
      assert.equal(p.startDate, '2026-11-10')
      assert.equal(p.endDate, '2026-11-16')
      if (p.dimensions === 'elapsedVideoTimeRatio') return json(200, { columnHeaders: [{ name: 'elapsedVideoTimeRatio' }, { name: 'audienceWatchRatio' }, { name: 'relativeRetentionPerformance' }], rows: curve })
      return json(200, { columnHeaders: ['views', 'estimatedMinutesWatched', 'averageViewDuration', 'averageViewPercentage', 'subscribersGained'].map((name) => ({ name })), rows: [[120, 300, 150, 41.5, 2]] })
    },
  })
  const r = await retention(c, 'v1', { today: '2026-11-16' })
  assert.match(r.lines[0], /One/)
  assert.match(r.lines[1], /120 views.*300 minutes.*2:30 average.*41.5%.*2 subscribers/)
  assert.equal(r.lines.filter((l) => /^ {2}\d+%/.test(l)).length, 10)
  assert.equal(r.data.curve.length, 100)
  assert.equal(fetch.calls.filter((x) => x.url.startsWith(A)).length, 2)
})

test('retention with no rows yet says so', async () => {
  const { c } = client({ [`${D}videos`]: () => json(200, { items: [VIDEO('v1', 'One', 'public')] }), [A]: () => json(200, { columnHeaders: [], rows: [] }) })
  const r = await retention(c, 'v1', { today: '2026-11-16' })
  assert.ok(r.lines.some((l) => /no retention data yet/.test(l)))
})

test('parseCsv reads a header and rows', () => {
  assert.deepEqual(parseCsv('a,b\n1,"x,y"\n\n'), [{ a: '1', b: 'x,y' }])
})

const JOBS = { jobs: [{ id: 'J1', reportTypeId: 'channel_reach_basic_a1', createTime: '2026-11-15T21:26:00Z' }, { id: 'J2', reportTypeId: 'channel_basic_a3', createTime: '2026-11-15T21:26:00Z' }] }
const REACH_CSV = 'date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n20261116,UC,v1,1000,0.05\n20261116,UC,v2,500,0.1\n20261117,UC,v1,1000,0.07\n'

test('reach gives traffic sources, and impressions with the click rate from the reach reports', async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytr-'))
  const routes = {
    [A]: () => json(200, { columnHeaders: [{ name: 'insightTrafficSourceType' }, { name: 'views' }, { name: 'estimatedMinutesWatched' }], rows: [['YT_SEARCH', 50, 100], ['SUBSCRIBER', 20, 40]] }),
    [`${D}videos`]: () => json(200, { items: [VIDEO('v1', 'One', 'public')] }),
    [`${R}jobs`]: () => json(200, JOBS),
    [`${R}jobs/J1/reports`]: () => json(200, { reports: [{ id: 'r1', startTime: '2026-11-16T08:00:00Z', endTime: '2026-11-17T08:00:00Z', downloadUrl: `${R}media/CHANNEL/r1?alt=media` }] }),
    [`${R}media/`]: () => ({ status: 200, ok: true, text: async () => REACH_CSV }),
  }
  const { c, fetch } = client(routes)
  const r = await reach(c, 'v1', { today: '2026-11-18', cacheDir })
  assert.ok(r.lines.some((l) => /YouTube search 50 views, Browse features 20 views/.test(l)))
  assert.equal(r.data.traffic[1].source, 'SUBSCRIBER')
  assert.ok(r.lines.some((l) => /2000 impressions.*6\.0% click rate/.test(l)), r.lines.join('\n'))
  assert.equal(r.data.reach.impressions, 2000)
  // a second run reads the cached report file instead of downloading it again
  const before = fetch.calls.filter((x) => x.url.includes('/media/')).length
  await reach(c, 'v1', { today: '2026-11-18', cacheDir })
  assert.equal(fetch.calls.filter((x) => x.url.includes('/media/')).length, before)
})

test('reach counts a day once when YouTube made its report again, and takes the newest one', async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytr-'))
  const csv = (imp, ctr) => `date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n20261116,UC,v1,${imp},${ctr}\n`
  const report = (id, createTime, startTime = '2026-11-16T08:00:00Z', endTime = '2026-11-17T08:00:00Z') => ({ id, startTime, endTime, createTime, downloadUrl: `${R}media/CHANNEL/${id}?alt=media` })
  const texts = { r9: csv(900, 0.1), r2: csv(1000, 0.05), r3: 'date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n20261117,UC,v1,500,0.05\n' }
  const { c } = client({
    [A]: () => json(200, { columnHeaders: [], rows: [] }),
    [`${D}videos`]: () => json(200, { items: [VIDEO('v1', 'One', 'public')] }),
    [`${R}jobs`]: () => json(200, JOBS),
    // the newer report of the day is neither the last in the list nor the highest id; the times differ in precision
    [`${R}jobs/J1/reports`]: () => json(200, { reports: [report('r2', '2026-11-20T04:00:00.500Z'), report('r9', '2026-11-20T04:00:00Z'), report('r3', '2026-11-19T04:00:00Z', '2026-11-17T08:00:00Z', '2026-11-18T08:00:00Z')] }),
    [`${R}media/`]: (url) => ({ status: 200, ok: true, text: async () => texts[/(r\d)\?/.exec(String(url?.url ?? url))[1]] }),
  })
  const r = await reach(c, 'v1', { today: '2026-11-18', cacheDir })
  assert.equal(r.data.reach.impressions, 1500)
  assert.equal(r.data.reach.clickRate, 0.05)
  assert.equal(r.data.reach.files, 2)
  assert.ok(r.lines.some((l) => /1500 impressions.*over 2 days \(2 reports;/.test(l)), r.lines.join('\n'))
  assert.equal(fs.readdirSync(path.join(cacheDir, 'channel_reach_basic_a1')).length, 3)
})

test('reach without a reach job or reports says what is missing', async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytr-'))
  const base = { [A]: () => json(200, { columnHeaders: [], rows: [] }), [`${D}videos`]: () => json(200, { items: [VIDEO('v1', 'One', 'public')] }) }
  const none = client({ ...base, [`${R}jobs`]: () => json(200, {}) })
  assert.ok((await reach(none.c, 'v1', { today: '2026-11-18', cacheDir })).lines.some((l) => /no reach job.*reports create channel_reach_basic_a1/.test(l)))
  const empty = client({ ...base, [`${R}jobs`]: () => json(200, JOBS), [`${R}jobs/J1/reports`]: () => json(200, {}) })
  assert.ok((await reach(empty.c, 'v1', { today: '2026-11-18', cacheDir })).lines.some((l) => /no reach reports yet.*48 h/.test(l)))
})

test('reports list shows each job with its report count', async () => {
  const { c } = client({
    [`${R}jobs`]: () => json(200, JOBS),
    [`${R}jobs/J1/reports`]: () => json(200, { reports: [{ id: 'r1', endTime: '2026-11-17T08:00:00Z' }] }),
    [`${R}jobs/J2/reports`]: () => json(200, {}),
  })
  const r = await reportsList(c)
  assert.deepEqual(r.lines, [
    'channel_reach_basic_a1 | job J1 | since 2026-11-15 | 1 report, newest to 2026-11-17',
    'channel_basic_a3 | job J2 | since 2026-11-15 | no reports yet',
  ])
})

test('reports fetch downloads new files once, by report type or job id', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytf-'))
  const { c, fetch } = client({
    [`${R}jobs`]: () => json(200, JOBS),
    [`${R}jobs/J1/reports`]: () => json(200, { reports: [{ id: 'r1', startTime: '2026-11-16T08:00:00Z', downloadUrl: `${R}media/CHANNEL/r1?alt=media` }] }),
    [`${R}media/`]: () => ({ status: 200, ok: true, text: async () => REACH_CSV }),
  })
  const r1 = await reportsFetch(c, 'channel_reach_basic_a1', { outDir })
  assert.match(r1.lines.at(-1), /1 new, 0 already here/)
  const file = path.join(outDir, 'channel_reach_basic_a1', '2026-11-16_r1.csv')
  assert.equal(fs.readFileSync(file, 'utf8'), REACH_CSV)
  const r2 = await reportsFetch(c, 'J1', { outDir })
  assert.match(r2.lines.at(-1), /0 new, 1 already here/)
  assert.equal(fetch.calls.filter((x) => x.url.includes('/media/')).length, 1)
  await assert.rejects(reportsFetch(c, 'channel_x', { outDir }), /no job for channel_x/)
})

test('reports create lists the jobs first and refuses a duplicate', async () => {
  const { c, fetch } = client({ [`${R}jobs`]: () => json(200, JOBS), [`${R}reportTypes`]: () => json(200, { reportTypes: [{ id: 'channel_demographics_a1' }, { id: 'channel_reach_basic_a1' }] }) })
  await assert.rejects(reportsCreatePlan(c, 'channel_reach_basic_a1'), /already a job for channel_reach_basic_a1 \(J1, since 2026-11-15\)/)
  await assert.rejects(reportsCreatePlan(c, 'nope_a1'), /not a report type/)
  const plan = await reportsCreatePlan(c, 'channel_demographics_a1')
  assert.match(plan.lines.join('\n'), /create a daily report job for channel_demographics_a1/)
  assert.equal(fetch.calls.filter((x) => x.init.method === 'POST' && x.url.startsWith(R)).length, 0)
  await plan.apply()
  const post = fetch.calls.find((x) => x.init.method === 'POST' && x.url.startsWith(`${R}jobs`))
  assert.deepEqual(JSON.parse(post.init.body), { reportTypeId: 'channel_demographics_a1', name: 'yt channel_demographics_a1' })
})

const C = (author, text, at, likes = 0) => ({ snippet: { authorDisplayName: author, textOriginal: text, publishedAt: at, likeCount: likes } })

test('comments lists each thread with its id, newest first, its replies oldest first, and viewer text made safe to show', async () => {
  const { c, fetch } = client({
    [`${D}commentThreads`]: () => json(200, { items: [
      { id: 'UgxA1234567', snippet: { totalReplyCount: 7, topLevelComment: { id: 'UgxA1234567', ...C('@mike', 'Good first vid', '2026-11-19T03:45:00Z', 1) } }, replies: { comments: [{ id: 'UgxA1234567.b', ...C('@AgentDevlog', 'Thanks', '2026-11-20T00:00:00Z') }, { id: 'UgxA1234567.a', ...C('@x', 'same', '2026-11-19T05:00:00Z') }] } },
      { id: 'UgxB1234567', snippet: { totalReplyCount: 0, topLevelComment: { id: 'UgxB1234567', ...C('@lee', 'Useful\u001b[2J\nline two', '2026-11-16T07:26:00Z') } } },
    ], nextPageToken: 'n' }),
  })
  const r = await comments(c, 'v1')
  const p = q(fetch.calls.at(-1).url)
  assert.equal(p.videoId, 'v1')
  assert.equal(p.order, 'time')
  assert.deepEqual(r.lines, [
    'UgxA1234567 | 2026-11-19 | @mike | 1 like | 7 replies', '  Good first vid',
    '  -> 2026-11-19 | @x', '     same', '  -> 2026-11-20 | @AgentDevlog', '     Thanks', '  -> 5 more not shown (YouTube sends 5 a thread)',
    'UgxB1234567 | 2026-11-16 | @lee | 0 likes | 0 replies', '  Useful\\x1b[2J', '  line two',
    'only the newest 100 threads are shown',
  ])
  assert.equal(r.data.threads[0].replies[0].author, '@x')
})

test('comments on a video with none says so', async () => {
  const { c } = client({ [`${D}commentThreads`]: () => json(200, { items: [] }) })
  assert.deepEqual((await comments(c, 'v1')).lines, ['no comments on v1'])
})

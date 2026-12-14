import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { mapLimit, politeArgs, politeSettings } from '../lib/polite.mjs'
import { baseline, rank } from '../lib/score.mjs'
import { hashtagUrl, shortsBaselines, shortsPlaylist } from '../lib/shorts.mjs'
import { apiAnswer } from './fixtures/fake-api.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const cli = join(here, '..', 'outliers.mjs')
const fake = join(here, 'fixtures', 'fake-yt-dlp.mjs')
chmodSync(fake, 0o755)

const A = 'UCaaaaaaaaaaaaaaaaaaaaaa'
const B = 'UCbbbbbbbbbbbbbbbbbbbbbb'
const BAD = 'UCbadbadbadbadbadbadbadb'
const THIN = 'UCthinthinthinthinthinth'

const shortOf = (id, view_count, duration = 30) => ({ id, title: `short ${id}`, view_count, duration })

// One YouTube. Channel A: the 3 newest Shorts are huge (skipped), a5 is the hit (a query result), the rest sit at 1000 and 3000.
// Channel B: h1 is a hashtag hit (ids only on the page). BAD has no Shorts playlist (404), THIN has 4 Shorts.
function makeWorld() {
  const aShorts = [shortOf('a0', 999999), shortOf('a1', 999999), shortOf('a2', 999999), shortOf('a3', 1000), shortOf('a4', 1000), shortOf('a5', 90000, 45), shortOf('a6', 1000), shortOf('a7', 1000), shortOf('a8', 1000), shortOf('a9', 3000), shortOf('a10', 3000), shortOf('a11', 3000), shortOf('a12', 3000), shortOf('a13', 3000), shortOf('a14', 70000, 150)]
  const bShorts = [shortOf('b0', 2000), shortOf('b1', 2000), shortOf('b2', 2000), shortOf('h1', 60000, 30), ...Array.from({ length: 8 }, (_, i) => shortOf(`b${i + 3}`, 2000))]
  return {
    search: [
      { id: 'a5', title: 'hit a', channel: 'Aye', channel_id: A, view_count: 90000, duration: 45 },
      { id: 'a14', title: 'a 2:30 Short', channel: 'Aye', channel_id: A, view_count: 70000, duration: 150 },
      { id: 'long150', title: 'a 2:30 long video', channel: 'Aye', channel_id: A, view_count: 80000, duration: 150 },
      { id: 'mid1', title: 'a 2 minute talk', channel: 'Aye', channel_id: A, view_count: 80000, duration: 120 },
      { id: 'long1', title: 'a long video', channel: 'Aye', channel_id: A, view_count: 500000, duration: 600 },
    ],
    hashtags: {
      aivsai: [
        { id: 'h1', title: 'hash hit', channel: 'Bee', channel_id: B, view_count: 60000, duration: 30 },
        { id: 'h2', title: 'no shorts playlist', channel: 'Bad', channel_id: BAD, view_count: 70000, duration: 20 },
        { id: 'h3', title: 'thin channel', channel: 'Thin', channel_id: THIN, view_count: 50000, duration: 20 },
      ],
    },
    channels: {
      [A]: { title: 'Aye', followers: 1000, uploads: [], shorts: aShorts },
      [B]: { title: 'Bee', followers: 2500, uploads: [], shorts: bShorts },
      [BAD]: { title: 'Bad', followers: 10, uploads: [], shorts: [] },
      [THIN]: { title: 'Thin', followers: 10, uploads: [], shorts: [shortOf('t0', 1), shortOf('t1', 1), shortOf('t2', 1), shortOf('t3', 1)] },
    },
    videos: { a5: { upload_date: '20260105', like_count: 40, comment_count: 3, description: 'hit' } },
  }
}

// Runs the finder with the scout's IPC channel answering from the world (or with --no-api).
function gather({ world = makeWorld(), noApi = false, cfg = {}, env = {}, refuseVideoId = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-shorts-'))
  const worldFile = join(dir, 'world.json')
  writeFileSync(worldFile, JSON.stringify(world))
  const file = join(dir, 'config.json')
  writeFileSync(file, JSON.stringify({ format: 'shorts', queries: ['q'], hashtags: ['aivsai'], thumbs: false, minViews: 1000, out: 'res', top: 100, ...cfg }))
  const dlpLog = join(dir, 'dlp.log')
  return new Promise(resolve => {
    const child = spawn(process.execPath, [cli, 'search', file, ...(noApi ? ['--no-api'] : [])], { cwd: dir, env: { ...process.env, YT_PROJECT: '', YT_DLP: fake, FAKE_WORLD: worldFile, FAKE_YTDLP_LOG: dlpLog, YT_SCOUT_BIN: '/nonexistent/scout', ...env }, stdio: ['ignore', 'pipe', 'pipe', ...(noApi ? [] : ['ipc'])] })
    const calls = []
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', d => (stdout += d))
    child.stderr.on('data', d => (stderr += d))
    if (!noApi) {
      child.on('message', m => {
        if (m?.type !== 'yt-api') return
        calls.push({ method: m.method, params: m.params })
        // the channel with no Shorts playlist: YouTube answers 404
        if (m.method === 'playlistItems' && m.params.playlistId === `UUSH${BAD.slice(2)}`) child.send({ type: 'yt-api-reply', id: m.id, ok: false, reason: 'http', message: 'HTTP 404' })
        else if (refuseVideoId && m.params?.videoId) child.send({ type: 'yt-api-reply', id: m.id, ok: false, reason: 'budget', message: 'budget' })
        else child.send({ type: 'yt-api-reply', id: m.id, ok: true, data: apiAnswer(world, m.method, m.params) })
      })
    }
    child.on('exit', status => {
      const out = join(dir, 'res', 'outliers.json')
      const dlp = existsSync(dlpLog) ? readFileSync(dlpLog, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []
      const md = join(dir, 'res', 'outliers.md')
      resolve({ status, stdout, stderr, calls, dlp, dir, rows: existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null, md: existsSync(md) ? readFileSync(md, 'utf8') : '' })
    })
  })
}

const target = c => c[c.length - 1]

test('Shorts mode keeps hits of 180 s or less and drops long videos', async () => {
  const r = await gather()
  assert.equal(r.status, 0, r.stderr)
  const ids = r.rows.map(x => x.id)
  console.log(r.stdout, r.stderr, ids)
  assert.ok(ids.includes('a5') && ids.includes('h1'))
  assert.ok(!ids.includes('long1'), 'a 600 s video is not a Short')
  assert.ok(ids.includes('a14'), 'a 2:30 Short is kept')
  assert.ok(!ids.includes('long150') && !ids.includes('mid1'), 'videos under the cap that are not in the Shorts playlist are dropped')
})

test('maxDurationSec moves the Shorts limit', async () => {
  const tight = await gather({ cfg: { maxDurationSec: 100 } })
  assert.ok(tight.rows.some(x => x.id === 'a5') && !tight.rows.some(x => x.id === 'a14'), 'a 150 s Short is out when the limit is 100')
  const tighter = await gather({ cfg: { maxDurationSec: 40 } })
  assert.ok(!tighter.rows.some(x => x.id === 'a5'), 'a 45 s hit is out when the limit is 40')
})

test('the Shorts playlist id is UUSH plus the channel id without UC', async () => {
  assert.equal(shortsPlaylist('UCabcdefghijklmnopqrstuv'), 'UUSHabcdefghijklmnopqrstuv')
  assert.equal(shortsPlaylist('PLabcdefghijklmnopqrstuv'), null)
  assert.equal(shortsPlaylist(undefined), null)
  const r = await gather()
  const lists = r.calls.filter(c => c.method === 'playlistItems').map(c => c.params.playlistId)
  assert.ok(lists.includes(`UUSH${A.slice(2)}`) && lists.includes(`UUSH${B.slice(2)}`))
  assert.ok(lists.every(l => l.startsWith('UUSH')), 'only Shorts playlists, never the all-uploads playlist')
})

test('the baseline leaves out the hit and the 3 newest Shorts', async () => {
  const r = await gather()
  const a = r.rows.find(x => x.id === 'a5')
  // after the 3 newest: 1000 x5, the hit, 3000 x5; without the hit the median is 2000
  assert.equal(a.channelMedian, 2000)
  assert.equal(a.score, 45)
  const b = r.rows.find(x => x.id === 'h1')
  assert.equal(b.channelMedian, 2000)
  assert.equal(b.score, 30)
  assert.deepEqual(r.rows.map(x => x.rank), [1, 2, 3])
  assert.deepEqual(r.rows.map(x => x.id), ['a5', 'a14', 'h1'])
  assert.match(r.md, /^# Outlier Shorts/)
})

test('baseline(): minSec 0 counts Shorts, skipNewest and exclude apply, too few gives null', () => {
  const entries = [999, 999, 999, 10, 20, 30, 40, 50, 60].map((v, i) => ({ id: `e${i}`, view_count: v, duration: 20 }))
  assert.deepEqual(baseline(entries, { skipNewest: 3, minVideos: 6, minSec: 0 }), { median: 35, videos: 6 })
  assert.equal(baseline(entries, { skipNewest: 3, minVideos: 6, minSec: 0, exclude: new Set(['e4']) }), null)
  assert.equal(baseline(entries, { skipNewest: 3, minVideos: 1 }), null, 'the long-form default does not count 20 s videos')
})

test('shortsBaselines(): a channel with no Shorts or too few gets null', () => {
  const listings = new Map([
    ['c1', { followers: 5, entries: Array.from({ length: 12 }, (_, i) => ({ id: `x${i}`, view_count: 100, duration: 20 })) }],
    ['c2', { followers: 5, entries: [], none: true }],
    ['c3', { followers: 5, entries: Array.from({ length: 8 }, (_, i) => ({ id: `y${i}`, view_count: 100, duration: 20 })) }],
  ])
  const hits = [{ id: 'x5', channel_id: 'c1' }, { id: 'z', channel_id: 'c2' }, { id: 'y5', channel_id: 'c3' }]
  const { baselines } = shortsBaselines(listings, hits, { skipNewest: 3, minVideos: 6 })
  assert.equal(baselines.get('c1').median, 100)
  assert.equal(baselines.get('c1').videos, 8, '12 - 3 newest - the hit')
  assert.equal(baselines.get('c2'), null)
  assert.equal(baselines.get('c3'), null, '8 - 3 - 1 leaves 4, under 6')
})

test('rank(): maxDurationSec is the top of the length filter', () => {
  const hits = [30, 100, 200].map((d, i) => ({ id: `v${i}`, channel_id: 'c', view_count: 1000, duration: d, query: 'q' }))
  const out = rank(hits, new Map([['c', { median: 100 }]]), { minViews: 0, minDurationSec: 0, maxDurationSec: 120 })
  assert.deepEqual(out.map(x => x.id).sort(), ['v0', 'v1'])
})

test('a channel with no Shorts playlist (404) and one with too few Shorts are dropped and counted', async () => {
  const r = await gather()
  assert.ok(!r.rows.some(x => x.id === 'h2' || x.id === 'h3'))
  assert.match(r.stdout, /2 Shorts dropped with no baseline/)
  assert.match(r.stdout, /data path:.*2 Shorts dropped with no baseline/)
  assert.match(r.md, /2 hits dropped with no Shorts baseline/)
})

test('hashtag hits get their views, channel and length from videos.list, not from a yt-dlp page each', async () => {
  const r = await gather()
  const h = r.rows.find(x => x.id === 'h1')
  assert.equal(h.title, 'hash hit')
  assert.equal(h.channel, 'Bee')
  assert.equal(h.view_count, 60000)
  assert.equal(h.duration, 30)
  const fill = r.calls.find(c => c.method === 'videos' && String(c.params.part).includes('snippet') && c.params.id.includes('h1'))
  assert.ok(fill, 'videos.list asked for the hashtag ids')
  assert.deepEqual(fill.params.id.split(',').sort(), ['h1', 'h2', 'h3'], 'all three in one call')
  assert.ok(r.dlp.some(c => target(c) === hashtagUrl('aivsai')), 'the hashtag page was read by yt-dlp')
  assert.ok(!r.dlp.some(c => target(c).includes('watch?v=')), 'no yt-dlp page per video')
  assert.match(r.stdout, /data path:.*YouTube API for \d+ channels and \d+ videos/)
})

test('a hashtags-only config works in Shorts mode; in long mode a config still needs queries', async () => {
  const r = await gather({ cfg: { queries: undefined } })
  assert.equal(r.status, 0, r.stderr)
  assert.ok(r.rows.some(x => x.id === 'h1'))
  assert.ok(!r.rows.some(x => x.id === 'a5'), 'no query, so no query hits')
  const long = await gather({ cfg: { format: 'long', queries: undefined } })
  assert.equal(long.status, 1)
  assert.match(long.stderr, /"queries" list/)
  const bad = await gather({ cfg: { format: 'reels' } })
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /"long" or "shorts"/)
})

test('without the API: hashtag hits are read page by page, baselines are dropped, and the data path says so', async () => {
  const r = await gather({ noApi: true })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.rows, [], 'no baseline without the API, so nothing is ranked')
  const pages = r.dlp.filter(c => target(c).includes('watch?v='))
  assert.deepEqual(pages.map(c => target(c).split('=')[1]).sort(), ['h1', 'h2', 'h3'])
  assert.match(r.stdout, /dropped with no baseline \(.*no YouTube API: --no-api was given/)
  assert.match(r.stdout, /data path: .*yt-dlp for 0 channels and 3 videos because --no-api was given/)
  assert.match(r.stdout, /data path: .*baselines need it/)
})

test('polite flags: a pause on per-video pages only, no cookies unless the config names a browser', async () => {
  const r = await gather({ noApi: true })
  const page = r.dlp.find(c => target(c).includes('watch?v='))
  assert.deepEqual(page.slice(page.indexOf('--sleep-requests'), page.indexOf('--sleep-requests') + 2), ['--sleep-requests', '1'])
  const tag = r.dlp.find(c => target(c) === hashtagUrl('aivsai'))
  assert.ok(!tag.includes('--sleep-requests'))
  assert.ok(!r.dlp.some(c => c.includes('--cookies-from-browser')))
})

test('ytdlp.sleepRequests and ytdlp.cookiesFromBrowser reach every yt-dlp call', async () => {
  const r = await gather({ noApi: true, cfg: { ytdlp: { sleepRequests: 3, cookiesFromBrowser: 'firefox' } } })
  assert.ok(r.dlp.length >= 4)
  for (const c of r.dlp) {
    const i = c.indexOf('--cookies-from-browser')
    assert.ok(i >= 0 && c[i + 1] === 'firefox', `cookies on ${target(c)}`)
  }
  const page = r.dlp.find(c => target(c).includes('watch?v='))
  assert.equal(page[page.indexOf('--sleep-requests') + 1], '3')
})

test('a cookiesFromBrowser that looks like an option is refused', async () => {
  const r = await gather({ cfg: { ytdlp: { cookiesFromBrowser: '--exec' } } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /browser name/)
})

test('after 5 refused video pages in a row it stops asking and says so', async () => {
  const world = makeWorld()
  world.hashtags.aivsai = Array.from({ length: 9 }, (_, i) => ({ id: `r${i}`, title: 't', channel: 'c', channel_id: B, view_count: 5000, duration: 20 }))
  const r = await gather({ world, noApi: true, cfg: { queries: [], ytdlp: { maxParallel: 1 } }, env: { FAKE_YTDLP_BLOCK: '1' } })
  assert.equal(r.status, 0, r.stderr)
  const asked = new Set(r.dlp.filter(c => target(c).includes('watch?v=')).map(c => target(c)))
  assert.equal(asked.size, 5, 'the sixth page and later were not asked')
  assert.match(r.stdout, /no details for 5 Shorts hits: .*stopped asking after 5 refusals in a row/)
})

test('politeSettings and politeArgs', () => {
  assert.deepEqual(politeSettings(undefined), { sleepRequests: 1, maxParallel: 3, cookiesFromBrowser: null })
  assert.deepEqual(politeSettings({ sleepRequests: 0, maxParallel: 2, cookiesFromBrowser: ' chrome ' }), { sleepRequests: 0, maxParallel: 2, cookiesFromBrowser: 'chrome' })
  assert.equal(politeSettings({ maxParallel: 0 }).maxParallel, 3)
  assert.deepEqual(politeArgs(politeSettings({ sleepRequests: 2, cookiesFromBrowser: 'firefox' }), { perVideo: true }), ['--cookies-from-browser', 'firefox', '--sleep-requests', '2'])
  assert.deepEqual(politeArgs(politeSettings({ sleepRequests: 2 })), [])
  assert.throws(() => politeSettings({ cookiesFromBrowser: '--exec=x' }))
})

test('mapLimit runs at most `cap` at once, in order, and stops starting when told to', async () => {
  let live = 0
  let peak = 0
  const started = []
  const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async n => {
    started.push(n)
    live++
    peak = Math.max(peak, live)
    await new Promise(r => setTimeout(r, 5))
    live--
    return n * 2
  })
  assert.equal(peak, 3)
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14])
  let done = 0
  const some = await mapLimit([1, 2, 3, 4, 5], 1, async n => { done++; return n }, { stop: () => done >= 2 })
  assert.deepEqual(some.filter(Boolean), [1, 2])
})

test('hashtagUrl strips a leading # and encodes the tag', () => {
  assert.equal(hashtagUrl('#aivsai'), 'https://www.youtube.com/hashtag/aivsai/shorts')
  assert.equal(hashtagUrl('a b'), 'https://www.youtube.com/hashtag/a%20b/shorts')
})

test('a 2:30 long video and a 2:30 Short from one channel: only the Short stays, and the long one is counted', async () => {
  const r = await gather()
  const ids = r.rows.map(x => x.id)
  assert.ok(ids.includes('a14') && !ids.includes('long150'))
  assert.match(r.stdout, /data path:.*2 long videos dropped/)
  assert.match(r.md, /2 long videos dropped/)
  // a14 is in the fetched Shorts list, so it costs nothing; the two long ones cost one playlistItems call each
  const asks = r.calls.filter(c => c.method === 'playlistItems' && c.params.videoId)
  assert.deepEqual(asks.map(c => c.params.videoId).sort(), ['long150', 'mid1'])
  assert.ok(asks.every(c => c.params.part === 'id' && c.params.playlistId === `UUSH${A.slice(2)}`))
})

test('a Short outside the fetched list is checked with playlistItems videoId (1 unit) and kept', async () => {
  const r = await gather({ cfg: { shortsSample: 6 } })
  assert.ok(r.rows.some(x => x.id === 'a14'))
  assert.ok(r.calls.some(c => c.params.videoId === 'a14'))
})

test('the Shorts answer is cached, so a second run asks nothing', async () => {
  const first = await gather({ cfg: { shortsSample: 6 } })
  assert.ok(first.calls.some(c => c.params?.videoId))
  const dir = first.dir
  const again = await new Promise(resolve => {
    const child = spawn(process.execPath, [cli, 'search', join(dir, 'config.json')], { cwd: dir, env: { ...process.env, YT_PROJECT: '', YT_DLP: fake, FAKE_WORLD: join(dir, 'world.json'), YT_SCOUT_BIN: '/nonexistent/scout' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] })
    const calls = []
    const world = makeWorld()
    child.on('message', m => {
      if (m?.type !== 'yt-api') return
      calls.push(m)
      child.send({ type: 'yt-api-reply', id: m.id, ok: true, data: apiAnswer(world, m.method, m.params) })
    })
    child.on('exit', () => resolve(calls))
  })
  assert.ok(!again.some(c => c.params?.videoId), 'no Shorts check on the second run')
})

test('without the API answering the Shorts check, hits stay on the length cap and the line says so', async () => {
  const r = await gather({ refuseVideoId: true })
  assert.equal(r.status, 0, r.stderr)
  assert.ok(r.rows.some(x => x.id === 'long150'), 'kept by the cap alone')
  assert.match(r.stdout, /data path:.*hits not checked as Shorts, kept by the 180 s cap alone/)
})

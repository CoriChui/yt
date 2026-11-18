import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { detailFromApi, entryFromApi, parseIsoDuration } from '../lib/api.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const cli = join(here, '..', 'outliers.mjs')
const fake = join(here, 'fixtures', 'fake-yt-dlp.mjs')
chmodSync(fake, 0o755)
const recorded = JSON.parse(readFileSync(join(here, 'fixtures', 'api-recorded.json'), 'utf8'))

test('durations, dates and counts from recorded API answers', () => {
  assert.equal(parseIsoDuration('PT5M1S'), 301)
  assert.equal(parseIsoDuration('PT1H2M3S'), 3723)
  assert.equal(parseIsoDuration('P1DT1S'), 86401)
  assert.equal(parseIsoDuration('nonsense'), null)
  const [a, b, hidden] = recorded.videos.items
  assert.deepEqual(detailFromApi(a), { upload_date: '20261117', like_count: 276, comment_count: 17, description: 'Embeddings, explained.' })
  assert.deepEqual(entryFromApi(b), { id: 'vLAegkGGWrM', title: 'Building with Gemini in Google Antigravity', view_count: 20657, duration: 63 })
  const d = detailFromApi(hidden)
  assert.equal('like_count' in d, false, 'hidden likes stay missing, as with yt-dlp')
  assert.equal('comment_count' in d, false)
  assert.equal(entryFromApi(hidden).duration, 3723)
})

// One YouTube that both data paths read: yt-dlp through FAKE_WORLD, the API through the broker below.
function makeWorld({ videos = true } = {}) {
  const uploads = id => [
    { id: `${id}-short`, title: 'a short', view_count: 999999, duration: 30, short: true },
    ...Array.from({ length: 12 }, (_, i) => ({ id: `${id}-${i}`, title: `u${i}`, view_count: (id === 'c1' ? 10000 : 25000) + i, duration: 600 + i })),
  ]
  return {
    search: [
      { id: 'vid1', title: 'First result', channel: 'One', channel_id: 'c1', view_count: 100000, duration: 600 },
      { id: 'vid2', title: 'Second result', channel: 'Two', channel_id: 'c2', view_count: 50000, duration: 640 },
      { id: 'short1', title: 'A short', channel: 'One', channel_id: 'c1', view_count: 900000, duration: 40 },
    ],
    channels: { c1: { title: 'One', followers: 1000, uploads: uploads('c1') }, c2: { title: 'Two', followers: 2500, uploads: uploads('c2') } },
    videos: videos ? { vid1: { upload_date: '20260105', like_count: 400, comment_count: 30, description: 'one' }, vid2: { upload_date: '20251231', like_count: 90, comment_count: 7, description: 'two' } } : {},
  }
}

const iso = s => `PT${Math.floor(s / 60)}M${s % 60}S`
function apiAnswer(world, method, p) {
  const ids = String(p.id ?? '').split(',')
  if (method === 'channels') {
    return { items: ids.filter(id => world.channels[id]).map(id => ({ id, snippet: { title: world.channels[id].title }, contentDetails: { relatedPlaylists: { uploads: `UU-${id}` } }, statistics: { subscriberCount: String(world.channels[id].followers), hiddenSubscriberCount: false } })) }
  }
  if (method === 'playlistItems') {
    const id = p.playlistId.slice(3)
    return { items: world.channels[id].uploads.slice(0, p.maxResults).map(u => ({ contentDetails: { videoId: u.id } })) }
  }
  if (method === 'videos') {
    const all = Object.values(world.channels).flatMap(c => c.uploads)
    const items = ids.flatMap(id => {
      const u = all.find(x => x.id === id)
      const v = world.videos[id]
      const s = world.search.find(x => x.id === id)
      if (u) return [{ id, snippet: { title: u.title, publishedAt: '2026-01-01T00:00:00Z', description: '' }, statistics: { viewCount: String(u.view_count) }, contentDetails: { duration: iso(u.duration) } }]
      if (!v) return []
      const d = v.upload_date
      return [{ id, snippet: { title: s?.title, publishedAt: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T10:00:00Z`, description: v.description }, statistics: { viewCount: String(s?.view_count), likeCount: String(v.like_count), commentCount: String(v.comment_count) }, contentDetails: { duration: iso(s?.duration ?? 0) } }]
    })
    return { items }
  }
  throw new Error(`unexpected method ${method}`)
}

// Runs the finder as the scout does: with an IPC channel, answering from the world. `refuse` answers every call with that reason.
function gather({ world = makeWorld(), broker = true, refuse = null, httpFor = null, env = {}, cfg = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-api-'))
  const worldFile = join(dir, 'world.json')
  writeFileSync(worldFile, JSON.stringify(world))
  const file = join(dir, 'config.json')
  writeFileSync(file, JSON.stringify({ queries: ['q'], thumbs: false, skipNewest: 0, minViews: 0, out: 'res', top: 100, ...cfg }))
  return new Promise(resolve => {
    const child = spawn(process.execPath, [cli, 'search', file], { cwd: dir, env: { ...process.env, YT_PROJECT: '', YT_DLP: fake, FAKE_WORLD: worldFile, ...env }, stdio: ['ignore', 'pipe', 'pipe', ...(broker ? ['ipc'] : [])] })
    const calls = []
    let stdout = ''
    child.stdout.on('data', d => (stdout += d))
    if (broker) {
      child.on('message', m => {
        if (m?.type !== 'yt-api') return
        calls.push({ method: m.method, params: m.params })
        if (httpFor?.(m)) child.send({ type: 'yt-api-reply', id: m.id, ok: false, reason: 'http', message: 'HTTP 404' })
        else if (refuse) child.send({ type: 'yt-api-reply', id: m.id, ok: false, reason: refuse })
        else child.send({ type: 'yt-api-reply', id: m.id, ok: true, data: apiAnswer(world, m.method, m.params) })
      })
    }
    child.on('exit', status => {
      const out = join(dir, 'res', 'outliers.json')
      const problems = join(dir, 'res', 'detail-problems.json')
      resolve({ status, stdout, calls, units: calls.length, dir, rows: existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null, problems: existsSync(problems) ? JSON.parse(readFileSync(problems, 'utf8')) : null })
    })
  })
}

// the fields the idea score reads: dates, views, durations, likes, comments, the channel baseline
const sample = rows => rows.map(r => ({ id: r.id, score: r.score, channelMedian: r.channelMedian, followers: r.followers, upload_date: r.upload_date, view_count: r.view_count, duration: r.duration, like_count: r.like_count, comment_count: r.comment_count }))

test('the same gather gives the same sample through the API and through yt-dlp', async () => {
  const viaApi = await gather()
  const viaDlp = await gather({ broker: false })
  assert.equal(viaApi.status, 0)
  assert.equal(viaDlp.status, 0)
  assert.ok(viaApi.rows.length >= 2)
  assert.deepEqual(sample(viaApi.rows), sample(viaDlp.rows))
  assert.equal(viaApi.rows[0].upload_date, '20260105')
  assert.equal(viaApi.rows[0].followers, 1000)
  assert.ok(viaApi.units > 0 && viaDlp.units === 0)
})

test('the API path costs 1 unit a call: channels, uploads, view counts and details batched 50 at a time', async () => {
  const r = await gather()
  const by = m => r.calls.filter(c => c.method === m).length
  assert.equal(by('channels'), 1, 'two channels in one call')
  assert.equal(by('playlistItems'), 2, 'one call a channel')
  assert.equal(by('videos'), 2, 'listings for both channels in one call (26 ids), then the 2 details')
  assert.equal(r.units, 5)
  assert.ok(r.calls.every(c => ['channels', 'playlistItems', 'videos'].includes(c.method)), 'no search through the API')
  assert.match(r.stdout, /data path: searches by yt-dlp; YouTube API for 2 channels and 2 videos \(5 units\)/)
  assert.ok(!/yt-dlp for/.test(r.stdout))
})

test('more than 50 ids go out in batches of 50', async () => {
  const world = makeWorld()
  const uploads = id => Array.from({ length: 40 }, (_, i) => ({ id: `${id}-${i}`, title: `u${i}`, view_count: 10000, duration: 600 }))
  world.channels.c1.uploads = uploads('c1')
  world.channels.c2.uploads = uploads('c2')
  const r = await gather({ world, cfg: { channelSample: 40 } })
  const batches = r.calls.filter(c => c.method === 'videos').map(c => c.params.id.split(',').length)
  assert.deepEqual(batches, [50, 30, 2])
})

test('a spent budget falls back to yt-dlp for everything and says why', async () => {
  const viaDlp = await gather({ broker: false })
  const r = await gather({ refuse: 'budget' })
  assert.equal(r.status, 0)
  assert.deepEqual(sample(r.rows), sample(viaDlp.rows))
  assert.equal(r.units, 1, 'it stops asking after the first refusal')
  assert.match(r.stdout, /yt-dlp for 2 channels and 2 videos because the daily YouTube API budget is spent/)
})

test('no key, and no scout, are named as the reason', async () => {
  const noKey = await gather({ refuse: 'nokey' })
  assert.match(noKey.stdout, /because no YouTube API key/)
  const alone = await gather({ broker: false })
  assert.match(alone.stdout, /yt-dlp for 2 channels and 2 videos because not started by the scout/)
})

test('on the fallback path, refused details are still counted and written to detail-problems.json', async () => {
  const r = await gather({ refuse: 'budget', env: { FAKE_YTDLP_BLOCK: '1' } })
  assert.equal(r.status, 0)
  assert.match(r.stdout, /no details for 2 of 2 videos/)
  assert.equal(r.problems.failed, 2)
  assert.match(r.problems.reason, /Sign in to confirm/)
})

test('a video the API leaves out is counted as failed, with its own reason, and yt-dlp is not asked', async () => {
  const world = makeWorld()
  delete world.videos.vid2
  const r = await gather({ world, env: { FAKE_YTDLP_BLOCK: '1' } })
  assert.equal(r.status, 0)
  assert.equal(r.problems.failed, 1)
  assert.equal(r.problems.total, 2)
  assert.match(r.problems.reason, /did not return this video/)
  assert.equal(r.rows.find(x => x.id === 'vid1').upload_date, '20260105')
})

test('the API budget runs out halfway: the rest comes from yt-dlp and both are named', async () => {
  // the broker answers the channel calls, then refuses the details
  const world = makeWorld()
  const dir = mkdtempSync(join(tmpdir(), 'yt-api-'))
  const worldFile = join(dir, 'world.json')
  writeFileSync(worldFile, JSON.stringify(world))
  const file = join(dir, 'config.json')
  writeFileSync(file, JSON.stringify({ queries: ['q'], thumbs: false, skipNewest: 0, minViews: 0, out: 'res', top: 100 }))
  const out = await new Promise(resolve => {
    const child = spawn(process.execPath, [cli, 'search', file], { cwd: dir, env: { ...process.env, YT_PROJECT: '', YT_DLP: fake, FAKE_WORLD: worldFile }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] })
    let stdout = ''
    child.stdout.on('data', d => (stdout += d))
    child.on('message', m => {
      const detail = m.method === 'videos' && String(m.params.part).includes('snippet')
      if (detail) child.send({ type: 'yt-api-reply', id: m.id, ok: false, reason: 'budget' })
      else child.send({ type: 'yt-api-reply', id: m.id, ok: true, data: apiAnswer(world, m.method, m.params) })
    })
    child.on('exit', () => resolve(stdout))
  })
  assert.match(out, /YouTube API for 2 channels and 0 videos \(4 units\); yt-dlp for 0 channels and 2 videos because the daily YouTube API budget is spent/)
})

test('a channel the API cannot list falls back to yt-dlp for that channel only', async () => {
  const viaDlp = await gather({ broker: false })
  const r = await gather({ httpFor: m => m.method === 'playlistItems' && m.params.playlistId === 'UU-c2' })
  assert.equal(r.status, 0)
  assert.deepEqual(sample(r.rows), sample(viaDlp.rows))
  assert.match(r.stdout, /YouTube API for 1 channels and 2 videos/)
  assert.match(r.stdout, /yt-dlp for 1 channels and 0 videos/)
})


test('a gather of 130 channels and 40 ranked videos costs 225 units', async () => {
  const world = { search: [], channels: {}, videos: {} }
  for (let c = 0; c < 130; c++) {
    const id = `ch${c}`
    world.channels[id] = { title: id, followers: 1000, uploads: Array.from({ length: 35 }, (_, i) => ({ id: `${id}-${i}`, title: 'u', view_count: 1000 + i, duration: 600 })) }
    world.search.push({ id: `hit${c}`, title: 'h', channel: id, channel_id: id, view_count: c < 40 ? 50000 : 10, duration: 600 })
    if (c < 40) world.videos[`hit${c}`] = { upload_date: '20260105', like_count: 1, comment_count: 1, description: 'x' }
  }
  const r = await gather({ world, cfg: { channelSample: 30, skipNewest: 5, minViews: 20000, top: 40 } })
  const by = m => r.calls.filter(c => c.method === m).length
  assert.equal(by('channels'), 3)
  assert.equal(by('playlistItems'), 130)
  assert.equal(by('videos'), 91 + 1, '4,550 ids for the baselines, then 40 details')
  assert.equal(r.units, 3 + 130 + 92)
  assert.equal(r.rows.length, 40)
})

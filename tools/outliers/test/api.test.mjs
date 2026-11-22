import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { detailFromApi, entryFromApi, parseIsoDuration } from '../lib/api.mjs'
import { apiAnswer } from './fixtures/fake-api.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const cli = join(here, '..', 'outliers.mjs')
const fake = join(here, 'fixtures', 'fake-yt-dlp.mjs')
const fakeScout = join(here, 'fixtures', 'fake-scout.mjs')
chmodSync(fake, 0o755)
chmodSync(fakeScout, 0o755)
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

// Runs the finder as the scout does: with an IPC channel, answering from the world. `refuse` answers every call with that reason.
// broker: true = started by the scout (IPC channel), false = a hand run with --no-api, 'hand' = a hand run that starts its
// own scout broker (the fake scout, which logs to the file named by brokerLog).
function gather({ world = makeWorld(), broker = true, refuse = null, httpFor = null, refuseFor = null, env = {}, cfg = {}, flags = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-api-'))
  const worldFile = join(dir, 'world.json')
  writeFileSync(worldFile, JSON.stringify(world))
  const file = join(dir, 'config.json')
  writeFileSync(file, JSON.stringify({ queries: ['q'], thumbs: false, skipNewest: 0, minViews: 0, out: 'res', top: 100, ...cfg }))
  return new Promise(resolve => {
    const brokerLog = join(dir, 'broker.log')
    const args = [cli, 'search', file, ...(broker === false ? ['--no-api'] : []), ...flags]
    const child = spawn(process.execPath, args, { cwd: dir, env: { ...process.env, YT_PROJECT: '', YT_DLP: fake, FAKE_WORLD: worldFile, YT_SCOUT_BIN: broker === 'hand' ? fakeScout : '/nonexistent/scout', FAKE_BROKER_LOG: brokerLog, ...env }, stdio: ['ignore', 'pipe', 'pipe', ...(broker === true ? ['ipc'] : [])] })
    const calls = []
    let stdout = ''
    child.stdout.on('data', d => (stdout += d))
    if (broker === true) {
      child.on('message', m => {
        if (m?.type !== 'yt-api') return
        calls.push({ method: m.method, params: m.params })
        if (httpFor?.(m)) child.send({ type: 'yt-api-reply', id: m.id, ok: false, reason: 'http', message: 'HTTP 404' })
        else if (refuseFor?.(m)) child.send({ type: 'yt-api-reply', id: m.id, ok: false, reason: refuseFor(m) })
        else if (refuse) child.send({ type: 'yt-api-reply', id: m.id, ok: false, reason: refuse })
        else child.send({ type: 'yt-api-reply', id: m.id, ok: true, data: apiAnswer(world, m.method, m.params) })
      })
    }
    let stderr = ''
    child.stderr.on('data', d => (stderr += d))
    child.on('exit', status => {
      const log = existsSync(brokerLog) ? readFileSync(brokerLog, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []
      if (broker === 'hand') calls.push(...log.filter(l => l.method))
      const out = join(dir, 'res', 'outliers.json')
      const problems = join(dir, 'res', 'detail-problems.json')
      const stop = join(dir, 'res', 'budget-stop.json')
      resolve({ status, stdout, stderr, log, calls, units: calls.length, dir, rows: existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null, problems: existsSync(problems) ? JSON.parse(readFileSync(problems, 'utf8')) : null, budgetStop: existsSync(stop) ? JSON.parse(readFileSync(stop, 'utf8')) : null })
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

// the yt-dlp calls a run made, from FAKE_YTDLP_LOG
const dlpCalls = file => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).at(-1)) : [])

test('stopAtBudget: a spent budget stops channel listings instead of falling back to yt-dlp, and the dropped hits are counted', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'yt-dlp-log-')), 'calls.jsonl')
  const r = await gather({ refuse: 'budget', cfg: { stopAtBudget: true }, env: { FAKE_YTDLP_LOG: log } })
  assert.equal(r.status, 0)
  assert.deepEqual(r.rows, [])
  const urls = dlpCalls(log)
  assert.ok(urls.some(u => u.startsWith('https://www.youtube.com/results?') || u.startsWith('ytsearch')), 'the search still ran')
  assert.ok(!urls.some(u => u.endsWith('/videos') || u.includes('watch?v=')), urls.join('\n'))
  assert.deepEqual(r.budgetStop, { channelsSkipped: 2, hitsDropped: 3, detailsSkipped: 0, reason: 'the daily YouTube API budget is spent' })
  assert.match(r.stdout, /API budget reached: 3 hits dropped with no baseline/)
})

test('stopAtBudget: details the budget refuses are not asked of yt-dlp, and they count as failed details', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'yt-dlp-log-')), 'calls.jsonl')
  const details = m => (m.method === 'videos' && String(m.params.part).includes('snippet') ? 'budget' : null)
  const r = await gather({ refuseFor: details, cfg: { stopAtBudget: true }, env: { FAKE_YTDLP_LOG: log } })
  assert.equal(r.status, 0)
  assert.equal(r.rows.length, 2, 'the baselines came from the API')
  assert.ok(!dlpCalls(log).some(u => u.includes('watch?v=')))
  assert.equal(r.problems.failed, 2)
  assert.match(r.problems.reason, /budget/)
  assert.equal(r.budgetStop.detailsSkipped, 2)
})

test('without stopAtBudget a run leaves no budget-stop.json', async () => {
  const r = await gather({ refuse: 'budget' })
  assert.equal(r.budgetStop, null)
  assert.ok(r.rows.length >= 2)
})

test('no key, and no scout, are named as the reason', async () => {
  const noKey = await gather({ refuse: 'nokey' })
  assert.match(noKey.stdout, /because no YouTube API key/)
  const alone = await gather({ broker: 'hand', env: { FAKE_BROKER_MODE: 'exit' } })
  assert.match(alone.stdout, /yt-dlp for 2 channels and 2 videos because the scout API broker did not start/)
  const missing = await gather({ broker: 'hand', env: { YT_SCOUT_BIN: '/nonexistent/scout' } })
  assert.match(missing.stdout, /yt-dlp for 2 channels and 2 videos because the scout API broker did not start/)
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

// ---- a hand run goes through the scout's broker ----

test('a hand run starts the scout broker for the active channel and uses the API for baselines and details', async () => {
  const r = await gather({ broker: 'hand' })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.log[0].argv, ['--channel', 'agent-devlog', 'api-broker'])
  assert.equal(r.units, 5)
  assert.match(r.stdout, /data path: searches by yt-dlp; YouTube API for 2 channels and 2 videos \(5 units\)/)
  assert.ok(!/yt-dlp for/.test(r.stdout))
  assert.equal(r.rows[0].upload_date, '20260105')
})

test('a hand run gives the same rows as the scout path and as yt-dlp alone', async () => {
  const hand = await gather({ broker: 'hand' })
  const viaDlp = await gather({ broker: false })
  assert.deepEqual(sample(hand.rows), sample(viaDlp.rows))
})

test('--no-api keeps yt-dlp only: no broker is started, even when a scout binary exists', async () => {
  const r = await gather({ broker: false, env: { YT_SCOUT_BIN: fakeScout } })
  assert.equal(r.status, 0)
  assert.deepEqual(r.log, [], 'the fake scout never ran')
  assert.match(r.stdout, /yt-dlp for 2 channels and 2 videos because --no-api was given/)
})

test('--no-api also wins over the scout IPC channel', async () => {
  const r = await gather({ broker: true, flags: ['--no-api'] })
  assert.equal(r.units, 0)
  assert.match(r.stdout, /because --no-api was given/)
})

test('a hand run with a spent budget, no key or a quota error falls back to yt-dlp and names the reason', async () => {
  const viaDlp = await gather({ broker: false })
  for (const [reason, text] of [['budget', /daily YouTube API budget is spent/], ['nokey', /no YouTube API key/], ['quota', /quota is used up/]]) {
    const r = await gather({ broker: 'hand', env: { FAKE_BROKER_MODE: `refuse:${reason}` } })
    assert.equal(r.status, 0)
    assert.deepEqual(sample(r.rows), sample(viaDlp.rows))
    assert.match(r.stdout, text)
    assert.equal(r.calls.length, 1, 'it stops asking after the first refusal')
  }
})

test('the key is never printed or put in the broker arguments', async () => {
  const r = await gather({ broker: 'hand', env: { YOUTUBE_API_KEY: 'sekret-KEY-123' } })
  assert.ok(!JSON.stringify(r.log).includes('sekret'))
  assert.ok(!r.stdout.includes('sekret') && !r.stderr.includes('sekret'))
})

// ---- search fallback ----

test('yt-dlp is the first choice for a search: no search.list call when it answers', async () => {
  const r = await gather({ broker: 'hand' })
  assert.ok(!r.calls.some(c => c.method === 'search'))
  assert.match(r.stdout, /searches by yt-dlp;/)
})

test('a search yt-dlp is refused falls back to search.list, once a query, and the note says so', async () => {
  const r = await gather({ broker: 'hand', env: { FAKE_YTDLP_BLOCK_SEARCH: '1' } })
  assert.equal(r.status, 0, r.stderr)
  const searches = r.calls.filter(c => c.method === 'search')
  assert.equal(searches.length, 1)
  assert.equal(searches[0].params.q, 'q')
  assert.equal(searches[0].params.type, 'video')
  assert.ok(r.rows.length >= 2, 'the ranked rows came from the API search')
  assert.equal(r.rows[0].view_count, 100000)
  assert.match(r.stdout, /data path: searches by the YouTube API for 1 of 1 queries because yt-dlp was refused \(100 units each\)/)
})

test('a window search that falls back to search.list asks for the most viewed of that window', async () => {
  const r = await gather({ broker: 'hand', env: { FAKE_YTDLP_BLOCK_SEARCH: '1' }, cfg: { window: 'week' } })
  assert.equal(r.status, 0, r.stderr)
  const [s] = r.calls.filter(c => c.method === 'search')
  assert.equal(s.params.order, 'viewCount')
  const age = Date.now() - Date.parse(s.params.publishedAfter)
  assert.ok(Math.abs(age - 7 * 86400_000) < 600_000, s.params.publishedAfter)
})

test('the search fallback is cached, so the same search tomorrow costs nothing', async () => {
  const world = makeWorld()
  const dir = mkdtempSync(join(tmpdir(), 'yt-api-'))
  const first = await gather({ world, broker: 'hand', env: { FAKE_YTDLP_BLOCK_SEARCH: '1' }, cfg: { cache: join(dir, 'shared') } })
  const second = await gather({ world, broker: 'hand', env: { FAKE_YTDLP_BLOCK_SEARCH: '1' }, cfg: { cache: join(dir, 'shared') } })
  assert.ok(first.calls.some(c => c.method === 'search'))
  assert.ok(!second.calls.some(c => c.method === 'search'))
})

test('no search fallback with --no-api: a refused search finds nothing, as before', async () => {
  const r = await gather({ broker: false, env: { FAKE_YTDLP_BLOCK_SEARCH: '1' } })
  assert.equal(r.calls.length, 0)
  assert.deepEqual(r.rows, [])
})

test('no search.list when the day has no room for it: the refusal is named and the run goes on', async () => {
  const r = await gather({ broker: 'hand', env: { FAKE_YTDLP_BLOCK_SEARCH: '1', FAKE_BROKER_MODE: 'refuse-search:budget' } })
  assert.equal(r.status, 0)
  assert.deepEqual(r.rows, [])
  assert.match(r.stdout, /search by the YouTube API skipped: the daily YouTube API budget is spent/)
})

test('a search that comes back empty-handed is counted in search-problems.json with the reason', async () => {
  const r = await gather({ broker: false, env: { FAKE_YTDLP_BLOCK_SEARCH: '1' }, cfg: { queries: ['q', 'r'] } })
  assert.equal(r.status, 0)
  const p = JSON.parse(readFileSync(join(r.dir, 'res', 'search-problems.json'), 'utf8'))
  assert.equal(p.failed, 2)
  assert.equal(p.total, 2)
  assert.deepEqual(p.queries, ['q', 'r'])
  assert.match(p.reason, /429/)
  assert.match(r.stdout, /2 of 2 searches failed/)
  const scout = await gather({ broker: true, refuse: 'refused', env: { FAKE_YTDLP_BLOCK_SEARCH: '1' } })
  assert.equal(JSON.parse(readFileSync(join(scout.dir, 'res', 'search-problems.json'), 'utf8')).failed, 1)
})

test('a run where every search answers leaves no search-problems.json', async () => {
  const r = await gather()
  assert.equal(r.status, 0)
  assert.equal(existsSync(join(r.dir, 'res', 'search-problems.json')), false)
})

test('a scout-started run never gets API search: the scout refuses it, and the run does not break', async () => {
  const r = await gather({ broker: true, refuse: 'refused', env: { FAKE_YTDLP_BLOCK_SEARCH: '1' } })
  assert.equal(r.status, 0)
  assert.deepEqual(r.rows, [])
})

test('yt-dlp refusals that are not a block (no results, odd errors) do not spend search units', async () => {
  const world = makeWorld()
  world.search = []
  const r = await gather({ world, broker: 'hand' })
  assert.ok(!r.calls.some(c => c.method === 'search'))
})

// ---- view counts ----

function worldMissingViews() {
  const world = makeWorld()
  const vid2 = world.search.find(s => s.id === 'vid2')
  vid2.true_views = vid2.view_count
  vid2.view_count = null
  return world
}

test('a hit yt-dlp lists without a view count is filled from videos.list when the API is there, and ranked', async () => {
  const r = await gather({ world: worldMissingViews(), broker: 'hand' })
  assert.equal(r.status, 0, r.stderr)
  const row = r.rows.find(x => x.id === 'vid2')
  assert.equal(row?.view_count, 50000)
  assert.ok(r.rows.every(x => Number.isFinite(x.view_count)), 'every ranked row has a view count')
  assert.match(r.stdout, /filled 1 view counts from the YouTube API/)
})

test('without the API a hit with no view count cannot be ranked, and every ranked row still has one', async () => {
  const r = await gather({ world: worldMissingViews(), broker: false })
  assert.equal(r.rows.find(x => x.id === 'vid2'), undefined)
  assert.ok(r.rows.every(x => Number.isFinite(x.view_count)))
})

test('when nothing is missing, no units go on filling view counts', async () => {
  const r = await gather({ broker: 'hand' })
  assert.equal(r.units, 5)
  assert.ok(!/filled/.test(r.stdout))
})

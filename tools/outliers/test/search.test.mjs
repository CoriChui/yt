import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const cli = join(here, '..', 'outliers.mjs')
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const fake = join(here, 'fixtures', 'fake-yt-dlp.mjs')
chmodSync(fake, 0o755)

function run(cfg, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-outliers-'))
  const file = join(dir, 'config.json')
  writeFileSync(file, JSON.stringify(cfg))
  const r = spawnSync(process.execPath, [cli, 'search', file], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_SCOUT_BIN: '/nonexistent/scout', ...env } })
  const result = join(dir, cfg.out ?? '.', 'outliers.json')
  return { ...r, dir, rows: existsSync(result) ? JSON.parse(readFileSync(result, 'utf8')) : null }
}

function fixtureRows(n) {
  return Array.from({ length: n }, (_, i) => ({ id: `s${i}`, title: `t${i}`, channel: 'c', channel_id: 'c', view_count: 1000 * (i + 1), duration: 600, queries: ['q'], channelMedian: 1000, score: i + 1 }))
}

test('search with a fixture writes outliers.json and outliers.md without yt-dlp', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-fixture-'))
  const fixture = join(dir, 'rows.json')
  writeFileSync(fixture, JSON.stringify(fixtureRows(6)))
  const r = run({ queries: ['q'], fixture, top: 4, out: '.' }, { YT_DLP: '/nonexistent/yt-dlp' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.rows.length, 4)
  assert.deepEqual(r.rows.map(x => x.rank), [1, 2, 3, 4])
  assert.deepEqual(r.rows.map(x => x.score), [6, 5, 4, 3])
  assert.ok(existsSync(join(r.dir, 'outliers.md')))
})

test('the fixture header shows the path as written, not an absolute one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-fixture-'))
  writeFileSync(join(dir, 'rows.json'), JSON.stringify(fixtureRows(2)))
  writeFileSync(join(dir, 'c.json'), JSON.stringify({ queries: ['q'], fixture: 'rows.json', out: 'res' }))
  const r = spawnSync(process.execPath, [cli, 'search', join(dir, 'c.json')], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 0, r.stderr)
  const md = readFileSync(join(dir, 'res', 'outliers.md'), 'utf8')
  assert.match(md, /Read from the fixture rows\.json,/)
  assert.ok(!md.includes(dir), 'no absolute path in the report')
})

test('search runs yt-dlp through YT_DLP and ranks by channel median', () => {
  const r = run({ queries: ['ai agent cli'], thumbs: false, skipNewest: 0, out: 'res' }, { YT_DLP: fake })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.rows[0].id, 'vid1')
  assert.equal(r.rows[0].score, 10)
  assert.equal(r.rows[1].score, 2)
  assert.ok(!r.rows.some(x => x.id === 'short1'))
  assert.ok(!existsSync(join(r.dir, 'res', 'thumbs')))
})

test("the scout's config shape works", () => {
  // finder.ts CONFIG plus queries, exactly as the scout writes it.
  const r = run({ perQuery: 20, channelSample: 30, minViews: 20000, minDurationSec: 180, top: 40, out: '.', queries: ['ai agent cli'], thumbs: false }, { YT_DLP: fake })
  assert.equal(r.status, 0, r.stderr)
  assert.ok(existsSync(join(r.dir, 'outliers.json')))
  assert.equal(r.rows[0].id, 'vid1')
})

test('a config without queries exits 1 and says so', () => {
  const r = run({ out: '.' }, { YT_DLP: fake })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /"queries" list/)
})

test('a missing yt-dlp is named in the error', () => {
  const r = run({ queries: ['q'], thumbs: false }, { YT_DLP: '/nonexistent/yt-dlp' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /\/nonexistent\/yt-dlp/)
})

test('yt outliers with no subcommand prints usage and exits 2', () => {
  const r = spawnSync(process.execPath, [yt, 'outliers'], { encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: yt outliers search/)
})

test('fixture and out in video.json never reach a search config', () => {
  const video = mkdtempSync(join(tmpdir(), 'yt-video-'))
  const rows = join(video, 'rows.json')
  writeFileSync(rows, JSON.stringify(fixtureRows(3)))
  writeFileSync(join(video, 'video.json'), JSON.stringify({ slug: 'v', title: 't', pitch: { id: 'p' }, outliers: { fixture: rows, out: 'elsewhere' } }))
  const r = run({ queries: ['ai agent cli'], thumbs: false }, { YT_DLP: fake, YT_PROJECT: video })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.rows[0].id, 'vid1', 'searched with yt-dlp, not the fixture from video.json')
  assert.ok(!existsSync(join(r.dir, 'elsewhere')))
})

test('every yt-dlp target, channel URLs too, goes after --', () => {
  const log = join(mkdtempSync(join(tmpdir(), 'yt-dlp-log-')), 'calls.jsonl')
  const r = run({ queries: ['ai agent cli'], thumbs: false, skipNewest: 0, out: 'res' }, { YT_DLP: fake, FAKE_YTDLP_LOG: log })
  assert.equal(r.status, 0, r.stderr)
  const calls = readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.ok(calls.some(a => a.at(-1).includes('/channel/')), 'a channel listing was asked for')
  for (const a of calls) assert.equal(a.at(-2), '--', JSON.stringify(a))
  const e = spawnSync(process.execPath, [cli, 'early', join(r.dir, 'early'), 'https://www.youtube.com/channel/c1'], { encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_DLP: fake, FAKE_YTDLP_LOG: log } })
  assert.equal(e.status, 0, e.stderr)
  const last = readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)).at(-1)
  assert.deepEqual(last.slice(-2), ['--', 'https://www.youtube.com/channel/c1/videos'])
})

test('a yt-dlp call that hangs is stopped after YT_DLP_TIMEOUT_SEC and named', () => {
  const r = run({ queries: ['q'], thumbs: false }, { YT_DLP: fake, FAKE_YTDLP_SLEEP: '5', YT_DLP_TIMEOUT_SEC: '1' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /yt-dlp.*did not finish in 1 s/)
})

test('a cache file is written whole or not at all', async () => {
  const { writeJsonAtomic } = await import('../lib/cache.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'yt-outliers-cache-'))
  const file = join(dir, 'c', 'search-x.json')
  writeJsonAtomic(file, { a: 1 })
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 1 })
  const halfWrite = (p, data) => { writeFileSync(p, data.slice(0, 3)); throw new Error('disk full') }
  assert.throws(() => writeJsonAtomic(file, { a: 2, long: 'x'.repeat(100) }, { write: halfWrite }), /disk full/)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 1 }, 'the old cache is untouched')
  const { readdirSync } = await import('node:fs')
  assert.deepEqual(readdirSync(join(dir, 'c')), ['search-x.json'], 'no temp file left behind')
})

test('a cache folder in the config is shared across runs, so a recheck tomorrow reuses the searches', () => {
  const shared = mkdtempSync(join(tmpdir(), 'yt-outliers-cache-'))
  const r = run({ queries: ['ai agent cli'], thumbs: false, skipNewest: 0, out: 'res', cache: shared }, { YT_DLP: fake })
  assert.equal(r.status, 0, r.stderr)
  assert.ok(readdirSync(shared).some(f => f.startsWith('search-')), 'the search is cached in the shared folder')
  assert.equal(existsSync(join(r.dir, 'res', 'cache')), false)
})

test('video details that yt-dlp refuses are counted and the reason is written next to the results', () => {
  const r = run({ queries: ['ai agent cli'], thumbs: false, skipNewest: 0, out: 'res' }, { YT_DLP: fake, FAKE_YTDLP_BLOCK: '1' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /no details for 2 of 2 videos/)
  const p = JSON.parse(readFileSync(join(r.dir, 'res', 'detail-problems.json'), 'utf8'))
  assert.equal(p.failed, 2)
  assert.equal(p.total, 2)
  assert.match(p.reason, /Sign in to confirm you.re not a bot/)
  assert.ok(!p.reason.includes('example.test'), 'only the first sentence of the reason')
})

test('a run where every detail works leaves no detail-problems.json', () => {
  const r = run({ queries: ['ai agent cli'], thumbs: false, skipNewest: 0, out: 'res' }, { YT_DLP: fake })
  assert.equal(r.status, 0, r.stderr)
  assert.ok(!existsSync(join(r.dir, 'res', 'detail-problems.json')))
})

test('search with window "month" asks yt-dlp for the results page with the month filter', () => {
  const log = join(mkdtempSync(join(tmpdir(), 'yt-dlp-log-')), 'calls.jsonl')
  const r = run({ queries: ['q'], window: 'month', perQuery: 40, thumbs: false, skipNewest: 0, out: 'res' }, { YT_DLP: fake, FAKE_YTDLP_LOG: log })
  assert.equal(r.status, 0, r.stderr)
  const calls = readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const searches = calls.filter(a => a.at(-1).startsWith('https://www.youtube.com/results?'))
  assert.equal(searches.length, 1)
  assert.equal(searches[0].at(-1), 'https://www.youtube.com/results?search_query=q&sp=CAMSBAgEEAE%3D')
  const i = searches[0].indexOf('--playlist-end')
  assert.ok(i > 0 && searches[0][i + 1] === '40', JSON.stringify(searches[0]))
  assert.equal(r.rows[0].id, 'vid1')
})

test('a window search and a plain search of the same query use different cache files', () => {
  const shared = mkdtempSync(join(tmpdir(), 'yt-outliers-cache-'))
  const a = run({ queries: ['q'], window: 'week', thumbs: false, skipNewest: 0, out: 'res', cache: shared }, { YT_DLP: fake })
  const b = run({ queries: ['q'], thumbs: false, skipNewest: 0, out: 'res', cache: shared }, { YT_DLP: fake })
  assert.equal(a.status, 0, a.stderr)
  assert.equal(b.status, 0, b.stderr)
  assert.equal(readdirSync(shared).filter(f => f.startsWith('search-')).length, 2)
})

test('an unknown window fails with a message naming it', () => {
  const r = run({ queries: ['q'], window: 'year', thumbs: false }, { YT_DLP: fake })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /window "year"/)
})

test('baselineExcludesHit scores a breakout against the rest of its channel', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-world-'))
  const world = join(dir, 'world.json')
  const others = [1000, 2000, 3000, 4000, 5000].map((v, i) => ({ id: `c1-${i}`, title: `u${i}`, view_count: v, duration: 600 }))
  writeFileSync(world, JSON.stringify({
    search: [{ id: 'hit', title: 'The hit', channel: 'One', channel_id: 'c1', view_count: 90000, duration: 600 }],
    channels: { c1: { title: 'One', followers: 2000, uploads: [{ id: 'hit', title: 'The hit', view_count: 90000, duration: 600 }, ...others] } },
    videos: { hit: { upload_date: '20261110', like_count: 5, comment_count: 1, description: 'd' } },
  }))
  const cfg = { queries: ['q'], thumbs: false, skipNewest: 0, minViews: 0, out: 'res' }
  const plain = run(cfg, { YT_DLP: fake, FAKE_WORLD: world })
  assert.equal(plain.status, 0, plain.stderr)
  assert.equal(plain.rows[0].channelMedian, 3500, 'the hit counts in its own baseline without the flag')
  const r = run({ ...cfg, baselineExcludesHit: true }, { YT_DLP: fake, FAKE_WORLD: world })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.rows[0].id, 'hit')
  assert.equal(r.rows[0].channelMedian, 3000)
  assert.equal(r.rows[0].score, 30)
})

test('freshSince skips cached searches and details written before it, and keeps the cached channel listings', () => {
  const shared = mkdtempSync(join(tmpdir(), 'yt-outliers-cache-'))
  const log = join(mkdtempSync(join(tmpdir(), 'yt-dlp-log-')), 'calls.jsonl')
  const cfg = { queries: ['q'], window: 'month', thumbs: false, skipNewest: 0, out: 'res', cache: shared }
  const first = run(cfg, { YT_DLP: fake })
  assert.equal(first.status, 0, first.stderr)
  const cachedRun = run(cfg, { YT_DLP: fake, FAKE_YTDLP_LOG: log })
  assert.equal(cachedRun.status, 0, cachedRun.stderr)
  assert.equal(existsSync(log), false, 'a second run inside the cache asks yt-dlp nothing')
  const r = run({ ...cfg, freshSince: new Date().toISOString() }, { YT_DLP: fake, FAKE_YTDLP_LOG: log })
  assert.equal(r.status, 0, r.stderr)
  const urls = readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l).at(-1))
  assert.equal(urls.filter(u => u.startsWith('https://www.youtube.com/results?')).length, 1, 'the search ran again')
  assert.equal(urls.filter(u => u.includes('watch?v=')).length, 2, 'the details ran again')
  assert.equal(urls.filter(u => u.endsWith('/videos')).length, 0, 'the channel listings came from the cache')
  assert.equal(r.rows[0].id, 'vid1')
})

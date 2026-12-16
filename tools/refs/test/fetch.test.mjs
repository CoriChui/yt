import Ajv from 'ajv'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { fetchAll, fetchVideo, slimSnapshot } from '../lib/fetch.mjs'
import { libraryDir } from '../lib/paths.mjs'
import { readRecord } from '../lib/records.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const dump = () => JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'dump-single.json'), 'utf8'))
const schema = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', '..', 'schema', 'refs-snapshot.schema.json'), 'utf8'))
const valid = (v) => new Ajv({ allErrors: true }).compile(schema)(v)

const NOW = Date.parse('2026-12-01T00:00:00Z')
const DAY = 24 * 3600 * 1000
const ID = 'aaaaaaaaaaa'
const idOf = (i) => `v${String(i).padStart(10, '0')}`

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-fetch-'))
  t.after(() => fs.rmSync(d, { recursive: true, force: true }))
  return d
}
const configOf = (base, extra = {}) => ({ paths: { outputBase: base }, outliers: { ytdlp: { sleepRequests: 0, maxParallel: 1, cookiesFromBrowser: null } }, ...extra })
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')])

/** Fake yt-dlp and HTTP. dumpOf(id) gives the dump; responses: url -> {status, body}. */
function fakes({ dumpOf = (id) => ({ ...dump(), id }), http = {}, block = false, recording = false } = {}) {
  const calls = { run: [], get: [], magick: [], transcribe: [], measure: [] }
  const deps = {
    now: NOW,
    log: () => {},
    isRecording: () => recording,
    run: async (args, target) => {
      calls.run.push(target)
      if (block) return { status: 1, stdout: '', stderr: 'ERROR: HTTP Error 429: Too Many Requests' }
      const id = target.slice(-11)
      return { status: 0, stdout: JSON.stringify(dumpOf(id)), stderr: '' }
    },
    get: async (url) => {
      calls.get.push(url)
      for (const [k, v] of Object.entries(http)) if (url.includes(k)) return v
      return { status: 200, body: JPG }
    },
    magick: (from, to) => {
      calls.magick.push([from, to])
      fs.writeFileSync(to, JPG)
    },
    transcribe: async (id, dir, o) => {
      calls.transcribe.push([id, dir, o])
      return null
    },
    measure: async (id, dir, snap, o) => {
      calls.measure.push([id, dir, snap.id, o])
      return null
    },
  }
  return { deps, calls }
}

// ---- slimSnapshot

test('slimSnapshot: slim, small, sb0 storyboard, tile_sec, language, valid against the schema', () => {
  const s = slimSnapshot(dump(), { lane: 'proven', now: NOW, rubricVersion: 1 })
  for (const k of ['formats', 'automatic_captions', 'subtitles', 'thumbnails', 'requested_formats', 'requested_downloads']) assert.equal(k in s, false, k)
  assert.ok(JSON.stringify(s).length < 20 * 1024)
  assert.equal(s.storyboard.level, 'sb0')
  assert.equal(s.storyboard.tile_sec, 89.15625 / 9)
  assert.equal(s.storyboard.rows, 3)
  assert.equal(s.storyboard.cols, 3)
  assert.equal(s.storyboard.fragments.length, 3)
  assert.equal(s.published_at, '2024-02-21T17:58:45Z')
  assert.equal(s.followers, 57300)
  assert.equal(s.language, 'en')
  assert.deepEqual(s.chapters[0], { start: 0, end: 60, title: 'Start' })
  assert.deepEqual(s.heatmap[1], { start: 10, end: 20, value: 0.8 })
  assert.equal(s.heatmap_reason, null)
  assert.equal(s.thumb, null)
  assert.equal(s.refetch_after, null)
  assert.equal(s.refetched_at, null)
  assert.equal(valid(s), true)
})

test('slimSnapshot: no heatmap gives null and the reason', () => {
  const d = dump()
  delete d.heatmap
  const s = slimSnapshot(d, { lane: 'proven', now: NOW, rubricVersion: 1 })
  assert.equal(s.heatmap, null)
  assert.equal(s.heatmap_reason, 'not in the page')
  assert.equal(valid(s), true)
})

test('slimSnapshot: only sb1 present gives level sb1; none gives null; no language gives null', () => {
  const d = dump()
  d.formats = d.formats.filter((f) => f.format_id !== 'sb0' && f.format_id !== 'sb2')
  delete d.language
  const s = slimSnapshot(d, { lane: 'proven', now: NOW, rubricVersion: 1 })
  assert.equal(s.storyboard.level, 'sb1')
  assert.equal(s.storyboard.tile_sec, 125 / 25)
  assert.equal(s.language, null)
  d.formats = d.formats.filter((f) => !f.format_id.startsWith('sb'))
  assert.equal(slimSnapshot(d, { lane: 'proven', now: NOW, rubricVersion: 1 }).storyboard, null)
})

test('slimSnapshot: without sb0 takes the largest of sb1 and sb2', () => {
  const d = dump()
  d.formats = d.formats.filter((f) => f.format_id !== 'sb0')
  assert.equal(slimSnapshot(d, { lane: 'proven', now: NOW, rubricVersion: 1 }).storyboard.level, 'sb1')
})

test('slimSnapshot: a trending snapshot gets refetch_after 14 days after publishing', () => {
  const s = slimSnapshot(dump(), { lane: 'trending', now: NOW, rubricVersion: 1 })
  assert.equal(s.refetch_after, new Date(1708538325 * 1000 + 14 * DAY).toISOString().replace('.000Z', 'Z'))
  assert.equal(slimSnapshot(dump(), { lane: 'control', now: NOW, rubricVersion: 1 }).refetch_after, null)
})

// ---- fetchVideo

test('fetchVideo: writes snapshot, thumb and sprites; the snapshot is valid', async (t) => {
  const base = tmp(t)
  const config = configOf(base)
  const { deps, calls } = fakes()
  const r = await fetchVideo(ID, { lane: 'proven', config, deps })
  assert.equal(r.state, 'ok')
  const dir = libraryDir(config, ID)
  const snap = readRecord(path.join(dir, 'snapshot.json'))
  assert.equal(valid(snap), true)
  assert.deepEqual(snap.thumb, { file: 'thumb.jpg', size: 'maxresdefault' })
  assert.deepEqual(fs.readdirSync(path.join(dir, 'sprites')).sort(), ['sb-00.jpg', 'sb-01.jpg', 'sb-02.jpg'])
  assert.ok(fs.existsSync(path.join(dir, 'thumb.jpg')))
  assert.deepEqual(calls.transcribe[0].slice(0, 2), [ID, dir])
  assert.deepEqual(calls.transcribe[0][2], { duration: 200, language: 'en' })
  assert.equal(calls.measure.length, 1)
})

test('fetchVideo: maxresdefault 404 falls back to sddefault', async (t) => {
  const base = tmp(t)
  const config = configOf(base)
  const sd = Buffer.from('SDBODY')
  const { deps, calls } = fakes({ http: { 'maxresdefault.jpg': { status: 404, body: Buffer.alloc(0) }, 'sddefault.jpg': { status: 200, body: sd } } })
  await fetchVideo(ID, { lane: 'proven', config, deps })
  const dir = libraryDir(config, ID)
  assert.deepEqual(fs.readFileSync(path.join(dir, 'thumb.jpg')), sd)
  assert.equal(readRecord(path.join(dir, 'snapshot.json')).thumb.size, 'sddefault')
  assert.ok(calls.get.some((u) => u.endsWith('/vi/aaaaaaaaaaa/maxresdefault.jpg')))
  assert.equal(calls.get.some((u) => u.includes('mqdefault')), false)
})

test('fetchVideo: all three thumbnails missing leaves thumb null, still ok', async (t) => {
  const config = configOf(tmp(t))
  const { deps } = fakes({ http: { '/vi/': { status: 404, body: Buffer.alloc(0) } } })
  const r = await fetchVideo(ID, { lane: 'proven', config, deps })
  assert.equal(r.state, 'ok')
  assert.equal(readRecord(path.join(libraryDir(config, ID), 'snapshot.json')).thumb, null)
})

test('fetchVideo: a WebP sprite is kept as webp and converted to jpg with magick once', async (t) => {
  const config = configOf(tmp(t))
  const { deps, calls } = fakes({ http: { 'M0.jpg': { status: 200, body: WEBP } } })
  await fetchVideo(ID, { lane: 'proven', config, deps })
  const dir = path.join(libraryDir(config, ID), 'sprites')
  assert.equal(calls.magick.length, 1)
  assert.deepEqual(fs.readFileSync(path.join(dir, 'sb-00.webp')), WEBP)
  assert.ok(fs.existsSync(path.join(dir, 'sb-00.jpg')))
})

test('fetchVideo: second run is kept and makes no calls; --refresh fetches again', async (t) => {
  const config = configOf(tmp(t))
  const a = fakes()
  assert.equal((await fetchVideo(ID, { lane: 'proven', config, deps: a.deps })).state, 'ok')
  const b = fakes()
  assert.equal((await fetchVideo(ID, { lane: 'proven', config, deps: b.deps })).state, 'kept')
  assert.equal(b.calls.run.length + b.calls.get.length, 0)
  const c = fakes()
  assert.equal((await fetchVideo(ID, { lane: 'proven', config, deps: c.deps, refresh: true })).state, 'ok')
  assert.equal(c.calls.run.length, 1)
})

test('fetchVideo: a control gets snapshot, thumbnail and measures, no sprites, no transcript', async (t) => {
  const config = configOf(tmp(t))
  const { deps, calls } = fakes()
  assert.equal((await fetchVideo(ID, { lane: 'control', config, deps })).state, 'ok')
  const dir = libraryDir(config, ID)
  assert.ok(fs.existsSync(path.join(dir, 'thumb.jpg')))
  assert.equal(fs.existsSync(path.join(dir, 'sprites')), false)
  assert.equal(readRecord(path.join(dir, 'snapshot.json')).lane, 'control')
  assert.equal(calls.get.length, 1)
  assert.equal(calls.transcribe.length, 0)
  assert.equal(calls.measure.length, 1)
})

test('fetchVideo: a refusal is blocked and writes nothing; another error is failed', async (t) => {
  const config = configOf(tmp(t))
  const a = fakes({ block: true })
  const r = await fetchVideo(ID, { lane: 'proven', config, deps: a.deps })
  assert.equal(r.state, 'blocked')
  assert.equal(fs.existsSync(libraryDir(config, ID)), false)
  const b = fakes()
  b.deps.run = async () => ({ status: 1, stdout: '', stderr: 'ERROR: Video unavailable' })
  const f = await fetchVideo(ID, { lane: 'proven', config, deps: b.deps })
  assert.equal(f.state, 'failed')
  assert.match(f.why, /unavailable/)
})

test('fetchVideo: a trending snapshot published 15 days ago is refetched once, the third run makes no call', async (t) => {
  const config = configOf(tmp(t))
  const published = Math.floor((NOW - 15 * DAY) / 1000)
  const dumpOf = (id) => ({ ...dump(), id, timestamp: published, view_count: 100 })
  const a = fakes({ dumpOf })
  assert.equal((await fetchVideo(ID, { lane: 'trending', config, deps: a.deps })).state, 'ok')
  const file = path.join(libraryDir(config, ID), 'snapshot.json')
  assert.equal(readRecord(file).refetched_at, null)

  const b = fakes({ dumpOf: (id) => ({ ...dumpOf(id), view_count: 5000 }) })
  assert.equal((await fetchVideo(ID, { lane: 'trending', config, deps: b.deps })).state, 'ok')
  assert.equal(b.calls.run.length, 1)
  const after = readRecord(file)
  assert.equal(after.view_count, 5000)
  assert.equal(after.refetched_at, new Date(NOW).toISOString())
  assert.deepEqual(after.thumb, { file: 'thumb.jpg', size: 'maxresdefault' })
  assert.equal(b.calls.get.length, 0)
  assert.deepEqual(b.calls.measure.map((m) => m[3]), [{ refetched: true }])

  const c = fakes()
  assert.equal((await fetchVideo(ID, { lane: 'trending', config, deps: c.deps })).state, 'kept')
  assert.equal(c.calls.run.length + c.calls.get.length, 0)
  assert.deepEqual(c.calls.measure.map((m) => m[3]), [{ refetched: false }])
})

test('fetchVideo: a trending snapshot not yet 14 days old is kept', async (t) => {
  const config = configOf(tmp(t))
  const dumpOf = (id) => ({ ...dump(), id, timestamp: Math.floor((NOW - 3 * DAY) / 1000) })
  await fetchVideo(ID, { lane: 'trending', config, deps: fakes({ dumpOf }).deps })
  const b = fakes()
  assert.equal((await fetchVideo(ID, { lane: 'trending', config, deps: b.deps })).state, 'kept')
  assert.equal(b.calls.run.length, 0)
})

// ---- fetchAll

const setOf = (n, { trending = 0, controls = 0 } = {}) => ({
  proven: Array.from({ length: n }, (_, i) => ({ id: idOf(i) })),
  trending: Array.from({ length: trending }, (_, i) => ({ id: idOf(100 + i) })),
  controls: Array.from({ length: controls }, (_, i) => ({ id: idOf(200 + i), channel_id: 'UC1', of: idOf(0) })),
})

test('fetchAll: refuses while OBS records, before any call', async (t) => {
  const config = configOf(tmp(t))
  const { deps, calls } = fakes({ recording: true })
  await assert.rejects(fetchAll(setOf(2), { config, root: null, deps }), /recording/)
  assert.equal(calls.run.length + calls.get.length, 0)
})

test('fetchAll: lanes by list, one line per video and the summary', async (t) => {
  const config = configOf(tmp(t))
  const { deps, calls } = fakes({ dumpOf: (id) => ({ ...dump(), id, timestamp: Math.floor((NOW - 2 * DAY) / 1000) }) })
  const lines = []
  deps.log = (l) => lines.push(l)
  const r = await fetchAll(setOf(2, { trending: 1, controls: 1 }), { config, root: null, deps })
  assert.equal(r.fetched, 4)
  assert.equal(readRecord(path.join(libraryDir(config, idOf(100)), 'snapshot.json')).lane, 'trending')
  assert.equal(readRecord(path.join(libraryDir(config, idOf(200)), 'snapshot.json')).lane, 'control')
  assert.equal(calls.transcribe.length, 3)
  assert.equal(lines.at(-1), 'fetched 4, kept 0, blocked 0 (run again later), failed 0')
  assert.equal(lines.length, 5)
  const again = await fetchAll(setOf(2, { trending: 1, controls: 1 }), { config, root: null, deps: fakes().deps })
  assert.equal(again.kept, 4)
})

test('fetchAll: every call refused with 429 stops after 5 in a row; the earlier ones stay stored', async (t) => {
  const config = configOf(tmp(t))
  const flaky = fakes({})
  let n = 0
  const inner = flaky.deps.run
  flaky.deps.run = async (a, target) => (++n <= 3 ? inner(a, target) : { status: 1, stdout: '', stderr: 'ERROR: HTTP Error 429: Too Many Requests' })
  const lines = []
  flaky.deps.log = (l) => lines.push(l)
  const r = await fetchAll(setOf(12), { config, root: null, deps: flaky.deps })
  assert.equal(n, 8)
  assert.equal(r.fetched, 3)
  assert.equal(r.blocked, 9)
  for (let i = 0; i < 3; i++) assert.ok(fs.existsSync(path.join(libraryDir(config, idOf(i)), 'snapshot.json')))
  assert.equal(fs.existsSync(path.join(libraryDir(config, idOf(3)), 'snapshot.json')), false)
  assert.equal(lines.at(-1), 'fetched 3, kept 0, blocked 9 (run again later), failed 0')
  assert.ok(lines.some((l) => /Apify fallback is off/.test(l)))
  // a rerun fetches only what is missing
  const again = fakes()
  const r2 = await fetchAll(setOf(12), { config, root: null, deps: again.deps })
  assert.equal(r2.kept, 3)
  assert.equal(r2.fetched, 9)
  assert.equal(again.calls.run.length, 9)
})

test('fetchAll: a success between refusals resets the streak', async (t) => {
  const config = configOf(tmp(t))
  const { deps } = fakes()
  let n = 0
  const inner = deps.run
  deps.run = async (a, target) => (++n % 5 === 0 ? { status: 1, stdout: '', stderr: 'Sign in to confirm you are not a bot' } : inner(a, target))
  const r = await fetchAll(setOf(10), { config, root: null, deps })
  assert.equal(r.blocked, 2)
  assert.equal(r.fetched, 8)
})

test('fetchAll: apify fallback after two refusals in a row, token in a header only', async (t) => {
  const config = configOf(tmp(t), { refs: { apify: { actor: 'someone/youtube-scraper' } } })
  const { deps } = fakes({ block: true })
  const lines = []
  deps.log = (l) => lines.push(l)
  deps.apifyToken = () => 'SECRET-TOKEN'
  const asked = []
  deps.apify = async ({ actor, token, ids }) => {
    asked.push({ actor, token, ids })
    return ids.map((id) => ({ id, title: `T ${id}`, channelName: 'Ch', channelId: 'UC1', numberOfSubscribers: 10, date: '2026-11-01T10:00:00.000Z', duration: '00:03:20', viewCount: 5, likes: 2, commentsCount: 1, hashtags: ['x'], text: 'desc' }))
  }
  const r = await fetchAll(setOf(4), { config, root: null, deps })
  assert.equal(asked[0].actor, 'someone/youtube-scraper')
  assert.deepEqual(asked[0].ids, [idOf(0), idOf(1)])
  assert.equal(r.fetched, 4)
  assert.equal(r.blocked, 0)
  const snap = readRecord(path.join(libraryDir(config, idOf(0)), 'snapshot.json'))
  assert.equal(snap.title, `T ${idOf(0)}`)
  assert.equal(snap.duration, 200)
  assert.equal(snap.heatmap, null)
  assert.equal(snap.storyboard, null)
  assert.equal(valid(snap), true)
  assert.equal(lines.join('\n').includes('SECRET-TOKEN'), false)
  assert.equal(fs.readFileSync(path.join(libraryDir(config, idOf(0)), 'snapshot.json'), 'utf8').includes('SECRET'), false)
})

test('fetchAll: actor set but no token prints one line and stays blocked', async (t) => {
  const config = configOf(tmp(t), { refs: { apify: { actor: 'someone/youtube-scraper' } } })
  const { deps } = fakes({ block: true })
  const lines = []
  deps.log = (l) => lines.push(l)
  deps.apifyToken = () => null
  deps.apify = async () => assert.fail('no token, no call')
  const r = await fetchAll(setOf(3), { config, root: null, deps })
  assert.equal(r.blocked, 3)
  assert.equal(lines.filter((l) => /apify/i.test(l)).length, 1)
})

test('apify and defaults: actor is null with a why', () => {
  const d = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', '..', 'config', 'defaults.json'), 'utf8'))
  assert.equal(d.refs.apify.actor, null)
  assert.equal(d.refs.why.apify, 'off until an actor is chosen; a run spends the free monthly credit')
})

test('fetchVideo: a control later picked as proven is fetched again for sprites and a transcript; the lane never goes down', async (t) => {
  const config = configOf(tmp(t))
  const dir = libraryDir(config, ID)
  assert.equal((await fetchVideo(ID, { lane: 'control', config, deps: fakes().deps })).state, 'ok')
  assert.equal(fs.existsSync(path.join(dir, 'sprites')), false)
  const b = fakes()
  assert.equal((await fetchVideo(ID, { lane: 'proven', config, deps: b.deps })).state, 'ok')
  assert.equal(b.calls.run.length, 1)
  assert.ok(fs.existsSync(path.join(dir, 'sprites')))
  assert.equal(readRecord(path.join(dir, 'snapshot.json')).lane, 'proven')
  assert.equal(b.calls.transcribe.length, 1)
  assert.equal(b.calls.measure.length, 1)
  // a later study that has it as a control keeps proven and makes no call
  const c = fakes()
  assert.equal((await fetchVideo(ID, { lane: 'control', config, deps: c.deps })).state, 'kept')
  assert.equal(c.calls.run.length, 0)
  assert.equal(readRecord(path.join(dir, 'snapshot.json')).lane, 'proven')
})

test('fetchVideo: a trending video picked as proven raises its lane without a call', async (t) => {
  const config = configOf(tmp(t))
  const dumpOf = (id) => ({ ...dump(), id, timestamp: Math.floor((NOW - 3 * DAY) / 1000) })
  await fetchVideo(ID, { lane: 'trending', config, deps: fakes({ dumpOf }).deps })
  const b = fakes()
  assert.equal((await fetchVideo(ID, { lane: 'proven', config, deps: b.deps })).state, 'kept')
  assert.equal(b.calls.run.length, 0)
  assert.equal(readRecord(path.join(libraryDir(config, ID), 'snapshot.json')).lane, 'proven')
})

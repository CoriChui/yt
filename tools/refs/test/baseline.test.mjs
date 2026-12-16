import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { channelCacheFile } from '../../outliers/lib/cache.mjs'
import { listingOf, searchCacheFile, multipleOf, rankKey } from '../lib/baseline.mjs'
import { feedUrl, fetchFeed, parseFeed } from '../lib/rss.mjs'
import { refsConfig } from '../lib/paths.mjs'

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures')
const cfg = refsConfig({}).proven
const NOW = Date.parse('2026-12-01T00:00:00Z')
const DAY = 24 * 3600 * 1000
const vid = (i, views = 10000, duration = 600) => ({ id: `v${String(i).padStart(10, '0')}`, view_count: views, duration })
const listing = n => Array.from({ length: n }, (_, i) => vid(i))
const feedRow = (e, ageDays) => ({ id: e.id, published_at: new Date(NOW - ageDays * DAY).toISOString(), views: e.view_count })
const hit = { id: 'HIT00000000', view_count: 250000, duration: 600 }

test('feed dates drop the newest 3, baseline of 30 at 10000', () => {
  const l = [hit, ...listing(40)]
  const feed = l.slice(0, 15).map((e, i) => feedRow(e, i < 4 ? 5 : 40))
  const r = multipleOf({ hit, listing: l, feed, otherHits: new Set(), now: NOW, cfg })
  assert.equal(r.median, 10000)
  assert.equal(r.videos, 30)
  assert.equal(r.age_skip, 'feed')
  assert.equal(r.multiple, 25)
})

test('young videos are left out of the median', () => {
  const l = listing(40)
  l[0].view_count = 1; l[1].view_count = 1; l[2].view_count = 1
  const feed = l.slice(0, 15).map((e, i) => feedRow(e, i < 3 ? 5 : 40))
  const r = multipleOf({ hit, listing: l, feed, now: NOW, cfg })
  assert.equal(r.median, 10000)
})

test('BanDana: a tiny baseline gives no multiple', () => {
  const l = Array.from({ length: 40 }, (_, i) => vid(i, 45))
  const feed = l.slice(0, 15).map(e => feedRow(e, 60))
  assert.deepEqual(multipleOf({ hit, listing: l, feed, now: NOW, cfg }), { multiple: null, why: 'baseline median under 1000 views' })
})

test('under 10 baseline videos', () => {
  const l = listing(8)
  const feed = l.map(e => feedRow(e, 60))
  assert.deepEqual(multipleOf({ hit, listing: l, feed, now: NOW, cfg }), { multiple: null, why: 'baseline under 10 videos' })
})

test('every feed row young: feed-capped skips the first 15 listing entries', () => {
  const l = listing(40)
  l.slice(0, 15).forEach(e => (e.view_count = 1))
  const feed = l.slice(0, 15).map(e => feedRow(e, 3))
  const r = multipleOf({ hit, listing: l, feed, now: NOW, cfg })
  assert.equal(r.age_skip, 'feed-capped')
  assert.equal(r.videos, 25)
  assert.equal(r.median, 10000)
})

test('no feed: the newest 5 are dropped, age_skip count', () => {
  const l = listing(40)
  l.slice(0, 5).forEach(e => (e.view_count = 1))
  const r = multipleOf({ hit, listing: l, feed: null, now: NOW, cfg })
  assert.equal(r.age_skip, 'count')
  assert.equal(r.median, 10000)
  assert.equal(r.videos, 30)
})

test('the hit and other hits stay out of the baseline', () => {
  const l = listing(45)
  const other = l[20]
  other.view_count = 9e6
  const l2 = [hit, ...l]
  const r = multipleOf({ hit, listing: l2, feed: null, otherHits: new Set([other.id]), now: NOW, cfg })
  assert.equal(r.median, 10000)
})

test('long format ignores Shorts in the listing; shorts format keeps them', () => {
  const l = [...listing(8), ...Array.from({ length: 20 }, (_, i) => vid(100 + i, 10000, 30))]
  assert.equal(multipleOf({ hit, listing: l, feed: null, now: NOW, cfg }).why, 'baseline under 10 videos')
  assert.equal(multipleOf({ hit, listing: l, feed: null, now: NOW, cfg, format: 'shorts' }).videos, 23)
})

test('thresholds come from cfg', () => {
  const l = listing(40)
  const r = multipleOf({ hit, listing: l, feed: null, now: NOW, cfg: { ...cfg, baselineVideos: 12 } })
  assert.equal(r.videos, 12)
})

test('rankKey: log10 with a cap', () => {
  assert.equal(rankKey(10, 100), 1)
  assert.equal(rankKey(1000, 100), 2)
})

test('parseFeed: 15 rows, ISO dates, integer views', () => {
  const rows = parseFeed(fs.readFileSync(path.join(FIX, 'feed.xml'), 'utf8'))
  assert.equal(rows.length, 15)
  for (const r of rows) {
    assert.match(r.id, /^vid\d{8}$/)
    assert.equal(new Date(r.published_at).toISOString(), r.published_at)
    assert.ok(Number.isInteger(r.views))
  }
  assert.equal(rows[0].views, 12000)
})

test('feedUrl', () => {
  assert.ok(feedUrl('UCabc', 'shorts').includes('playlist_id=UUSHabc'))
  assert.ok(feedUrl('UCabc', 'long').includes('playlist_id=UULFabc'))
  assert.ok(feedUrl('UCabc', 'all').includes('channel_id=UCabc'))
})

test('fetchFeed: rows on 200, null otherwise', async () => {
  const xml = fs.readFileSync(path.join(FIX, 'feed.xml'), 'utf8')
  const seen = []
  const ok = await fetchFeed('UCabc', 'long', { fetch: async u => (seen.push(u), { status: 200, text: async () => xml }) })
  assert.equal(ok.length, 15)
  assert.ok(seen[0].includes('UULFabc'))
  assert.equal(await fetchFeed('UCabc', 'long', { fetch: async () => ({ status: 404, text: async () => '' }) }), null)
  assert.equal(await fetchFeed('UCabc', 'long', { fetch: async () => { throw new Error('offline') } }), null)
})

test('listingOf: a yt-dlp call is cached in sharedDir/listings, second call spawns nothing', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-listing-'))
  const config = { paths: { outputBase: out } }
  const calls = []
  const spawn = (bin, args) => {
    calls.push(args)
    return { status: 0, stdout: JSON.stringify({ channel: 'C', channel_follower_count: 9, entries: [{ id: 'a', title: 't', view_count: 5, duration: 100, extra: 1 }] }) }
  }
  const a = listingOf({ config, channelId: 'UCabc', spawn })
  assert.deepEqual(a.entries, [{ id: 'a', title: 't', view_count: 5, duration: 100 }])
  assert.equal(calls.length, 1)
  assert.ok(calls[0].includes('--playlist-end') && calls[0].includes(String(cfg.baselineVideos + 15)))
  assert.equal(calls[0].at(-2), '--')
  assert.equal(calls[0].at(-1), 'https://www.youtube.com/channel/UCabc/videos')
  assert.deepEqual(listingOf({ config, channelId: 'UCabc', spawn }), a)
  assert.equal(calls.length, 1)
  listingOf({ config, channelId: 'UCabc', format: 'shorts', spawn })
  assert.equal(calls.at(-1).at(-1), 'https://www.youtube.com/channel/UCabc/shorts')
  assert.equal(listingOf({ config, channelId: 'UCx', spawn: () => ({ status: 1, stderr: 'boom' }) }), null)
})

test('listingOf: reads the scout cache file at the default limits (35 long, 34 shorts)', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-listing-'))
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-cache-'))
  const config = { paths: { outputBase: out } }
  const fixture = JSON.parse(fs.readFileSync(path.join(FIX, 'listing.json'), 'utf8'))
  const longFile = channelCacheFile(cacheDir, 'https://www.youtube.com/channel/UCabc', 35)
  assert.equal(searchCacheFile(config, cacheDir, 'UCabc', 'long'), longFile)
  fs.writeFileSync(longFile, JSON.stringify(fixture))
  const noSpawn = () => assert.fail('no spawn')
  assert.equal(listingOf({ config, channelId: 'UCabc', cacheDirs: [cacheDir], spawn: noSpawn }).entries.length, 12)
  const shortsFile = path.join(cacheDir, `shorts-${crypto.createHash('sha256').update('UCabc:34').digest('hex').slice(0, 12)}.json`)
  assert.equal(searchCacheFile(config, cacheDir, 'UCabc', 'shorts'), shortsFile)
  fs.writeFileSync(shortsFile, JSON.stringify({ followers: 1, entries: fixture.entries, none: false }))
  assert.equal(listingOf({ config, channelId: 'UCabc', format: 'shorts', cacheDirs: [cacheDir], spawn: noSpawn }).entries.length, 12)
})

test('listingOf: files older than 7 days are fetched again', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-listing-'))
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-cache-'))
  const config = { paths: { outputBase: out } }
  const file = channelCacheFile(cacheDir, 'https://www.youtube.com/channel/UCabc', 35)
  fs.writeFileSync(file, JSON.stringify({ entries: [{ id: 'old', view_count: 1, duration: 100 }] }))
  const old = new Date(Date.now() - 8 * DAY)
  fs.utimesSync(file, old, old)
  let calls = 0
  const spawn = () => (calls++, { status: 0, stdout: JSON.stringify({ entries: [{ id: 'new', view_count: 2, duration: 100 }] }) })
  assert.equal(listingOf({ config, channelId: 'UCabc', cacheDirs: [cacheDir], spawn }).entries[0].id, 'new')
  const listings = path.join(out, '_study', '_refs', 'listings')
  for (const f of fs.readdirSync(listings)) fs.utimesSync(path.join(listings, f), old, old)
  assert.equal(listingOf({ config, channelId: 'UCabc', cacheDirs: [cacheDir], spawn }).entries[0].id, 'new')
  assert.equal(calls, 2)
})

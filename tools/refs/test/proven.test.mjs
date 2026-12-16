import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { provenCandidates, existingRows, makeRunSearch } from '../lib/proven.mjs'

const NOW = Date.parse('2026-12-01T00:00:00Z')
const DAY = 24 * 3600 * 1000
const ymd = ageDays => new Date(NOW - ageDays * DAY).toISOString().slice(0, 10).replace(/-/g, '')
const config = { paths: { outputBase: '/nonexistent/out' } }
const doc = (qs, format = 'long') => ({ schema_version: 1, format, channel: 'c', queries: qs.map(q => ({ q, from: 'owner' })), hash: 'abc123abc123' })
const row = (i, o = {}) => ({ id: `r${String(i).padStart(10, '0')}`, title: `t${i}`, channel: `ch${i}`, channel_id: `UC${String(i).padStart(22, '0')}`, view_count: 500000, duration: 600, queries: ['a'], score: 100 - i, upload_date: ymd(200), ...o })
const entries = (n, views = 10000) => Array.from({ length: n }, (_, i) => ({ id: `e${String(i).padStart(10, '0')}`, view_count: views, duration: 600 }))
const listingOf = ({ channelId }) => ({ entries: entries(40), channel: channelId })
const noFeed = async () => null
const run = (over = {}) => provenCandidates({ queriesDoc: doc(['a']), root: null, config, existing: [], runSearch: async () => [], fetchFeed: noFeed, listingOf, now: NOW, ...over })

test('a query covered by an existing row is not searched again', async () => {
  const seen = []
  const out = await run({ queriesDoc: doc(['a', 'b']), existing: [row(1, { queries: ['A'] })], runSearch: async (qs, format, dir) => { seen.push({ qs, format, dir }); return [] } })
  assert.deepEqual(seen.map(s => s.qs), [['b']])
  assert.equal(seen[0].format, 'long')
  assert.equal(seen[0].dir, path.join('/nonexistent/out', '_study', '_refs', 'search', 'abc123abc123'))
  assert.equal(out.length, 1)
})

test('no search when every query is covered', async () => {
  let called = false
  await run({ existing: [row(1)], runSearch: async () => { called = true; return [] } })
  assert.equal(called, false)
})

test('the 4,489x BanDana row is dropped on its baseline', async () => {
  const bandana = row(1, { channel: 'BanDana', view_count: 201993, duration: 24583, score: 4488, upload_date: ymd(400) })
  const out = await run({ existing: [bandana], listingOf: () => ({ entries: entries(40, 45) }) })
  assert.equal(out[0].drop, 'baseline median under 1000 views')
  assert.equal(out[0].multiple, null)
})

test('a 10 day old row is dropped for age, 4 years old too', async () => {
  const out = await run({ existing: [row(1, { upload_date: ymd(10) }), row(2, { upload_date: ymd(1500) })] })
  assert.equal(out.find(c => c.id === row(1).id).drop, 'age under 14 days')
  assert.equal(out.find(c => c.id === row(2).id).drop, 'age over 3 years')
})

test('at most 40 rows without a drop', async () => {
  const rows = Array.from({ length: 60 }, (_, i) => row(i))
  const out = await run({ existing: rows })
  assert.equal(out.filter(c => !c.drop).length, 40)
  assert.equal(out[0].id, row(0).id, 'highest finder score first')
})

test('the multiple is recomputed from the listing, not taken from the finder score', async () => {
  const out = await run({ existing: [row(1, { score: 9999, view_count: 250000 })] })
  assert.equal(out[0].multiple, 25)
  assert.equal(out[0].baseline.median, 10000)
  assert.equal(out[0].baseline.age_skip, 'count')
  assert.equal(out[0].lane, 'proven')
  assert.equal(out[0].drop, null)
})

test('feed date wins over upload_date; other hits on the channel are left out of the baseline', async () => {
  const a = row(1, { channel_id: 'UCsame', upload_date: ymd(200) })
  const b = row(2, { channel_id: 'UCsame' })
  const seen = []
  const feed = async () => [{ id: a.id, published_at: new Date(NOW - 5 * DAY).toISOString(), views: 1 }]
  const out = await run({ existing: [a, b], fetchFeed: feed, listingOf: args => { seen.push(args); return { entries: [{ id: b.id, view_count: 1, duration: 600 }, ...entries(40)] } } })
  const ca = out.find(c => c.id === a.id)
  assert.equal(ca.age_days, 5)
  assert.equal(ca.drop, 'age under 14 days')
  assert.equal(ca.published_at, new Date(NOW - 5 * DAY).toISOString())
  const cb = out.find(c => c.id === b.id)
  assert.equal(cb.baseline.median, 10000, 'the other hit (id b) is not in the median')
  assert.equal(cb.published_at, new Date(Date.parse('2026-12-01') - 200 * DAY).toISOString().slice(0, 10) + 'T00:00:00.000Z')
})

test('no date at all leaves age null; format drops; streams and 3 hour videos', async () => {
  const out = await run({
    existing: [
      row(1, { upload_date: undefined }),
      row(2, { duration: 30 }),
      row(3, { duration: 8000, live_status: 'was_live' }),
      row(4, { duration: 11000 }),
      row(5, { duration: 8000 }),
    ],
  })
  const by = n => out.find(c => c.id === row(n).id)
  assert.equal(by(1).age_days, null)
  assert.equal(by(1).drop, null)
  assert.equal(by(2).drop, 'wrong format')
  assert.match(by(3).drop, /^duration over 2 hours/)
  assert.match(by(4).drop, /^duration over 3 hours/)
  assert.equal(by(5).drop, null, 'a long non-stream video under 3 h stays')
})

test('shorts: a long video is the wrong format, and format goes to the listing', async () => {
  const seen = []
  const out = await run({ queriesDoc: doc(['a'], 'shorts'), existing: [row(1, { duration: 40 }), row(2, { duration: 900 })], listingOf: a => { seen.push(a.format); return { entries: entries(40) } } })
  assert.equal(out.find(c => c.id === row(2).id).drop, 'wrong format')
  assert.equal(out.find(c => c.id === row(1).id).drop, null)
  assert.ok(seen.every(f => f === 'shorts'))
})

test('rows from several sources merge by id with their queries', async () => {
  const out = await run({ existing: [row(1, { queries: ['a'] }), row(1, { queries: ['b'], score: 5 })] })
  assert.equal(out.length, 1)
  assert.deepEqual(out[0].queries.sort(), ['a', 'b'])
})

test('no listing: dropped with a baseline reason, not a crash', async () => {
  const out = await run({ existing: [row(1)], listingOf: () => null })
  assert.match(out[0].drop, /^baseline/)
})

test('existingRows reads hook and idea finder rows with their cache folders', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proven-'))
  const root = path.join(dir, 'video')
  fs.mkdirSync(path.join(root, 'hook', 'outliers'), { recursive: true })
  fs.writeFileSync(path.join(root, 'hook', 'outliers', 'outliers.json'), JSON.stringify([row(1)]))
  const idea = path.join(dir, 'idea')
  fs.mkdirSync(path.join(idea, 'finder'), { recursive: true })
  fs.writeFileSync(path.join(idea, 'report.md'), '')
  fs.writeFileSync(path.join(idea, 'finder', 'outliers.json'), JSON.stringify([row(2)]))
  fs.writeFileSync(path.join(idea, 'finder', 'config.json'), JSON.stringify({ cache: path.join(dir, 'shared-cache') }))
  const got = existingRows({ root, config: { ...config, idea: { report: path.join(idea, 'report.md') } } })
  assert.deepEqual(got.rows.map(r => r.id).sort(), [row(1).id, row(2).id])
  assert.ok(got.cacheDirs.includes(path.join(dir, 'shared-cache')))
  assert.ok(got.cacheDirs.includes(path.join(idea, 'finder', 'cache')))
  assert.ok(got.cacheDirs.includes(path.join(root, 'hook', 'outliers', 'cache')))
  assert.deepEqual(existingRows({ root: null, config }).rows, [])
})

test('runSearch writes the config and spawns the scout, through the seam', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proven-'))
  const calls = []
  const spawn = (bin, args) => {
    calls.push({ bin, args })
    const cfg = JSON.parse(fs.readFileSync(args[2], 'utf8'))
    fs.writeFileSync(path.join(cfg.out, 'outliers.json'), JSON.stringify([row(7)]))
    return { status: 0, stdout: '', stderr: '' }
  }
  const search = makeRunSearch({ config, spawn, foundationRoot: '/f' })
  const out = path.join(dir, 'search', 'h')
  const rows = await search(['x', 'y'], 'shorts', out)
  assert.equal(calls[0].bin, process.execPath)
  assert.deepEqual(calls[0].args.slice(0, 2), ['/f/tools/outliers/outliers.mjs', 'search'])
  assert.equal(calls[0].args[2], path.join(out, 'config.json'))
  const written = JSON.parse(fs.readFileSync(path.join(out, 'config.json'), 'utf8'))
  assert.deepEqual(written.queries, ['x', 'y'])
  assert.equal(written.format, 'shorts')
  assert.equal(written.out, out)
  assert.equal(written.cache, path.join(out, 'cache'))
  assert.equal(written.thumbs, true)
  assert.equal(rows[0].id, row(7).id)
  assert.throws(() => makeRunSearch({ config, spawn: () => ({ status: 1, stderr: 'boom' }), foundationRoot: '/f' })(['x'], 'long', out), /boom/)
})

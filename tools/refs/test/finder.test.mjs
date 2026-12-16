import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { checkConcept, findRun, pickControls, pickSet } from '../lib/finder.mjs'
import { refsConfig, sharedDir } from '../lib/paths.mjs'
import { readRecord } from '../lib/records.mjs'

const NOW = Date.parse('2026-12-01T00:00:00Z')
const DAY = 24 * 3600 * 1000
const DESC = 'Zebra quartz harvest secrets revealed inside this long description sentence.'
const cfg = refsConfig({})
const ymd = (ageDays) => new Date(NOW - ageDays * DAY).toISOString().slice(0, 10).replace(/-/g, '')

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-finder-'))
  t.after(() => fs.rmSync(d, { recursive: true, force: true }))
  return d
}
const id = (i, p = 'r') => `${p}${String(i).padStart(10, '0')}`.slice(0, 11)
const chan = (i) => `UC${String(i).padStart(22, '0')}`
const cand = (i, o = {}) => ({
  id: id(i), title: `t${i}`, channel: `ch${i}`, channel_id: chan(i), view_count: 500000, duration: 600, published_at: '2025-01-01T00:00:00.000Z', age_days: 200,
  lane: 'proven', queries: ['a'], multiple: 50 - i, baseline: { median: 10000, videos: 30, age_skip: 'count' }, velocity: null, drop: null, ...o,
})
const conceptOf = (rows, score = 3) => new Map(rows.map((c) => [c.id, { score, reason: 'ok' }]))

// ---- checkConcept

test('checkConcept lists an unknown id and a score of 4, keeps the rest', () => {
  const cs = [cand(1), cand(2), cand(3)]
  const { good, bad } = checkConcept([
    { id: cs[0].id, score: 3, reason: 'same game' },
    { id: 'zzzzzzzzzzz', score: 2, reason: 'x' },
    { id: cs[1].id, score: 4, reason: 'too high' },
    { id: cs[2].id, score: 1, reason: 'keywords' },
  ], cs)
  assert.deepEqual([...good.keys()], [cs[0].id, cs[2].id])
  assert.equal(bad.length, 2)
  assert.match(bad[0], /unknown id "zzzzzzzzzzz"/)
  assert.match(bad[1], /score 4/)
})

test('checkConcept: a repeated row with the same score is fine, with another score it is bad', () => {
  const cs = [cand(1), cand(2)]
  const { good, bad } = checkConcept([
    { id: cs[0].id, score: 2, reason: 'a' }, { id: cs[0].id, score: 2, reason: 'b' },
    { id: cs[1].id, score: 2, reason: 'a' }, { id: cs[1].id, score: 3, reason: 'b' },
  ], cs)
  assert.equal(good.get(cs[0].id).reason, 'a')
  assert.deepEqual(bad, [`${cs[1].id}: scored twice with different scores`])
})

test('checkConcept: empty reason and a missing candidate are bad; a dropped candidate needs no score', () => {
  const cs = [cand(1), cand(2), cand(3, { drop: 'age under 14 days' })]
  const { good, bad } = checkConcept([{ id: cs[0].id, score: 2, reason: '  ' }], cs)
  assert.equal(good.size, 0)
  assert.deepEqual(bad.map((b) => b.split(':')[0]), [cs[0].id, cs[1].id])
  assert.match(bad[0], /reason is empty/)
})

// ---- pickSet

test('pickSet keeps 2 of 3 from one channel, the best multiple first', () => {
  const cs = [cand(1, { channel_id: chan(9), multiple: 10 }), cand(2, { channel_id: chan(9), multiple: 30 }), cand(3, { channel_id: chan(9), multiple: 20 })]
  const s = pickSet(cs, conceptOf(cs), cfg, 'long', { now: NOW })
  assert.deepEqual(s.proven.map((p) => p.id), [cs[1].id, cs[2].id])
  assert.equal(s.proven[0].concept, 3)
})

test('pickSet under 20 says how many kept and the real n', () => {
  const cs = Array.from({ length: 12 }, (_, i) => cand(i + 1))
  const s = pickSet(cs, conceptOf(cs), cfg, 'long', { now: NOW })
  assert.equal(s.proven.length, 12)
  assert.equal(s.short, '12 kept of 20; every number shows its real n')
  assert.equal(pickSet(Array.from({ length: 22 }, (_, i) => cand(i + 1)), conceptOf(Array.from({ length: 22 }, (_, i) => cand(i + 1))), cfg, 'long').short, null)
})

test('pickSet needs concept 2 or 3, no drop and a multiple of at least 3', () => {
  const cs = [cand(1), cand(2), cand(3, { drop: 'baseline listing not available' }), cand(4, { multiple: 2.9 }), cand(5, { multiple: 3 }), cand(6, { drop: 'concept 1' })]
  const concept = new Map([[cs[0].id, { score: 1, reason: 'x' }], [cs[1].id, { score: 2, reason: 'x' }], [cs[2].id, { score: 3, reason: 'x' }], [cs[3].id, { score: 3, reason: 'x' }], [cs[4].id, { score: 3, reason: 'x' }], [cs[5].id, { score: 2, reason: 'x' }]])
  const ids = pickSet(cs, concept, cfg, 'long').proven.map((p) => p.id)
  assert.deepEqual(ids.sort(), [cs[1].id, cs[4].id, cs[5].id].sort())
  assert.equal(cfg.proven.minMultiple, 3)
})

test('pickSet cuts to 24 and swaps in recent videos until half are recent, or none are left', () => {
  const old = Array.from({ length: 24 }, (_, i) => cand(i + 1, { multiple: 90 - i, age_days: 500 }))
  const recent = Array.from({ length: 6 }, (_, i) => cand(i + 40, { multiple: 20 - i, age_days: 30 }))
  const cs = [...old, ...recent]
  const s = pickSet(cs, conceptOf(cs), cfg, 'long', { now: NOW })
  assert.equal(s.proven.length, 24)
  assert.equal(s.proven.filter((p) => p.age_days < 365).length, 6)
  // the lowest-ranked old ones went out
  assert.ok(!s.proven.some((p) => p.id === old[23].id))
  assert.ok(s.proven.some((p) => p.id === old[0].id))
  assert.deepEqual(s.proven.map((p) => p.multiple), [...s.proven.map((p) => p.multiple)].sort((a, b) => b - a))

  const recent14 = Array.from({ length: 14 }, (_, i) => cand(i + 60, { multiple: 20 - i * 0.5, age_days: 30 }))
  const cs2 = [...old, ...recent14]
  const s2 = pickSet(cs2, conceptOf(cs2), cfg, 'long')
  assert.equal(s2.proven.filter((p) => p.age_days < 365).length, 12)
})

test('a shorts run never keeps a row over 180 seconds; a long run drops under 61', () => {
  const cs = [cand(1, { duration: 181 }), cand(2, { duration: 180 }), cand(3, { duration: 45 })]
  assert.deepEqual(pickSet(cs, conceptOf(cs), cfg, 'shorts').proven.map((p) => p.id).sort(), [cs[1].id, cs[2].id].sort())
  assert.deepEqual(pickSet(cs, conceptOf(cs), cfg, 'long').proven.map((p) => p.id).sort(), [cs[0].id, cs[1].id].sort())
})

test('pickSet trending: concept 2 or 3, with ratio and age in hours', () => {
  const tr = (i, o = {}) => cand(i, { lane: 'trending', multiple: 12.34, velocity: 400.06, published_at: new Date(NOW - 106 * 3600 * 1000).toISOString(), age_days: 4, ...o })
  const cs = [tr(1), tr(2)]
  const concept = new Map([[cs[0].id, { score: 2, reason: 'x' }], [cs[1].id, { score: 1, reason: 'x' }]])
  const s = pickSet(cs, concept, cfg, 'long', { now: NOW })
  assert.deepEqual(s.trending, [{ id: cs[0].id, channel_id: cs[0].channel_id, velocity: 400.1, ratio: 12.3, age_hours: 106 }])
})

// ---- pickControls

test('pickControls: per proven channel the 3 videos nearest the median, not hits, same format', () => {
  const set = { format: 'long', proven: [{ id: id(1), channel_id: chan(1) }, { id: id(2), channel_id: chan(1) }, { id: id(3), channel_id: chan(3) }] }
  const e = (n, views, duration = 600) => ({ id: id(n, 'e'), view_count: views, duration })
  const listing = { entries: [e(1, 100000), e(2, 9000), e(3, 11000), e(4, 5000), e(5, 10500), e(6, 10100, 30), { id: id(1), view_count: 10000, duration: 600 }, e(7, 20000)] }
  const set2 = pickControls(set, (c) => (c === chan(1) ? listing : null), cfg, { baselines: new Map([[chan(1), 10000]]) })
  assert.deepEqual(set2.map((c) => c.id), [id(5, 'e'), id(3, 'e'), id(2, 'e')])
  assert.ok(set2.every((c) => c.of === id(1) && c.channel_id === chan(1)))
  const shorts = pickControls({ ...set, format: 'shorts' }, () => listing, cfg, { baselines: new Map([[chan(1), 10000]]) })
  assert.ok(shorts.some((c) => c.id === id(6, 'e')))
})

// ---- findRun

function world(t, { queries = ['a'], over = {} } = {}) {
  const base = tmp(t)
  const root = path.join(base, 'video')
  fs.mkdirSync(root)
  const config = { paths: { outputBase: path.join(base, 'out') }, channel: { id: 'agent-devlog' } }
  const searches = []
  let calls = 0
  const rows = (qs) => qs.flatMap((q, k) => Array.from({ length: 3 }, (_, j) => ({
    id: id(calls * 100 + k * 10 + j + 1), title: `${q} ${j}`, channel: `ch${k}${j}`, channel_id: chan(calls * 100 + k * 10 + j + 1), view_count: 500000, duration: 600, queries: [q], score: 50 - j, upload_date: ymd(200), description: DESC,
  })))
  const deps = {
    now: NOW,
    existingRows: () => ({ rows: [], cacheDirs: [] }),
    runSearch: async (qs, format, dir) => {
      searches.push(qs)
      const got = rows(qs)
      calls++
      fs.mkdirSync(path.join(dir, 'thumbs'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'outliers.json'), JSON.stringify(got))
      for (const r of got) fs.writeFileSync(path.join(dir, 'thumbs', `${r.id}.jpg`), 'x')
      return got
    },
    search: async () => [],
    fetchFeed: async () => null,
    listingOf: () => ({ entries: Array.from({ length: 40 }, (_, i) => ({ id: id(900 + i, 'e'), view_count: 10000, duration: 600 })) }),
    ...over,
  }
  const run = (args = { query: queries }) => findRun({ root, config, args, deps })
  return { root, config, run, searches, deps, refs: path.join(root, 'refs') }
}

const filesUnder = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => path.join(d.parentPath, d.name))

test('first run writes queries, candidates and the brief in the shared dir; no description lands in refs/', async (t) => {
  const w = world(t)
  const r = await w.run()
  assert.equal(r.state, 'brief')
  const brief = path.join(sharedDir(w.config), 'briefs', 'video', 'finder.md')
  assert.ok(fs.existsSync(brief))
  assert.equal(r.lines.at(-1), `start yt:refs-finder with ${brief}; then run yt refs find again`)
  assert.deepEqual(fs.readdirSync(w.refs).sort(), ['candidates.json', 'queries.json'])
  for (const f of filesUnder(w.refs)) assert.ok(!fs.readFileSync(f, 'utf8').includes('Zebra'), f)
  const text = fs.readFileSync(brief, 'utf8')
  assert.ok(text.includes(DESC.slice(0, 40)))
  assert.ok(text.includes('thumbs'))
  assert.ok(text.includes('3 same concept, 2 close (same format, different subject or the reverse), 1 keywords only, 0 unrelated'))
  assert.ok(text.includes(path.join(w.refs, 'concept.json')))
  assert.ok(text.includes('Do not message other sessions'))
  const c = readRecord(path.join(w.refs, 'candidates.json'))
  assert.equal(c.rows.length, 3)
  assert.equal(c.queries_hash, readRecord(path.join(w.refs, 'queries.json')).hash)
  assert.equal(c.rounds, 0)
})

test('a description is cut to 300 characters, a missing one says so', async (t) => {
  const long = 'q'.repeat(400)
  const w = world(t)
  const inner = w.deps.runSearch
  w.deps.runSearch = async (qs, f, dir) => {
    const got = await inner(qs, f, dir)
    fs.writeFileSync(path.join(dir, 'outliers.json'), JSON.stringify(got.map((r, i) => (i === 0 ? { ...r, description: long } : { ...r, description: undefined }))))
    return got
  }
  await w.run()
  const text = fs.readFileSync(path.join(sharedDir(w.config), 'briefs', 'video', 'finder.md'), 'utf8')
  assert.ok(text.includes('q'.repeat(300)) && !text.includes('q'.repeat(301)))
  assert.ok(text.includes('- description: no description'))
})

test('a proven row under a multiple of 3 is dropped before the brief', async (t) => {
  const w = world(t, { over: { listingOf: () => ({ entries: Array.from({ length: 40 }, (_, i) => ({ id: id(900 + i, 'e'), view_count: 400000, duration: 600 })) }) } })
  await w.run()
  const c = readRecord(path.join(w.refs, 'candidates.json'))
  assert.ok(c.rows.every((r) => r.drop === 'multiple under 3'))
  assert.ok(!fs.readFileSync(path.join(sharedDir(w.config), 'briefs', 'video', 'finder.md'), 'utf8').includes('### r'))
})

test('second run: no concept.json asks for the agent; a bad row is listed; a good one picks the set', async (t) => {
  const w = world(t)
  await w.run()
  let r = await w.run()
  assert.equal(r.state, 'brief')
  assert.equal(r.lines[0], 'no concept.json yet')
  const cs = readRecord(path.join(w.refs, 'candidates.json')).rows
  fs.writeFileSync(path.join(w.refs, 'concept.json'), JSON.stringify([{ id: cs[0].id, score: 4, reason: 'x' }, { id: cs[1].id, score: 3, reason: 'y' }, { id: cs[2].id, score: 2, reason: 'z' }]))
  r = await w.run()
  assert.equal(r.state, 'brief')
  assert.match(r.lines[0], /score 4/)
  fs.writeFileSync(path.join(w.refs, 'concept.json'), JSON.stringify(cs.map((c) => ({ id: c.id, score: 3, reason: 'same idea' }))))
  r = await w.run()
  assert.equal(r.state, 'set')
  const set = readRecord(path.join(w.refs, 'set.json'))
  assert.equal(set.proven.length, 3)
  assert.equal(set.short, '3 kept of 20; every number shows its real n')
  assert.equal(set.controls.length, 9)
  assert.ok(r.lines.some((l) => l.startsWith('3 kept of 20')))
})

test('changing the queries recollects', async (t) => {
  const w = world(t)
  await w.run({ query: ['a'] })
  const first = readRecord(path.join(w.refs, 'candidates.json')).queries_hash
  const r = await w.run({ query: ['a', 'b'] })
  assert.equal(r.state, 'brief')
  assert.notEqual(readRecord(path.join(w.refs, 'candidates.json')).queries_hash, first)
  assert.deepEqual(w.searches, [['a'], ['a', 'b']])
  const same = await w.run({ query: ['b', 'a'] })
  assert.match(same.lines[0], /no concept.json yet/)
  assert.equal(w.searches.length, 2)
})

test('--refresh collects again with the same queries', async (t) => {
  const w = world(t)
  await w.run()
  const r = await w.run({ query: ['a'], refresh: true })
  assert.match(r.lines.at(-1), /^start yt:refs-finder with /)
  assert.equal(w.searches.length, 2)
})

test('under 20 kept, new queries in more-queries.json start a round with a brief for the new rows only', async (t) => {
  const w = world(t)
  await w.run()
  const cs = readRecord(path.join(w.refs, 'candidates.json')).rows
  fs.writeFileSync(path.join(w.refs, 'concept.json'), JSON.stringify(cs.map((c) => ({ id: c.id, score: 3, reason: 'same' }))))
  fs.writeFileSync(path.join(w.refs, 'more-queries.json'), JSON.stringify(['a', 'second idea']))
  const r = await w.run()
  assert.equal(r.state, 'more')
  assert.deepEqual(w.searches.at(-1), ['second idea'])
  const c = readRecord(path.join(w.refs, 'candidates.json'))
  assert.equal(c.rounds, 1)
  assert.equal(c.rows.length, 6)
  const q = readRecord(path.join(w.refs, 'queries.json'))
  assert.deepEqual(q.queries.map((x) => [x.q, x.from]), [['a', 'owner'], ['second idea', 'finder']])
  assert.equal(c.queries_hash, q.hash)
  const brief = path.join(sharedDir(w.config), 'briefs', 'video', 'finder-1.md')
  assert.equal(r.lines.at(-1), `start yt:refs-finder with ${brief}; then run yt refs find again`)
  const text = fs.readFileSync(brief, 'utf8')
  assert.equal((text.match(/^### /gm) ?? []).length, 3)
  assert.match(text, /## The concept\n\n[^#]*- a \(owner\)/)
  assert.match(text, /new search terms[^#]*- second idea/)
  // run again: the finder has not scored the new rows yet
  const again = await w.run()
  assert.equal(again.state, 'brief')
  assert.match(again.lines[0], /no score/)
  assert.equal(w.searches.length, 2)
  // the owner queries given again keep the finder's own
  fs.writeFileSync(path.join(w.refs, 'concept.json'), JSON.stringify(c.rows.map((x) => ({ id: x.id, score: 3, reason: 'same' }))))
  const done = await w.run()
  assert.equal(done.state, 'set')
  assert.equal(readRecord(path.join(w.refs, 'set.json')).proven.length, 6)
  assert.ok(done.lines.some((l) => /more-queries\.json/.test(l)))
})

test('after the extra rounds the study goes ahead with what it has', async (t) => {
  const w = world(t)
  await w.run()
  let rows = readRecord(path.join(w.refs, 'candidates.json')).rows
  const score = (rs) => fs.writeFileSync(path.join(w.refs, 'concept.json'), JSON.stringify(rs.map((c) => ({ id: c.id, score: 3, reason: 'same' }))))
  score(rows)
  for (const q of ['b', 'c']) {
    fs.writeFileSync(path.join(w.refs, 'more-queries.json'), JSON.stringify([q]))
    assert.equal((await w.run()).state, 'more')
    rows = readRecord(path.join(w.refs, 'candidates.json')).rows
    score(rows)
  }
  fs.writeFileSync(path.join(w.refs, 'more-queries.json'), JSON.stringify(['d']))
  const r = await w.run()
  assert.equal(r.state, 'set')
  assert.equal(readRecord(path.join(w.refs, 'candidates.json')).rounds, 2)
})

test('--query with a pitch that cannot be read warns and goes on; without --query it stops', async (t) => {
  const w = world(t)
  const boom = () => { throw new Error('no pitch db') }
  w.config.pitch = { id: 'p1' }
  w.deps.readPitch = boom
  const r = await w.run({ query: ['a'] })
  assert.equal(r.state, 'brief')
  assert.match(r.lines[0], /^warning: could not read the pitch or idea \(no pitch db\)/)
  await assert.rejects(w.run({ query: [] }), /no pitch db/)
})

test('buildQueries notes are printed', async (t) => {
  const w = world(t, { over: { readLane: () => ['sweep one'] } })
  const r = await w.run({ query: ['a'], lane: true })
  assert.ok(r.lines.some((l) => l.startsWith('--lane uses the sweep queries only')))
})

// ---- the hand-run study must read

const SNAKE = '/Users/konstantintsoy/Desktop/web/youtube/snake-game/refs'
test('the hand-run Snake study reads: its concept.json checks clean and pickSet gives its set', { skip: !fs.existsSync(path.join(SNAKE, 'concept.json')) }, () => {
  const concept = readRecord(path.join(SNAKE, 'concept.json'))
  const candidates = readRecord(path.join(SNAKE, 'candidates.json'))
  const queries = readRecord(path.join(SNAKE, 'queries.json'))
  const set = readRecord(path.join(SNAKE, 'set.json'))
  assert.equal(queries.queries.length > 0, true)
  const { good, bad } = checkConcept(concept, candidates.rows)
  assert.deepEqual(bad, [])
  const picked = pickSet(candidates.rows, good, cfg, 'long')
  assert.ok(picked.proven.length > 0)
  const hand = new Set(set.proven.map((p) => p.id))
  // everything we pick is in the hand-run set (the tool adds the multiple >= 3 rule, so it may pick fewer)
  for (const p of picked.proven) assert.ok(hand.has(p.id), p.id)
  assert.ok(picked.proven.every((p) => p.multiple >= 3))
})

// ---- the command line

import { parseFind } from '../refs.mjs'

test('parseFind: --query repeats, flags and values', () => {
  assert.deepEqual(parseFind(['--query', 'a b', '--query', 'c', '--lane', '--format', 'shorts', '--out', '/x', '--refresh']), { query: ['a b', 'c'], lane: true, refresh: true, format: 'shorts', out: '/x' })
  assert.deepEqual(parseFind([]), { query: [], lane: false, refresh: false, format: 'long', out: null })
  assert.throws(() => parseFind(['--format', 'wide']), /long or shorts/)
  assert.throws(() => parseFind(['--query']), /needs a value/)
  assert.throws(() => parseFind(['--nope']), /unknown flag/)
})

test('checkConcept: a reason over 200 characters is bad', () => {
  const cs = [cand(1)]
  const { good, bad } = checkConcept([{ id: cs[0].id, score: 2, reason: 'x'.repeat(201) }], cs)
  assert.equal(good.size, 0)
  assert.match(bad[0], /reason is over 200 characters/)
  assert.equal(checkConcept([{ id: cs[0].id, score: 2, reason: 'x'.repeat(200) }], cs).bad.length, 0)
})

test('pickControls logs one line for a channel with no listing', () => {
  const set = { format: 'long', proven: [{ id: id(1), channel_id: chan(1) }, { id: id(2), channel_id: chan(2) }] }
  const seen = []
  const out = pickControls(set, (c) => (c === chan(2) ? { entries: [{ id: id(5, 'e'), view_count: 100, duration: 600 }] } : null), cfg, { log: (l) => seen.push(l) })
  assert.equal(out.length, 1)
  assert.deepEqual(seen, [`no listing for channel ${chan(1)}: no controls for ${id(1)}`])
})

test('a round with no new scorable rows says so and later runs point at a brief that exists', async (t) => {
  const w = world(t)
  await w.run()
  const rows0 = readRecord(path.join(w.refs, 'candidates.json')).rows
  fs.writeFileSync(path.join(w.refs, 'concept.json'), JSON.stringify(rows0.map((c) => ({ id: c.id, score: 3, reason: 'same' }))))
  const inner = w.deps.runSearch
  w.deps.runSearch = async (qs, f, dir) => { await inner(qs, f, dir); return [] }
  fs.writeFileSync(path.join(w.refs, 'more-queries.json'), JSON.stringify(['nothing new']))
  const r = await w.run()
  assert.equal(r.state, 'set')
  assert.ok(r.lines.some((l) => /no brief was written/.test(l)))
  fs.rmSync(path.join(w.refs, 'concept.json'))
  const again = await w.run()
  assert.equal(again.lines.at(-1), `start yt:refs-finder with ${path.join(sharedDir(w.config), 'briefs', 'video', 'finder.md')}; then run yt refs find again`)
})

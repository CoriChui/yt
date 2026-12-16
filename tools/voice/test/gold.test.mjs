// The gold set: heatmap peaks and dips, caption passages, merge, the writer text, own retention, the build with a fake yt-dlp,
// and the verdict weights (unclear/untrue never come back, flat/funny are one vote each).
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { buildGold, fetchArgs, sourcesOf, ytDlpFetch } from '../lib/gold-run.mjs'
import { entriesFor, goldCounts, goldText, mergeGold, passageAt, peaksOf, readGold, retentionEntries, tagsOf, writeGold } from '../lib/gold.mjs'
import { entryOf, hardHits, votesFor, weightOf } from '../lib/verdicts.mjs'
import { runGold } from '../gold.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'yt-gold-'))
// 20 segments of 30 s over a 600 s video: peaks at segments 8 and 15, a dip at 5
const heat = Array.from({ length: 20 }, (_, i) => ({ start_time: i * 30, end_time: (i + 1) * 30, value: i === 8 ? 1 : i === 15 ? 0.8 : i === 5 ? 0.05 : 0.3 }))
const talk = (n, w) => Array.from({ length: n }, () => w).join(' ')
const cue = (start, end, text) => ({ start, end, text })
const cues = [cue(232, 245, `oh no it broke ${talk(12, 'again')}`), cue(150, 165, talk(20, 'slow')), cue(470, 480, `finally it works ${talk(12, 'yes')}`)]

test('peaksOf: head and tail are left out, peaks need minPeak, dips are under the mean', () => {
  const { peaks, dips } = peaksOf(heat, 600)
  assert.deepEqual(peaks.map((p) => p.start), [240, 450])
  assert.ok(dips.some((d) => d.start === 150))
  assert.equal(peaksOf([], 600).peaks.length, 0)
  assert.equal(peaksOf(null, 600).dips.length, 0)
})

test('passageAt: the talk around a segment, null when there is too little', () => {
  assert.match(passageAt(cues, { start: 240, end: 270 }), /^oh no it broke/)
  assert.equal(passageAt(cues, { start: 60, end: 90 }), null)
})

test('tagsOf: kinds of moments from the words', () => {
  assert.deepEqual(tagsOf('oh no it broke'), ['reaction', 'failure'])
})

test('entriesFor: gold and reject entries with a link to the moment', () => {
  const { entries } = entriesFor({ id: 'vid1', channel: 'C', title: 'T', view_count: 5, duration: 600, heatmap: heat }, cues)
  assert.deepEqual(entries.map((e) => e.kind), ['gold', 'gold', 'reject'])
  assert.equal(entries[0].url, 'https://www.youtube.com/watch?v=vid1&t=240s')
})

test('mergeGold: same id replaced, other videos kept, retention rows survive a rebuild', () => {
  const a = entriesFor({ id: 'vid1', duration: 600, heatmap: heat }, cues).entries
  const cur = mergeGold(null, a)
  const next = mergeGold(cur, [{ ...a[0], text: 'new' }], { replaceVideos: ['vid1'] })
  assert.equal(next.entries.length, 1)
  assert.equal(next.entries[0].text, 'new')
  const own = { ...a[0], id: 'own-1', source: 'retention' }
  assert.equal(mergeGold(mergeGold(cur, [own]), [], { replaceVideos: ['vid1'] }).entries.length, 1)
})

test('goldText: bounded, empty when there is no set', () => {
  assert.equal(goldText({ entries: [] }), '')
  const es = entriesFor({ id: 'vid1', duration: 600, heatmap: heat }, cues).entries
  const t = goldText({ entries: es }, { max: 1, clipWords: 5 })
  assert.match(t, /Gold:/)
  assert.match(t, /Reject:/)
  assert.ok(t.length < 1200)
  assert.equal((t.match(/^- /gm) ?? []).length, 2)
})

test('retentionEntries: replays are likes, dips are flat rejects, a beat with no line is skipped', () => {
  const r = retentionEntries({ label: '48h', replays: [{ label: 'a', at: '1:00' }, { label: 'z', at: '2:00' }], dips: [{ label: 'b', sec: 90 }] }, { beats: [{ label: 'a', voice: 'It broke.' }, { label: 'b', voice: 'Then more.' }] }, { video: 'v' })
  assert.deepEqual(r.entries.map((e) => [e.kind, e.type, e.source]), [['like', 'funny', 'retention'], ['reject', 'flat', 'retention']])
  assert.equal(r.skipped.length, 1)
})

test('verdict weights: unclear and untrue are hard, flat and funny are one vote, other is none', () => {
  const hard = entryOf({ text: 'What kind of line is this.', kind: 'reject', words: "i don't get it" })
  const flat = entryOf({ text: 'Another long dull line about tanks here.', kind: 'reject', type: 'flat', words: 'meh' })
  const funny = entryOf({ text: 'The tank just gave up and sat down.', kind: 'like', words: 'funny' })
  const other = entryOf({ text: 'Some other rejected line right here.', kind: 'reject', words: 'no' })
  assert.equal(hard.hard, true)
  assert.equal(weightOf(hard), 0)
  assert.equal(weightOf(flat), 1)
  assert.equal(weightOf(funny), 1)
  assert.equal(weightOf(other), 0)
  assert.equal(hardHits('What kind of line is this.', [hard]).length, 1)
  assert.equal(votesFor('The tank just gave up and sat down.', [funny, hard, flat]), 1)
  assert.equal(votesFor('Another long dull line about tanks here.', [flat]), -1)
  assert.equal(votesFor('Some other rejected line right here.', [other]), 0)
})

const vtt = () => `WEBVTT\n\n00:00:00.000 --> 00:00:09.000\nhello\n\n00:03:52.000 --> 00:04:10.000\noh no it broke ${talk(14, 'again')}\n\n00:07:30.000 --> 00:07:40.000\nfinally it works ${talk(14, 'yes')}\n`

// a fake fetch that writes what yt-dlp would: info json with the heatmap and an en-orig caption file
const fakeFetch = (log, { noHeat = [], fail = [] } = {}) => async (id, dir) => {
  log.push(id)
  if (fail.includes(id)) return { code: 1 }
  writeFileSync(join(dir, `${id}.info.json`), JSON.stringify({ id, title: `T ${id}`, channel: 'C', view_count: 9, duration: 600, heatmap: noHeat.includes(id) ? null : heat }))
  writeFileSync(join(dir, `${id}.en-orig.vtt`), vtt())
  return { code: 0 }
}

test('sourcesOf: one row per id with where it came from', () => {
  const s = sourcesOf({ outliers: [{ id: 'a', title: 'A', view_count: 5, duration: 100 }], research: [{ id: 'a' }, { id: 'b', views: 7, length_s: 50 }], style: 'ai-battles' })
  assert.deepEqual(s.map((x) => [x.id, x.from]), [['a', ['outliers', 'style:ai-battles']], ['b', ['style:ai-battles']]])
})

test('buildGold: caches, reports no heatmap and failures, never refetches', async () => {
  const dir = join(tmp(), 'cache')
  const log = []
  const sources = ['a', 'b', 'c', 'd'].map((id) => ({ id, from: ['outliers'] }))
  const r = await buildGold({ sources, cacheDir: dir, fetch: fakeFetch(log, { noHeat: ['b'], fail: ['c'] }) })
  assert.equal(r.fetched, 4)
  assert.deepEqual(r.videos.map((v) => [v.id, v.status]).sort(), [['a', 'ok'], ['b', 'no heatmap'], ['c', 'yt-dlp failed (1)'], ['d', 'ok']])
  assert.ok(r.entries.length >= 4)
  assert.ok(existsSync(join(dir, 'b.nodata')))
  const again = await buildGold({ sources: sources.filter((s) => s.id !== 'c'), cacheDir: dir, fetch: fakeFetch(log) })
  assert.equal(again.fetched, 0)
  assert.equal(log.length, 4)
})

test('buildGold: a rate-limited caption fetch is retried next run, a video with no captions is not', async () => {
  const dir = join(tmp(), 'cache')
  const src = [{ id: 'r', from: [] }, { id: 'n', from: [] }]
  const info = (id, d) => writeFileSync(join(d, `${id}.info.json`), JSON.stringify({ id, duration: 600, heatmap: heat }))
  const first = await buildGold({ sources: src, cacheDir: dir, fetch: async (id, d) => { info(id, d); return { code: id === 'r' ? 1 : 0 } } })
  assert.deepEqual(first.videos.map((v) => v.status), ['no captions (yt-dlp 1, retry later)', 'no captions'])
  const log = []
  const second = await buildGold({ sources: src, cacheDir: dir, fetch: async (id, d) => { log.push(id); writeFileSync(join(d, `${id}.en.vtt`), vtt()); return { code: 0 } } })
  assert.deepEqual(log, ['r'])
  assert.equal(second.videos.find((v) => v.id === 'r').status, 'ok')
})

test('ytDlpFetch: runs the binary with the info json and auto caption flags and no video', async () => {
  const d = tmp()
  const bin = join(d, 'fake.sh')
  writeFileSync(bin, `#!/bin/sh\necho "$@" > "${d}/args.txt"\nexit 0\n`)
  chmodSync(bin, 0o755)
  const r = await ytDlpFetch('abc', d, { bin })
  assert.equal(r.code, 0)
  const a = readFileSync(join(d, 'args.txt'), 'utf8')
  for (const f of ['--skip-download', '--write-info-json', '--write-auto-subs', 'en-orig,en', 'watch?v=abc']) assert.ok(a.includes(f), f)
  assert.deepEqual(fetchArgs('abc', '/x').slice(0, 2), ['--skip-download', '--write-info-json'])
  assert.equal((await ytDlpFetch('abc', d, { bin: join(d, 'missing') })).code, 127)
})

test('runGold build/list/show: reads outliers and style videos, writes gold.json outside the video folder', async () => {
  const base = tmp()
  const root = tmp()
  mkdirSync(join(root, 'hook', 'outliers'), { recursive: true })
  writeFileSync(join(root, 'hook', 'outliers', 'outliers.json'), JSON.stringify([{ id: 'o1', title: 'O', channel: 'C' }]))
  mkdirSync(join(base, 'voice-styles', 'st', 'research'), { recursive: true })
  writeFileSync(join(base, 'voice-styles', 'st', 'research', 'videos.json'), JSON.stringify([{ id: 's1', title: 'S', channel: 'D' }]))
  const out = []
  const log = (m) => out.push(m)
  const fail = (m) => { throw new Error(m) }
  const project = () => ({ root, config: { paths: { outputBase: base } } })
  const fetchLog = []
  await runGold(['build', '--style', 'st'], { fail, project, fetch: fakeFetch(fetchLog), log })
  assert.deepEqual(fetchLog.sort(), ['o1', 's1'])
  const g = readGold(join(base, 'voice-gold', 'gold.json'))
  assert.equal(goldCounts(g).videos, 2)
  assert.match(out.at(-1), /gold and \d+ reject passages from 2 videos/)
  out.length = 0
  await runGold(['list', '--kind', 'gold'], { fail, project, log })
  assert.match(out.at(-1), /from 2 videos/)
  out.length = 0
  await runGold(['show'], { fail, project, log })
  assert.match(out[0], /Gold:/)
  await assert.rejects(runGold(['nope'], { fail, project, log }), /usage/)
  writeGold(join(base, 'voice-gold', 'gold.json'), { version: 1, entries: [] })
  out.length = 0
  await runGold(['list'], { fail, project, log })
  assert.match(out[0], /empty/)
})

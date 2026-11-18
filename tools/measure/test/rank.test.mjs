// The rank lib: each reading against the channel's own earlier long videos at the same age. Pure.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { rowChannel } from '../../core/lib/channel.mjs'
import { ledgerRow, mergeRow, rankLines, rankOf, rankTable, readRows, yearCheck } from '../lib/rank.mjs'

const rank = loadConfig(null).config.measure.rank
let n = 0
const row = (over = {}) => ({
  videoId: `v${String(++n).padStart(10, '0')}`, folder: `f${n}`, format: null, label: '7d', views: 100, viewsSource: 'live',
  takenAt: '2026-11-20T10:00:00Z', publishedAt: `2026-0${(n % 9) + 1}-01T10:00:00Z`, durationSec: 600, ...over,
})
const early = (views, over = {}) => row({ views, publishedAt: '2026-01-01T10:00:00Z', ...over })
const mine = (over = {}) => row({ publishedAt: '2026-06-01T10:00:00Z', ...over })

test('ledgerRow keeps the fields of a reading and the folder and format', () => {
  const r = ledgerRow({ videoId: 'abcdefghijk', label: '48h', views: 41, live: { views: 420 }, takenAt: 't', publishedAt: 'p', ageHours: 48, timing: 'on-time', durationSec: 300, extra: 1 }, { folder: 'video', format: 'ai-builds-breaks' })
  assert.deepEqual(r, { videoId: 'abcdefghijk', folder: 'video', format: 'ai-builds-breaks', channel: 'agent-devlog', label: '48h', views: 420, viewsSource: 'live', takenAt: 't', publishedAt: 'p', ageHours: 48, timing: 'on-time', durationSec: 300 })
  const bare = ledgerRow({ videoId: 'abcdefghijk', label: '48h' }, { folder: 'v' })
  assert.deepEqual([bare.format, bare.views, bare.publishedAt, bare.durationSec], [null, null, null, null])
})

test('readRows skips blank lines and names the line of a bad one', () => {
  assert.deepEqual(readRows('\n{"videoId":"a","label":"7d"}\n\n').length, 1)
  assert.throws(() => readRows('{"videoId":"a","label":"7d"}\n{nope\n'), /line 2/)
  assert.deepEqual(readRows(''), [])
})

test('a rerun of the same label replaces the row; another label adds one', () => {
  const a = row({ videoId: 'aaaaaaaaaaa', label: '48h', views: 10 })
  let text = mergeRow('', a)
  assert.ok(text.endsWith('\n'))
  text = mergeRow(text, { ...a, views: 99 })
  let rows = readRows(text)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].views, 99)
  text = mergeRow(text, { ...a, label: '7d' })
  rows = readRows(text)
  assert.deepEqual(rows.map(r => r.label), ['48h', '7d'])
  text = mergeRow(text, row({ videoId: 'bbbbbbbbbbb', label: '48h' }))
  assert.equal(readRows(text).length, 3)
})

test('a Short, an unknown duration, no views or no publish time is not ranked, saying why', () => {
  const peers = [early(10), early(20), early(30)]
  const why = r => { const x = rankOf(r, [...peers, r], rank); return [x.status, rankLines(r, x, rank)[0]] }
  assert.deepEqual(why(mine({ durationSec: 120 })), ['not-ranked', 'not ranked: 2:00 is a Short (3 min or less)'])
  assert.deepEqual(why(mine({ durationSec: 180 })), ['not-ranked', 'not ranked: 3:00 is a Short (3 min or less)'])
  assert.deepEqual(why(mine({ durationSec: null })), ['not-ranked', "not ranked: the upload's duration is not known"])
  assert.deepEqual(why(mine({ views: null })), ['not-ranked', 'not ranked: no views in this reading'])
  assert.deepEqual(why(mine({ publishedAt: null })), ['not-ranked', 'not ranked: the publish time is not known'])
  assert.deepEqual(why(mine({ publishedAt: 'garbage' })), ['not-ranked', 'not ranked: the publish time is not known'])
})

test('fewer than 3 earlier long videos at the label: no rank and no breakout', () => {
  const me = mine({ views: 100000 })
  const rows = [early(10), early(20), early(5000, { label: '48h' }), early(30, { durationSec: 90 }), me]
  const r = rankOf(me, rows, rank)
  assert.equal(r.status, 'too-few')
  assert.equal(r.have, 2)
  assert.equal(r.breakout, undefined)
  assert.deepEqual(rankLines(me, r, rank), ['no rank yet: 2 of 3 own long videos at 7d'])
})

test('rank, median and ratio use only the same label and earlier long videos', () => {
  const me = mine({ views: 250 })
  const rows = [early(100), early(200), early(300), early(9000, { label: '48h' }), early(50, { durationSec: 100 }), early(8000, { publishedAt: '2026-09-01T10:00:00Z' }), me]
  const r = rankOf(me, rows, rank)
  assert.deepEqual([r.status, r.rank, r.of, r.median, r.ratio, r.breakout], ['ranked', 2, 4, 200, 1.25, false])
  const lines = rankLines(me, r, rank)
  assert.deepEqual(lines, ['rank: 2nd of 4 own long videos at 7 d', 'views 250 against a median of 200: 1.25x'])
})

test('a tie takes the better place; the label prints as 48 h', () => {
  const me = mine({ label: '48h', views: 200 })
  const rows = [early(100, { label: '48h' }), early(200, { label: '48h' }), early(300, { label: '48h' }), me]
  const r = rankOf(me, rows, rank)
  assert.equal(r.rank, 2)
  assert.match(rankLines(me, r, rank)[0], /^rank: 2nd of 4 own long videos at 48 h$/)
})

test('5x the median is a breakout naming the format; just under is not', () => {
  const peers = [early(100), early(200), early(300)]
  const hit = mine({ views: 1000, format: 'ai-builds-breaks' })
  const r = rankOf(hit, [...peers, hit], rank)
  assert.equal(r.breakout, true)
  assert.ok(rankLines(hit, r, rank).includes('breakout: make the next video in the same shape (format ai-builds-breaks)'))
  const miss = mine({ views: 999 })
  assert.equal(rankOf(miss, [...peers, miss], rank).breakout, false)
  const noFormat = mine({ views: 1000 })
  assert.ok(rankLines(noFormat, rankOf(noFormat, [...peers, noFormat], rank), rank).includes('breakout: make the next video in the same shape; no format in video.json yet, ask the owner for one'))
})

test('a median of 0 gives no ratio and no breakout, never NaN or Infinity', () => {
  const me = mine({ views: 5000 })
  const r = rankOf(me, [early(0), early(0), early(0), me], rank)
  assert.equal(r.status, 'ranked')
  assert.equal(r.median, 0)
  assert.equal(r.ratio, null)
  assert.equal(r.breakout, false)
  const text = rankLines(me, r, rank).join('\n')
  assert.match(text, /views 5000 against a median of 0: no ratio/)
  assert.doesNotMatch(text, /NaN|Infinity/)
  assert.ok(rankTable([early(0), early(0), early(0), me], rank).join('\n').match(/^(?!.*(NaN|Infinity))/s))
})

test('the median of an even number of peers is the mean of the middle two', () => {
  const me = mine({ views: 150 })
  const r = rankOf(me, [early(100), early(100), early(200), early(300), me], rank)
  assert.equal(r.median, 150)
  assert.equal(r.ratio, 1)
})

test('a later video never changes an earlier one\'s mark', () => {
  const a = early(100), b = early(100), c = early(100)
  const first = mine({ views: 1000, publishedAt: '2026-05-01T10:00:00Z' })
  const later = mine({ views: 1, publishedAt: '2026-08-01T10:00:00Z' })
  assert.equal(rankOf(first, [a, b, c, first, later], rank).breakout, true)
})

test('rankTable lists every ranked row and a median ratio per format', () => {
  const a = early(100, { format: 'x-format' }), b = early(100, { format: 'x-format' }), c = early(100, { format: 'y-format' })
  const m1 = mine({ views: 400, format: 'x-format', publishedAt: '2026-06-01T10:00:00Z' })
  const m2 = mine({ views: 200, format: 'y-format', publishedAt: '2026-07-01T10:00:00Z' })
  const lines = rankTable([a, b, c, m1, m2], rank)
  const text = lines.join('\n')
  assert.ok(text.includes(m1.folder) && text.includes(m2.folder), text)
  assert.ok(!text.includes(a.folder), 'a video with too few peers is not in the ranked list')
  assert.match(text, /breakout/)
  assert.match(text, /x-format: 1 ranked, median ratio 4x/)
  assert.match(text, /y-format: 1 ranked, median ratio 2x/)
  assert.deepEqual(rankTable([a], rank).length > 0, true)
})

test('yearCheck: a first long video 12 months old and no breakout gives the line once; a breakout or a younger channel gives null', () => {
  const old = '2020-01-01T10:00:00Z'
  const rows = [early(100, { publishedAt: old }), early(110, { publishedAt: '2020-02-01T10:00:00Z' }), early(120, { publishedAt: '2020-03-01T10:00:00Z' }), early(130, { publishedAt: '2020-04-01T10:00:00Z' })]
  const now = new Date('2021-02-01T00:00:00Z')
  assert.equal(yearCheck(rows, rank, now), '12 months, no breakout: change the format, not the posting rate.')
  assert.equal(yearCheck(rows, rank, new Date('2020-12-01T00:00:00Z')), null)
  const breakout = [...rows, early(5000, { publishedAt: '2020-05-01T10:00:00Z' })]
  assert.equal(yearCheck(breakout, rank, now), null)
  assert.equal(yearCheck([], rank, now), null)
  assert.equal(yearCheck([early(50, { publishedAt: old, durationSec: 60 })], rank, now), null)
})

test('3x our own median is an outlier, 5x is still the breakout', () => {
  const rows = [early(100), early(100), early(100)]
  const at3 = mine({ views: 300 }); const at29 = mine({ views: 290 })
  assert.deepEqual([rankOf(at3, [...rows, at3], rank).outlier, rankOf(at3, [...rows, at3], rank).breakout], [true, false])
  assert.equal(rankOf(at29, [...rows, at29], rank).outlier, false)
  assert.ok(rankLines(at3, rankOf(at3, [...rows, at3], rank), rank).some(l => /^outlier: 3x our own median at 7d \(R100\)/.test(l)))
  assert.match(rankTable([...rows, at3], rank).join('\n'), /outlier/)
  const at5 = mine({ views: 500 })
  assert.ok(!rankLines(at5, rankOf(at5, [...rows, at5], rank), rank).some(l => /^outlier:/.test(l)))
})

test('ledgerRow tags the channel, agent-devlog when none is given', () => {
  assert.equal(ledgerRow({ videoId: 'abcdefghijk', label: '48h' }, { folder: 'v', channel: 'story' }).channel, 'story')
  assert.equal(ledgerRow({ videoId: 'abcdefghijk', label: '48h' }, { folder: 'v' }).channel, 'agent-devlog')
})

test('rank is per channel: untagged rows count as agent-devlog, a story row starts from zero', () => {
  const a1 = early(10), a2 = early(20)
  const a3 = early(30, { channel: 'agent-devlog' })
  const s1 = early(5000, { channel: 'story' })
  const dev = mine({ views: 25, channel: 'agent-devlog' })
  const story = mine({ views: 100, channel: 'story' })
  const rows = [a1, a2, a3, s1, dev, story]
  const d = rankOf(dev, rows, rank)
  assert.deepEqual([d.status, d.of], ['ranked', 4])
  const s = rankOf(story, rows, rank)
  assert.deepEqual([s.status, s.have], ['too-few', 1])
  const first = rankOf(story, [a1, a2, a3, story], rank)
  assert.deepEqual([first.status, first.have], ['too-few', 0])
  assert.deepEqual(rankLines(story, first, rank), ['no rank yet: first video of this channel'])
  assert.deepEqual(rankLines(story, s, rank), ['no rank yet: 1 of 3 own long videos at 7d'])
})

test('rowChannel defaults an untagged row to agent-devlog', () => {
  assert.equal(rowChannel({}), 'agent-devlog')
  assert.equal(rowChannel({ channel: 'story' }), 'story')
})

test('rankTable and yearCheck take one channel and ignore the others', () => {
  const peers = [early(100), early(200), early(300)]
  const me = mine({ views: 250 })
  const other = mine({ views: 99999, channel: 'story' })
  const rows = [...peers, me, other]
  const lines = rankTable(rows, rank, 'agent-devlog')
  assert.ok(lines.some(l => l.includes(me.folder)))
  assert.ok(!lines.some(l => l.includes(other.folder)))
  assert.match(rankTable(rows, rank, 'story')[0], /no video is ranked yet/)
  const big = mine({ views: 5000 })
  const now = new Date('2027-08-01')
  assert.equal(yearCheck([...peers, big, other], rank, now, 'agent-devlog'), null)
  assert.match(yearCheck([...peers, big, other], rank, now, 'story'), /^12 months, no breakout/)
})

test('earlier videos with no usable data are not "first video of this channel"', () => {
  const noViews = early(0, { views: null })
  const short = early(10, { durationSec: 120 })
  const me = mine({ views: 50 })
  const r = rankOf(me, [noViews, short, me], rank)
  assert.deepEqual([r.status, r.have], ['too-few', 0])
  assert.deepEqual(rankLines(me, r, rank), ['no rank yet: no earlier video with enough data'])
  const alone = rankOf(me, [me], rank)
  assert.deepEqual(rankLines(me, alone, rank), ['no rank yet: first video of this channel'])
})

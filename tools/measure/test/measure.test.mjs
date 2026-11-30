// yt shipped and yt measure, on a fake scout: the retention curve goes from ratio to seconds to beats, a fall
// of more than measure.dipPoints names the beat at its timeline time, a rise is a replay, a reading before
// 3 days marks impressions partial, and yt shipped prints when the readings are due and its undo.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { findDips, findReplays } from '../lib/dips.mjs'
import { buildReading, mapCurve, videoIdOf } from '../lib/retention.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const { config: defaults } = loadConfig(null)
const M = defaults.measure

// a 300 s cut: beats at 0:00, 0:30, 1:12 and 2:00
const CUT = {
  name: 'M', fps: 30, media: {},
  beats: [
    { label: 'Open', placeholder: 30, shows: 'artifact' },
    { label: 'Spec', placeholder: 42, shows: 'explain' },
    { label: 'Long log', placeholder: 48, shows: 'process' },
    { label: 'Rings', placeholder: 180, shows: 'artifact', peak: 'reveal' },
  ],
}
const read = readCut(CUT)

/** The curve every 1% of a 300 s video (3 s apart): a slow decline, a 6-point fall at 1:12, a 4-point bump at 2:30. */
function curve() {
  return Array.from({ length: 100 }, (_, k) => {
    const ratio = (k + 1) / 100
    const sec = ratio * 300
    let w = 0.8 - ratio * 0.1
    if (sec > 72) w -= 0.06
    if (sec >= 150 && sec <= 153) w += 0.06
    return { ratio, watchRatio: +w.toFixed(4), relative: 0.5 }
  })
}
const DETAIL = {
  videoId: 'abcdefghijk', title: 'Timer', publishedAt: '2026-11-08T10:00:00Z', durationSec: 300, fetchedAt: '2026-11-10T10:00:00Z',
  views: 41, averageViewDuration: 135, averageViewPercentage: 45, retention: curve(),
  traffic: [{ source: 'YT_SEARCH', views: 300, minutes: 9 }], reach: { impressions: 4000, ctr: 0.035, days: 1, lastDay: '20261108' },
}

test('the curve maps ratio to seconds, timeline time and the beat there', () => {
  const pts = mapCurve(DETAIL.retention, DETAIL.durationSec, read)
  assert.equal(pts.length, 100)
  assert.deepEqual(pts[9], { ratio: 0.1, sec: 30, at: '0:30.0', watch: 79, relative: 0.5, beat: 2 })
  assert.equal(pts[23].beat, 3) // 72 s is where beat 3 starts
})

test('a 6-point fall at 1:12 names the beat at 1:12, with what it shows', () => {
  const pts = mapCurve(DETAIL.retention, DETAIL.durationSec, read)
  const dips = findDips(pts, { ...M, durationSec: 300 })
  assert.equal(dips.length, 1)
  assert.equal(dips[0].at, '1:12.0')
  assert.equal(dips[0].beat, 3)
  assert.ok(dips[0].points > 5 && dips[0].points < 7, String(dips[0].points))
})

test('a fall inside the first 3% is not a dip, and a fall under dipPoints is not one either', () => {
  const pts = mapCurve(DETAIL.retention.map((p) => (p.ratio <= 0.02 ? { ...p, watchRatio: 1 } : p)), 300, read)
  assert.equal(findDips(pts, { ...M, durationSec: 300 }).length, 1)
  assert.equal(findDips(pts, { ...M, dipPoints: 7, durationSec: 300 }).length, 0)
})

test('a rise is a replay, at its top', () => {
  const pts = mapCurve(DETAIL.retention, DETAIL.durationSec, read)
  const r = findReplays(pts, { ...M, durationSec: 300 })
  assert.equal(r.length, 1)
  assert.equal(r[0].beat, 4)
  assert.match(r[0].at, /^2:3[0-3]\.0$/)
})

test('a reading at 48 h marks impressions and click rate partial; at 7 d they are not', () => {
  const r48 = buildReading(DETAIL, { label: '48h', shippedAt: '2026-11-08T10:00:00Z', raw: CUT, config: defaults })
  assert.equal(r48.ageHours, 48)
  assert.equal(r48.impressions.partial, true)
  assert.match(r48.impressions.note, /about 2 days late/)
  assert.equal(r48.dips[0].beat, 3)
  assert.equal(r48.dips[0].label, 'Long log')
  assert.equal(r48.dips[0].shows, 'process')
  const r7 = buildReading({ ...DETAIL, fetchedAt: '2026-11-15T10:00:00Z' }, { label: '7d', shippedAt: '2026-11-08T10:00:00Z', raw: CUT, config: defaults })
  assert.equal(r7.impressions.partial, false)
})

test('a cut that is not as long as the upload is named', () => {
  const r = buildReading({ ...DETAIL, durationSec: 320 }, { label: '48h', shippedAt: '2026-11-08T10:00:00Z', raw: CUT, config: defaults })
  assert.match(r.warnings.join('\n'), /the upload is 5:20\.0, the cut is 5:00\.0/)
})

test('video ids from an id or a link', () => {
  assert.equal(videoIdOf('abcdefghijk'), 'abcdefghijk')
  assert.equal(videoIdOf('https://www.youtube.com/watch?v=abcdefghijk&t=3'), 'abcdefghijk')
  assert.equal(videoIdOf('https://youtu.be/abcdefghijk'), 'abcdefghijk')
  assert.equal(videoIdOf('nope'), null)
})

/** A video folder and a fake scout that records its calls and prints DETAIL for video-detail. */
function folder(channel) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-measure-'))
  const scout = join(dir, 'scout')
  mkdirSync(join(scout, 'bin'), { recursive: true })
  writeFileSync(join(scout, 'detail.json'), JSON.stringify(DETAIL))
  const bin = join(scout, 'bin', 'scout')
  writeFileSync(bin, '#!/bin/sh\nhere=$(dirname "$0")/..\necho "$@" >> "$here/calls.txt"\n[ "$1" = "--channel" ] && shift 2\ncase "$1" in\n  video-detail) cat "$here/detail.json" ;;\n  shipped) echo "shipped: Timer -> $3" ;;\n  *) echo "no such recipe" >&2; exit 2 ;;\nesac\n')
  chmodSync(bin, 0o755)
  const root = join(dir, 'video')
  mkdirSync(join(root, 'measure'), { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: '5a3c9e21' }, ...(channel ? { channel } : {}), paths: { outputBase: join(dir, 'Movies', 'yt') }, scout: { root: scout } }))
  writeFileSync(join(root, 'cut.json'), JSON.stringify(CUT))
  // the live public count is faked through the env (no network in tests); f.live = null means the Data API could not be read
  const self = { live: { views: 420, likes: 12, comments: 3, analyticsThrough: '2026-11-07' } }
  const run = (...a) => spawnSync(process.execPath, [yt, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', HOME: dir, YT_PUBLISH_TIME_NO_API: '1', YT_LIVE_COUNTS_FAKE: self.live ? JSON.stringify(self.live) : '' } })
  return Object.assign(self, { dir, root, scout, run, calls: () => (existsSync(join(scout, 'calls.txt')) ? readFileSync(join(scout, 'calls.txt'), 'utf8') : '') })
}

const setDetail = (f, over) => writeFileSync(join(f.scout, 'detail.json'), JSON.stringify({ ...DETAIL, ...over }))
const shippedJson = (f) => JSON.parse(readFileSync(join(f.root, 'measure', 'shipped.json'), 'utf8'))
const recent = () => new Date(Date.now() - 36e5).toISOString()

test('a story folder asks the story scout, not the default one', () => {
  const f = folder('story')
  const r = f.run('shipped', 'https://youtu.be/abcdefghijk')
  assert.equal(r.status, 0, r.stderr)
  assert.match(f.calls(), /^--channel story shipped 5a3c9e21 abcdefghijk$/m)
})

test('yt shipped links the pitch through the scout, writes measure/shipped.json, prints the due readings and its undo', () => {
  const f = folder()
  setDetail(f, { publishedAt: recent() })
  const r = f.run('shipped', 'https://youtu.be/abcdefghijk')
  assert.equal(r.status, 0, r.stderr)
  assert.match(f.calls(), /^--channel agent-devlog shipped 5a3c9e21 abcdefghijk$/m)
  const s = JSON.parse(readFileSync(join(f.root, 'measure', 'shipped.json'), 'utf8'))
  assert.equal(s.videoId, 'abcdefghijk')
  assert.ok(!Number.isNaN(Date.parse(s.at)))
  assert.match(r.stdout, /48 h reading due .*: yt measure --label 48h/)
  assert.match(r.stdout, /7 d reading due .*: yt measure --label 7d/)
  assert.match(r.stdout, /undo: yt shipped --clear/)
  const c = f.run('shipped', '--clear')
  assert.equal(c.status, 0, c.stderr)
  assert.ok(!existsSync(join(f.root, 'measure', 'shipped.json')))
  assert.match(f.run('shipped', 'nope').stderr, /not a video id or link/)
})

test('yt shipped --no-pitch skips the scout, records the pitch as absent with the reason, and yt measure runs on it', () => {
  const f = folder()
  setDetail(f, { publishedAt: recent() })
  const r = f.run('shipped', 'abcdefghijk', '--no-pitch', 'made before the scout existed')
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(f.calls(), /shipped/, 'the scout is not asked to link anything')
  const s = JSON.parse(readFileSync(join(f.root, 'measure', 'shipped.json'), 'utf8'))
  assert.equal(s.videoId, 'abcdefghijk')
  assert.equal(s.pitch, null)
  assert.equal(s.noPitchReason, 'made before the scout existed')
  assert.match(r.stdout, /48 h reading due/)
  const m = f.run('measure', '--label', '48h')
  assert.equal(m.status, 0, m.stderr)
  assert.match(m.stdout, /no scout pitch for this video: made before the scout existed/)
  assert.ok(existsSync(join(f.root, 'measure', '48h.json')))
  assert.doesNotMatch(f.calls(), /shipped/)
})

test('yt shipped --no-pitch needs a reason', () => {
  const f = folder()
  for (const a of [['abcdefghijk', '--no-pitch'], ['--no-pitch', 'abcdefghijk']]) {
    const r = f.run('shipped', ...a)
    assert.equal(r.status, 1)
    assert.ok(!existsSync(join(f.root, 'measure', 'shipped.json')))
  }
  assert.match(f.run('shipped', 'abcdefghijk', '--no-pitch').stderr, /needs the reason/)
})

test('a failed scout link names --no-pitch', () => {
  const f = folder()
  writeFileSync(join(f.scout, 'bin', 'scout'), `#!/bin/sh\n[ "$1" = "--channel" ] && shift 2\n[ "$1" = "video-detail" ] && { cat "$(dirname "$0")/../detail.json"; exit 0; }\necho "no pitch with id 5a3c9e21 in db" >&2\nexit 1\n`, { mode: 0o755 })
  const r = f.run('shipped', 'abcdefghijk')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no pitch with id/)
  assert.match(r.stderr, /--no-pitch/)
  assert.ok(!existsSync(join(f.root, 'measure', 'shipped.json')))
})

test('yt measure writes the dated reading with dips mapped to beats', () => {
  const f = folder()
  assert.equal(f.run('measure').status, 1, 'no reading before yt shipped')
  writeFileSync(join(f.root, 'measure', 'shipped.json'), JSON.stringify({ videoId: 'abcdefghijk', at: '2026-11-08T10:00:00Z' }))
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(f.calls(), /^--channel agent-devlog video-detail abcdefghijk$/m)
  const reading = JSON.parse(readFileSync(join(f.root, 'measure', '48h.json'), 'utf8'))
  assert.equal(reading.label, '48h')
  assert.equal(reading.takenAt, DETAIL.fetchedAt)
  assert.equal(reading.retention.length, 100)
  assert.equal(reading.impressions.partial, true)
  assert.match(r.stdout, /dip at 1:12\.0, beat 3 "Long log"/)
  assert.match(r.stdout, /impressions 4000 \(partial/)
  // the findings go to the notes for yt measure propose; reading again replaces them
  const notes = () => readFileSync(join(f.dir, 'Movies', 'yt', 'measure-notes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(notes().map((n) => [n.video, n.label, n.type, n.at]), [['v', '48h', 'dip', '1:12.0'], ['v', '48h', 'replay', reading.replays[0].at]])
  assert.equal(f.run('measure', '--label', '48h').status, 0)
  assert.equal(notes().length, 2)
  assert.match(f.run('measure', '--label', 'soon').stderr, /--label is 48h or 7d/)
})

// A 100-point curve with a 10-point cliff at 50%: the points are durationSec/100 apart, so a long video's
// points sit further apart than measure.windowSec.
function cliff(durationSec) {
  const cut = { name: 'C', fps: 30, media: {}, beats: [{ label: 'A', placeholder: durationSec / 2 }, { label: 'B', placeholder: durationSec / 2 }] }
  const ret = Array.from({ length: 100 }, (_, k) => ({ ratio: (k + 1) / 100, watchRatio: (k + 1) / 100 <= 0.5 ? 0.8 : 0.7, relative: 0.5 }))
  return mapCurve(ret, durationSec, readCut(cut))
}

for (const sec of [180, 600, 900]) {
  test(`a 10-point cliff at 50% of a ${sec} s video is a dip, however far apart the curve's points are`, () => {
    const dips = findDips(cliff(sec), { ...M, durationSec: sec })
    assert.equal(dips.length, 1, JSON.stringify(dips))
    assert.equal(dips[0].beat, 2)
    assert.equal(dips[0].points, 10)
  })
}

test('the drop at the end screen is an end drop: printed, kept out of the dips and the findings', () => {
  // a 7-point fall at 4:55 of a 300 s video, inside the last closeSec (20 s)
  const ret = DETAIL.retention.map((p) => (p.ratio * 300 > 295 ? { ...p, watchRatio: p.watchRatio - 0.07 } : p))
  const r = buildReading({ ...DETAIL, retention: ret }, { label: '48h', shippedAt: '2026-11-08T10:00:00Z', raw: CUT, config: defaults })
  assert.deepEqual(r.dips.map((d) => d.at), ['1:12.0'])
  assert.equal(r.endDrops.length, 1)
  assert.equal(r.endDrops[0].beat, 4)
  assert.ok(r.endDrops[0].sec > 290)
  const f = folder()
  writeFileSync(join(f.scout, 'detail.json'), JSON.stringify({ ...DETAIL, retention: ret }))
  writeFileSync(join(f.root, 'measure', 'shipped.json'), JSON.stringify({ videoId: 'abcdefghijk', at: '2026-11-08T10:00:00Z' }))
  const out = f.run('measure', '--label', '48h')
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /end drop at 4:5\d\.\d/)
  const notes = readFileSync(join(f.dir, 'Movies', 'yt', 'measure-notes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(notes.filter((n) => n.type === 'dip').map((n) => n.at), ['1:12.0'])
})

test('yt measure on a missing or broken cut list says so plainly and exits 1', () => {
  const f = folder()
  writeFileSync(join(f.root, 'measure', 'shipped.json'), JSON.stringify({ videoId: 'abcdefghijk', at: '2026-11-08T10:00:00Z' }))
  const missing = f.run('measure', '--label', '48h', 'nope.json')
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /^yt measure: .*nope\.json/m)
  assert.doesNotMatch(missing.stderr, /at .*\.mjs:\d+/)
  writeFileSync(join(f.root, 'cut.json'), '{ not json')
  const broken = f.run('measure', '--label', '48h')
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /^yt measure: .*cut\.json/m)
  assert.doesNotMatch(broken.stderr, /at .*\.mjs:\d+/)
})

test('yt measure keeps the reading but notes no findings when the upload and the cut differ by more than 1 s', () => {
  const f = folder()
  writeFileSync(join(f.scout, 'detail.json'), JSON.stringify({ ...DETAIL, durationSec: 320 }))
  writeFileSync(join(f.root, 'measure', 'shipped.json'), JSON.stringify({ videoId: 'abcdefghijk', at: '2026-11-08T10:00:00Z' }))
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stderr)
  assert.ok(existsSync(join(f.root, 'measure', '48h.json')))
  assert.match(r.stdout, /no findings noted/)
  assert.ok(!existsSync(join(f.dir, 'Movies', 'yt', 'measure-notes.jsonl')))
})

// The ledger of readings. Each test has its own home, so the channel folder is new unless a test seeds the old file.
const oldLedger = (f) => join(f.dir, 'Movies', 'yt', 'measure-ranks.jsonl')
const ledgerPath = (f) => (existsSync(oldLedger(f)) ? oldLedger(f) : join(f.dir, 'Movies', 'yt', 'channels', 'agent-devlog', 'measure-ranks.jsonl'))
const ledgerRows = (f) => readFileSync(ledgerPath(f), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const seed = (f, rows) => {
  mkdirSync(join(f.dir, 'Movies', 'yt'), { recursive: true })
  writeFileSync(oldLedger(f), rows.map((r) => JSON.stringify({ folder: `old-${r.videoId}`, format: null, label: '48h', viewsSource: 'live', durationSec: 600, takenAt: '2026-10-05T00:00:00Z', publishedAt: '2026-10-01T10:00:00Z', ...r })).join('\n') + '\n')
}
const shippedAlready = (f) => writeFileSync(join(f.root, 'measure', 'shipped.json'), JSON.stringify({ videoId: 'abcdefghijk', at: '2026-11-08T10:00:00Z' }))

test('yt measure adds one ledger row and a rerun of the same label replaces it', () => {
  const f = folder()
  shippedAlready(f)
  assert.equal(f.run('measure', '--label', '48h').status, 0)
  assert.equal(f.run('measure', '--label', '48h').status, 0)
  const rows = ledgerRows(f)
  assert.equal(rows.length, 1)
  assert.deepEqual({ videoId: rows[0].videoId, folder: rows[0].folder, label: rows[0].label, views: rows[0].views, durationSec: rows[0].durationSec, publishedAt: rows[0].publishedAt }, { videoId: 'abcdefghijk', folder: 'video', label: '48h', views: 420, durationSec: 300, publishedAt: '2026-11-08T10:00:00Z' })
  assert.equal(f.run('measure', '--label', '7d').status, 0)
  assert.deepEqual(ledgerRows(f).map((r) => r.label), ['48h', '7d'])
})

test('yt measure prints no rank yet with fewer than 3 earlier long videos', () => {
  const f = folder()
  shippedAlready(f)
  seed(f, [{ videoId: 'aaaaaaaaaa1', views: 50 }, { videoId: 'aaaaaaaaaa2', views: 60 }])
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /no rank yet: 2 of 3 own long videos at 48h/)
  assert.doesNotMatch(r.stdout, /breakout/)
})

test('yt measure prints the rank and a breakout with the format', () => {
  const f = folder()
  const vj = join(f.root, 'video.json')
  writeFileSync(vj, JSON.stringify({ ...JSON.parse(readFileSync(vj, 'utf8')), format: 'ai-builds-breaks' }))
  shippedAlready(f)
  seed(f, [{ videoId: 'aaaaaaaaaa1', views: 50 }, { videoId: 'aaaaaaaaaa2', views: 80 }, { videoId: 'aaaaaaaaaa3', views: 100 }])
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /rank: 1st of 4 own long videos at 48 h/)
  assert.match(r.stdout, /views 420 against a median of 80: 5\.25x/)
  assert.match(r.stdout, /breakout: make the next video in the same shape \(format ai-builds-breaks\)/)
  assert.equal(ledgerRows(f).at(-1).format, 'ai-builds-breaks')
})

test('a Short is written to the ledger but not ranked, and says so', () => {
  const f = folder()
  writeFileSync(join(f.scout, 'detail.json'), JSON.stringify({ ...DETAIL, durationSec: 120 }))
  writeFileSync(join(f.root, 'cut.json'), JSON.stringify({ name: 'S', fps: 30, media: {}, beats: [{ label: 'A', placeholder: 60 }, { label: 'B', placeholder: 60 }] }))
  shippedAlready(f)
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /not ranked: 2:00 is a Short \(3 min or less\)/)
  assert.equal(ledgerRows(f).length, 1)
  assert.equal(ledgerRows(f)[0].durationSec, 120)
})

test('the rank lines print even when the upload and the cut differ and no findings are noted', () => {
  const f = folder()
  writeFileSync(join(f.scout, 'detail.json'), JSON.stringify({ ...DETAIL, durationSec: 320 }))
  shippedAlready(f)
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /no findings noted/)
  assert.match(r.stdout, /no rank yet: first video of this channel/)
})

test('yt measure rank prints the table and the 12-month line once', () => {
  const f = folder()
  seed(f, [100, 110, 120, 130].map((views, i) => ({ videoId: `old0000000${i}`, views, label: '7d', publishedAt: `2020-0${i + 1}-01T10:00:00Z` })))
  const r = f.run('measure', 'rank')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /old-old00000003/)
  assert.match(r.stdout, /by format:/)
  assert.equal(r.stdout.split('12 months, no breakout: change the format, not the posting rate.').length - 1, 1)
  assert.match(f.run('measure', 'rank', 'extra').stderr, /usage: yt measure rank/)
})

test('yt measure rank with an empty ledger says so and exits 0', () => {
  const f = folder()
  const r = f.run('measure', 'rank')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /no readings in .*measure-ranks\.jsonl yet/)
})

test('yt measure ledger writes one row to packaging-ledger.jsonl and a rerun replaces it', () => {
  const f = folder()
  shippedAlready(f)
  assert.equal(f.run('measure', '--label', '48h').status, 0)
  mkdirSync(join(f.root, 'packaging'), { recursive: true })
  writeFileSync(join(f.root, 'packaging', 'candidates.json'), JSON.stringify({
    titles: [{ text: 'Timer', angle: 'result', facts: [] }],
    thumbnails: [{ idea: 'a timer at zero', moment: 'planned:the ring', words: 'IT RANG' }],
    pick: { title: 1, thumbnail: 1, words: 'IT RANG', date: '2026-11-16' },
  }))
  const file = join(f.dir, 'Movies', 'yt', 'channels', 'agent-devlog', 'packaging-ledger.jsonl')
  const first = f.run('measure', 'ledger')
  assert.equal(first.status, 0, first.stdout + first.stderr)
  assert.match(first.stdout, /missing: hook\/pick\.json/)
  assert.equal(f.run('measure', 'ledger').status, 0)
  const rows = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0].videoId, rows[0].titleAngle, rows[0].thumbnailWords, rows[0].views48h, rows[0].views7d], ['abcdefghijk', 'result', 'IT RANG', 420, null])
})

test('yt measure ledger with no reading at all says to run yt measure first', () => {
  const f = folder()
  const r = f.run('measure', 'ledger')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no measure\/48h\.json or measure\/7d\.json: run yt measure first/)
})

test('an old ranks file prints the old-path line once on stderr and keeps stdout clean', () => {
  const f = folder()
  seed(f, [100, 110, 120, 130].map((views, i) => ({ videoId: `old0000000${i}`, views, label: '7d', publishedAt: `2020-0${i + 1}-01T10:00:00Z` })))
  const r = f.run('measure', 'rank')
  assert.equal(r.status, 0, r.stderr)
  const lines = r.stderr.split('\n').filter((l) => /using the old/.test(l))
  assert.equal(lines.length, 1)
  assert.match(lines[0], /^using the old ranks path .*measure-ranks\.jsonl: run yt channel migrate agent-devlog to move it$/)
  assert.doesNotMatch(r.stdout, /using the old/)
})

test('yt measure ledger reads an old <outputBase>/packaging-ledger.jsonl for agent-devlog and appends to that same file', () => {
  const f = folder()
  shippedAlready(f)
  assert.equal(f.run('measure', '--label', '48h').status, 0)
  const old = join(f.dir, 'Movies', 'yt', 'packaging-ledger.jsonl')
  writeFileSync(old, JSON.stringify({ videoId: 'zzzzzzzzzzz', folder: 'older', channel: 'agent-devlog', titleAngle: 'old' }) + '\n')
  const r = f.run('measure', 'ledger')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stderr, /using the old ledger path/)
  const rows = readFileSync(old, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(rows.map((x) => x.folder).sort(), ['older', 'video'])
  assert.ok(!existsSync(join(f.dir, 'Movies', 'yt', 'channels', 'agent-devlog', 'packaging-ledger.jsonl')))
})

// Publish time: the readings count from when the video went public, not from when it was linked.

test('yt shipped linked late counts the due times from the publish time and says a passed window passed', () => {
  const f = folder()
  setDetail(f, { publishedAt: '2026-11-08T10:00:00Z' }) // long ago: both windows are over
  const r = f.run('shipped', 'abcdefghijk')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(shippedJson(f).publishedAt, '2026-11-08T10:00:00Z')
  assert.match(r.stdout, /published 8 Nov 2026/)
  assert.match(r.stdout, /48 h window passed/)
  assert.match(r.stdout, /7 d window passed/)
  assert.doesNotMatch(r.stdout, /reading due/)
})

test('yt shipped on a video one day old: 48 h is due 24 h from now, counted from the publish time', () => {
  const f = folder()
  const pub = new Date(Date.now() - 864e5)
  setDetail(f, { publishedAt: pub.toISOString() })
  const r = f.run('shipped', 'abcdefghijk', '--no-pitch', 'no pitch')
  assert.equal(r.status, 0, r.stderr)
  const due48 = new Date(pub.getTime() + 2 * 864e5).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  assert.match(r.stdout, new RegExp(`48 h reading due ${due48}: yt measure --label 48h`))
  assert.match(r.stdout, /7 d reading due .*: yt measure --label 7d/)
  assert.doesNotMatch(r.stdout, /window passed/)
})

test('yt shipped fails, writing nothing, when the publish time cannot be fetched', () => {
  const f = folder()
  setDetail(f, { publishedAt: undefined })
  const r = f.run('shipped', 'abcdefghijk')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /could not get the publish time of abcdefghijk/)
  assert.ok(!existsSync(join(f.root, 'measure', 'shipped.json')))
  assert.doesNotMatch(f.calls(), /^--channel agent-devlog shipped /m, 'the pitch is not linked either')
  writeFileSync(join(f.scout, 'bin', 'scout'), '#!/bin/sh\necho "analytics is not connected" >&2\nexit 1\n', { mode: 0o755 })
  const r2 = f.run('shipped', 'abcdefghijk')
  assert.equal(r2.status, 1)
  assert.match(r2.stderr, /analytics is not connected/)
  assert.ok(!existsSync(join(f.root, 'measure', 'shipped.json')))
})

test('yt measure fills publishedAt into an old shipped.json that has none, and prints it', () => {
  const f = folder()
  shippedAlready(f) // no publishedAt, linked at 10:00 on the 8th
  setDetail(f, { publishedAt: '2026-11-06T09:30:00Z', fetchedAt: '2026-11-08T09:30:00Z' })
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stderr)
  const s = shippedJson(f)
  assert.equal(s.publishedAt, '2026-11-06T09:30:00Z')
  assert.equal(s.at, '2026-11-08T10:00:00Z', 'the link time stays')
  assert.match(r.stdout, /publish time 2026-11-06T09:30:00Z added to measure\/shipped\.json/)
  assert.equal(JSON.parse(readFileSync(join(f.root, 'measure', '48h.json'), 'utf8')).ageHours, 48)
})

test('yt measure fails rather than count from the link time when the publish time is missing', () => {
  const f = folder()
  shippedAlready(f)
  setDetail(f, { publishedAt: undefined })
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /could not get the publish time/)
  assert.ok(!existsSync(join(f.root, 'measure', '48h.json')))
})

test('a 48 h reading taken at day 4 is marked late, keeps its real age, and stays out of the ranks', () => {
  const f = folder()
  shippedAlready(f)
  seed(f, [{ videoId: 'aaaaaaaaaa1', views: 50 }, { videoId: 'aaaaaaaaaa2', views: 80 }, { videoId: 'aaaaaaaaaa3', views: 100 }])
  setDetail(f, { fetchedAt: '2026-11-12T10:00:00Z' }) // published 11-08 10:00: 96 h
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /late: the 48 h window ended at 72 h and this reading is at 96 h/)
  assert.match(r.stdout, /not ranked: taken at 96 h, so it is a late 48 h reading/)
  assert.doesNotMatch(r.stdout, /breakout|rank: /)
  const reading = JSON.parse(readFileSync(join(f.root, 'measure', '48h.json'), 'utf8'))
  assert.equal(reading.ageHours, 96)
  assert.equal(reading.timing, 'late')
  const row = ledgerRows(f).find((x) => x.videoId === 'abcdefghijk')
  assert.deepEqual([row.ageHours, row.timing], [96, 'late'])
})

test('an on-time reading is not replaced by a late one of the same label', () => {
  const f = folder()
  shippedAlready(f)
  assert.equal(f.run('measure', '--label', '48h').status, 0)
  setDetail(f, { fetchedAt: '2026-11-12T10:00:00Z', views: 999 })
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /measure\/48h\.json is an on-time reading/)
  assert.equal(JSON.parse(readFileSync(join(f.root, 'measure', '48h.json'), 'utf8')).views, 420)
  assert.equal(ledgerRows(f).length, 1)
})

test('a late 48 h reading does not count as a peer, and its views stay out of the packaging ledger', async () => {
  const { rankOf, ledgerRow } = await import('../lib/rank.mjs')
  const { packagingRow } = await import('../lib/ledger.mjs')
  const R = M.rank
  const mk = (id, views, pub, extra = {}) => ({ videoId: id, label: '48h', viewsSource: 'live', views, durationSec: 600, publishedAt: pub, ...extra })
  const peers = [mk('p1', 50, '2026-10-01T10:00:00Z'), mk('p2', 80, '2026-10-02T10:00:00Z'), mk('p3', 100, '2026-10-03T10:00:00Z', { timing: 'late', ageHours: 100 })]
  const me = mk('me', 420, '2026-11-08T10:00:00Z', { timing: 'on-time', ageHours: 48 })
  assert.equal(rankOf(me, [...peers, me], R).status, 'too-few', 'the late peer is not counted')
  assert.equal(rankOf(peers[2], [...peers, me], R).status, 'not-ranked')
  const late = buildReading({ ...DETAIL, fetchedAt: '2026-11-12T10:00:00Z' }, { label: '48h', shippedAt: DETAIL.publishedAt, raw: CUT, config: defaults })
  assert.equal(ledgerRow(late, { folder: 'x' }).timing, 'late')
  const row = packagingRow({ candidates: null, hookPick: null, readings: { '48h': late, '7d': null } }, { folder: 'x' })
  assert.equal(row.views48h, null)
  assert.ok(row.missing.some((m) => /measure\/48h\.json \(taken at 96 h, late/.test(m)))
})

test('the publish time comes from the Data API snippet; a video with none is an error, not the link time', async () => {
  const { publishedAtFromApi } = await import('../lib/published.mjs')
  const { youtubeClient } = await import('../../youtube/lib/client.mjs')
  const { fakeFetch, fakeSecret, json } = await import('../../youtube/test/fakes.mjs')
  const client = (item) => youtubeClient({ secret: fakeSecret(), fetch: fakeFetch({ 'https://www.googleapis.com/youtube/v3/videos': () => json(200, { items: item ? [item] : [] }) }) })
  assert.equal(await publishedAtFromApi(client({ id: 'abcdefghijk', snippet: { publishedAt: '2026-11-15T09:05:00Z' } }), 'abcdefghijk'), '2026-11-15T09:05:00.000Z')
  await assert.rejects(publishedAtFromApi(client({ id: 'abcdefghijk', snippet: {} }), 'abcdefghijk'), /gave no publish time/)
  await assert.rejects(publishedAtFromApi(client(null), 'abcdefghijk'), /no video abcdefghijk/)
})

test('the reading keeps the live public count and the analytics numbers apart, and the ranks use the live count', () => {
  const f = folder()
  shippedAlready(f)
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const reading = JSON.parse(readFileSync(join(f.root, 'measure', '48h.json'), 'utf8'))
  assert.deepEqual([reading.live.views, reading.live.likes, reading.live.comments], [420, 12, 3])
  assert.ok(Number.isFinite(Date.parse(reading.live.readAt)))
  assert.deepEqual(reading.analytics, { views: 41, through: '2026-11-07' })
  assert.equal(reading.views, 420)
  assert.equal(reading.viewsSource, 'live')
  assert.match(r.stdout, /views 420 public, likes 12, comments 3 \(live from the Data API, read /)
  assert.match(r.stdout, /analytics through 2026-11-07 .*views 41,/)
  const row = ledgerRows(f)[0]
  assert.deepEqual([row.views, row.viewsSource], [420, 'live'])
})

test('a live count that cannot be read is said plainly, the reading is not ranked, and the analytics count is not used', () => {
  const f = folder()
  shippedAlready(f)
  seed(f, [{ videoId: 'aaaaaaaaaa1', views: 50 }, { videoId: 'aaaaaaaaaa2', views: 80 }, { videoId: 'aaaaaaaaaa3', views: 100 }])
  f.live = null
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /live views: not read \(/)
  assert.match(r.stdout, /not ranked: no live view count in this reading/)
  assert.doesNotMatch(r.stdout, /rank: |breakout/)
  const reading = JSON.parse(readFileSync(join(f.root, 'measure', '48h.json'), 'utf8'))
  assert.equal(reading.live, null)
  assert.equal(reading.views, null)
  assert.equal(reading.analytics.views, 41)
  assert.ok(reading.liveError)
  const row = ledgerRows(f).find((x) => x.videoId === 'abcdefghijk')
  assert.deepEqual([row.views, row.viewsSource], [null, null])
  const l = f.run('measure', 'ledger')
  assert.equal(l.status, 0, l.stderr)
  assert.match(l.stdout, /no live view count/)
  assert.match(l.stdout, /views at 48 h -,/)
})

test('a reading with no live count does not replace one that has it', () => {
  const f = folder()
  shippedAlready(f)
  assert.equal(f.run('measure', '--label', '48h').status, 0)
  f.live = null
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /has a live view count \(420.*not replacing it/)
  assert.equal(JSON.parse(readFileSync(join(f.root, 'measure', '48h.json'), 'utf8')).live.views, 420)
})

test('an old reading with analytics views only is re-read and replaced by one with the live count', () => {
  const f = folder()
  shippedAlready(f)
  const old = JSON.parse(JSON.stringify({ label: '48h', videoId: 'abcdefghijk', views: 41, timing: 'on-time', ageHours: 48 }))
  writeFileSync(join(f.root, 'measure', '48h.json'), JSON.stringify(old))
  assert.equal(f.run('measure', '--label', '48h').status, 0)
  const now = JSON.parse(readFileSync(join(f.root, 'measure', '48h.json'), 'utf8'))
  assert.deepEqual([now.views, now.live.views, now.analytics.views], [420, 420, 41])
})

test('a ledger row from before the live count is not ranked and not a peer', async () => {
  const { rankOf } = await import('../lib/rank.mjs')
  const R = M.rank
  const mk = (id, over = {}) => ({ videoId: id, label: '48h', views: 100, viewsSource: 'live', durationSec: 600, publishedAt: '2026-10-01T10:00:00Z', ...over })
  const peers = [mk('p1'), mk('p2'), mk('p3', { viewsSource: undefined })]
  const me = mk('me', { views: 400, publishedAt: '2026-11-08T10:00:00Z' })
  assert.equal(rankOf(me, [...peers, me], R).status, 'too-few', 'the analytics-only peer is not counted')
  const res = rankOf(peers[2], [...peers, me], R)
  assert.equal(res.status, 'not-ranked')
  assert.match(res.why, /analytics views, days behind/)
})

test('the live counts come from the Data API statistics; a video with no public count is an error', async () => {
  const { liveCountsFromApi, analyticsThroughFromApi } = await import('../lib/live.mjs')
  const { youtubeClient } = await import('../../youtube/lib/client.mjs')
  const { fakeFetch, fakeSecret, json } = await import('../../youtube/test/fakes.mjs')
  const fetch = fakeFetch({
    'https://www.googleapis.com/youtube/v3/videos': () => json(200, { items: [{ id: 'abcdefghijk', statistics: { viewCount: '308', likeCount: '20' } }] }),
    'https://youtubeanalytics.googleapis.com/v2/reports': () => json(200, { rows: [['2026-11-16', 5], ['2026-11-17', 36]] }),
  })
  const client = youtubeClient({ secret: fakeSecret(), fetch })
  const at = new Date('2026-11-18T10:00:00Z')
  assert.deepEqual(await liveCountsFromApi(client, 'abcdefghijk', at), { views: 308, likes: 20, comments: null, readAt: '2026-11-18T10:00:00.000Z' })
  assert.equal(await analyticsThroughFromApi(client, 'abcdefghijk', '2026-11-15T09:00:00Z', at), '2026-11-17')
  assert.equal(fetch.calls.filter((c) => c.url.startsWith('https://www.googleapis.com/youtube/v3/videos')).length, 1, 'one videos.list call')
  const none = youtubeClient({ secret: fakeSecret(), fetch: fakeFetch({ 'https://www.googleapis.com/youtube/v3/videos': () => json(200, { items: [{ id: 'abcdefghijk', statistics: {} }] }) }) })
  await assert.rejects(liveCountsFromApi(none, 'abcdefghijk'), /no public view count/)
})

// An upload that is the cut with its end trimmed off.
import { judgeTrim, beatsNotInUpload, MAX_TRIM_FRACTION, TRIM_SLOP_SEC } from '../lib/trim.mjs'

test('judgeTrim: same length, a clean tail trim, or a mismatch', () => {
  assert.equal(judgeTrim({ durationSec: 300.8, cutSec: 300 }).kind, 'match')
  assert.deepEqual(judgeTrim({ durationSec: 341, cutSec: 347.9 }), { kind: 'trimmed', trimmedEndAt: 341, source: 'auto' })
  assert.deepEqual(judgeTrim({ durationSec: 341, cutSec: 347.9, explicit: 340 }), { kind: 'trimmed', trimmedEndAt: 340, source: 'shipped.json' })
  assert.match(judgeTrim({ durationSec: 320, cutSec: 300 }).why, /longer than the cut/)
  assert.match(judgeTrim({ durationSec: 200, cutSec: 300 }).why, new RegExp(`more than ${MAX_TRIM_FRACTION * 100}%`))
  // a set trim point has to explain the difference
  assert.equal(judgeTrim({ durationSec: 341, cutSec: 347.9, explicit: 341 + TRIM_SLOP_SEC + 0.5 }).kind, 'mismatch')
  assert.equal(judgeTrim({ durationSec: 341, cutSec: 347.9, explicit: 341 - TRIM_SLOP_SEC - 0.5 }).kind, 'mismatch')
  assert.equal(judgeTrim({ durationSec: 341, cutSec: 347.9, explicit: 400 }).kind, 'mismatch')
  assert.equal(judgeTrim({ durationSec: 341, cutSec: 347.9, explicit: 339 }).kind, 'trimmed') // the 2 s fade
})

test('beats that do not end before the trim point are not in the upload', () => {
  assert.deepEqual(beatsNotInUpload(read, 292).map((b) => b.beat), [4])
  assert.deepEqual(beatsNotInUpload(read, 120).map((b) => b.beat), [4])
  assert.deepEqual(beatsNotInUpload(read, 119).map((b) => b.beat), [3, 4])
})

test('a trimmed upload: the reading says so, and the findings skip beats that are not in it', () => {
  const r = buildReading({ ...DETAIL, durationSec: 295 }, { label: '48h', shippedAt: DETAIL.publishedAt, raw: CUT, config: defaults })
  assert.equal(r.beatsLineUp, true)
  assert.deepEqual(r.trim.notInUpload.map((b) => b.beat), [4])
  assert.equal(r.trim.source, 'auto')
  assert.match(r.warnings.join('\n'), /trimmed at 4:55\.0.*assumed from the upload length.*beat 4 is not in the upload/)
  const other = buildReading({ ...DETAIL, durationSec: 320 }, { label: '48h', shippedAt: DETAIL.publishedAt, raw: CUT, config: defaults })
  assert.equal(other.beatsLineUp, false)
  assert.equal(other.trim, null)
})

test('yt measure on a trimmed upload notes findings before the trim, lists the rest as not in the upload, and records the assumption', () => {
  const f = folder()
  setDetail(f, { durationSec: 295 })
  writeFileSync(join(f.root, 'measure', 'shipped.json'), JSON.stringify({ videoId: 'abcdefghijk', at: '2026-11-08T10:00:00Z' }))
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /not in the upload: beat 4 "Rings"/)
  assert.match(r.stdout, /assumed: the upload \(4:55\.0\) is the cut \(5:00\.0\) with its end trimmed at 4:55\.0; recorded as trimmedEndAt 295/)
  assert.doesNotMatch(r.stdout, /no findings noted/)
  assert.equal(shippedJson(f).trimmedEndAt, 295)
  const notes = readFileSync(join(f.dir, 'Movies', 'yt', 'measure-notes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(notes.map((n) => [n.type, n.beat]), [['dip', 2]]) // the 295 s upload squeezes the curve, so the fall lands in beat 2; the replay is in beat 4, which is cut off
})

test('yt shipped --trimmed-end sets the trim point; yt measure uses it, and a trim that does not fit refuses findings', () => {
  const f = folder()
  setDetail(f, { durationSec: 295 })
  writeFileSync(join(f.root, 'measure', 'shipped.json'), JSON.stringify({ videoId: 'abcdefghijk', at: '2026-11-08T10:00:00Z', publishedAt: DETAIL.publishedAt }))
  assert.equal(f.run('shipped', '--trimmed-end', 'soon').status, 1)
  const s = f.run('shipped', '--trimmed-end', '294')
  assert.equal(s.status, 0, s.stderr)
  assert.equal(shippedJson(f).trimmedEndAt, 294)
  const r = f.run('measure', '--label', '48h')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /trimmed at 4:54\.0 \(trimmedEndAt from shipped\.json\)/)
  assert.doesNotMatch(r.stdout, /assumed:/)
  // a trim point 10 s off the upload's length explains nothing
  assert.equal(f.run('shipped', '--trimmed-end', '280').status, 0)
  const bad = f.run('measure', '--label', '48h')
  assert.match(bad.stdout, /no findings noted/)
  assert.match(readFileSync(join(f.root, 'measure', '48h.json'), 'utf8'), /does not explain the difference/)
})

test('yt shipped --trimmed-end with an id records it, and a rerun for the same video keeps it', () => {
  const f = folder()
  const a = f.run('shipped', 'abcdefghijk', '--trimmed-end', '340')
  assert.equal(a.status, 0, a.stderr)
  assert.equal(shippedJson(f).trimmedEndAt, 340)
  assert.equal(f.run('shipped', 'abcdefghijk').status, 0)
  assert.equal(shippedJson(f).trimmedEndAt, 340)
  assert.equal(folder().run('shipped', '--trimmed-end', '340').status, 1) // nothing linked yet
})

test('an upload longer than the cut still refuses findings', () => {
  const f = folder()
  setDetail(f, { durationSec: 320 })
  writeFileSync(join(f.root, 'measure', 'shipped.json'), JSON.stringify({ videoId: 'abcdefghijk', at: '2026-11-08T10:00:00Z' }))
  const r = f.run('measure', '--label', '48h')
  assert.match(r.stdout, /no findings noted/)
  assert.equal(shippedJson(f).trimmedEndAt, undefined)
})

test('measureClient reads the Keychain items the channel config names', async () => {
  const { measureClient } = await import('../lib/client.mjs')
  const { fakeFetch, json } = await import('../../youtube/test/fakes.mjs')
  const asked = []
  const secret = (item) => {
    asked.push(`${item.service}/${item.account}`)
    if (item.service === 'c-svc') return JSON.stringify({ installed: { client_id: 'cid', client_secret: 'csec' } })
    if (item.service === 't-svc') return 'refresh-x'
    throw new Error('no secret')
  }
  const fetch = fakeFetch({ token: () => json(200, { access_token: 'acc' }), 'https://www.googleapis.com/youtube/v3/channels': () => json(200, { items: [] }) })
  const config = { channel: { id: 'x', keychain: { youtube: { account: 'a', client: { service: 'c-svc', account: 'c-acct' }, token: { service: 't-svc', account: 't-acct' } } } } }
  const c = measureClient(config, { secret, fetch })
  await c.data('channels.list', 'channels', { params: {} })
  assert.deepEqual(asked, ['c-svc/c-acct', 't-svc/t-acct'])
})

// ---- a Short has its own shipped record and clocks; the long video's is never touched

const SHORT_CUT = 'shorts/one/cut.json'
function withShort(f) {
  mkdirSync(join(f.root, 'shorts', 'one'), { recursive: true })
  writeFileSync(join(f.root, SHORT_CUT), JSON.stringify(CUT))
  return f
}
const shortShipped = (f) => JSON.parse(readFileSync(join(f.root, 'shorts', 'one', 'measure', 'shipped.json'), 'utf8'))

test('yt shipped on a Short writes shorts/<name>/measure/shipped.json and never touches the long record or the scout link', () => {
  const f = withShort(folder())
  setDetail(f, { publishedAt: recent() })
  const longRec = JSON.stringify({ videoId: 'LONGLONGLON', at: '2026-11-08T10:00:00Z', publishedAt: '2026-11-08T10:00:00Z' })
  writeFileSync(join(f.root, 'measure', 'shipped.json'), longRec)
  const r = f.run('shipped', SHORT_CUT, 'https://youtu.be/abcdefghijk')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(readFileSync(join(f.root, 'measure', 'shipped.json'), 'utf8'), longRec, 'the long record is byte for byte the same')
  assert.doesNotMatch(f.calls(), /shipped/, 'a Short never re-links the long video pitch in the scout')
  const s = shortShipped(f)
  assert.equal(s.videoId, 'abcdefghijk')
  assert.equal(s.pitch, null)
  assert.match(r.stdout, /shorts\/one\/measure\/shipped\.json/)
  assert.match(r.stdout, /48 h reading due .*: yt measure shorts\/one\/cut\.json --label 48h/)
  assert.match(r.stdout, /7 d reading due .*: yt measure shorts\/one\/cut\.json --label 7d/)
  assert.match(r.stdout, /undo: yt shipped shorts\/one\/cut\.json --clear/)
})

test('yt shipped inside a Short folder defaults to that Short, and --clear and --trimmed-end act on the Short record only', () => {
  const f = withShort(folder())
  setDetail(f, { publishedAt: recent() })
  const longRec = JSON.stringify({ videoId: 'LONGLONGLON', at: '2026-11-08T10:00:00Z' })
  writeFileSync(join(f.root, 'measure', 'shipped.json'), longRec)
  const inShort = (...a) => spawnSync(process.execPath, [yt, ...a], { cwd: join(f.root, 'shorts', 'one'), encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', HOME: f.dir, YT_PUBLISH_TIME_NO_API: '1' } })
  assert.equal(inShort('shipped', 'abcdefghijk').status, 0)
  assert.equal(shortShipped(f).videoId, 'abcdefghijk')
  assert.equal(inShort('shipped', '--trimmed-end', '20').status, 0)
  assert.equal(shortShipped(f).trimmedEndAt, 20)
  assert.equal(inShort('shipped', '--clear').status, 0)
  assert.ok(!existsSync(join(f.root, 'shorts', 'one', 'measure', 'shipped.json')))
  assert.equal(readFileSync(join(f.root, 'measure', 'shipped.json'), 'utf8'), longRec)
})

test('yt shipped --clear on a Short with no record says so and leaves the long record alone', () => {
  const f = withShort(folder())
  writeFileSync(join(f.root, 'measure', 'shipped.json'), '{"videoId":"LONGLONGLON"}')
  const r = f.run('shipped', SHORT_CUT, '--clear')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /shorts\/one\/measure\/shipped\.json/)
  assert.ok(existsSync(join(f.root, 'measure', 'shipped.json')))
})

test('yt measure on a Short reads its own record and writes its readings in its own folder, never the long ones', () => {
  const f = withShort(folder())
  const longRec = JSON.stringify({ videoId: 'LONGLONGLON', at: '2026-11-08T10:00:00Z' })
  writeFileSync(join(f.root, 'measure', 'shipped.json'), longRec)
  assert.equal(f.run('measure', SHORT_CUT, '--label', '48h').status, 1, 'no Short record yet: the long one is not a stand-in')
  writeFileSync(join(f.root, 'shorts', 'one', 'measure.tmp'), '')
  mkdirSync(join(f.root, 'shorts', 'one', 'measure'), { recursive: true })
  writeFileSync(join(f.root, 'shorts', 'one', 'measure', 'shipped.json'), JSON.stringify({ videoId: 'abcdefghijk', at: '2026-11-08T10:00:00Z', pitch: null, noPitchReason: 'a Short' }))
  const r = f.run('measure', SHORT_CUT, '--label', '48h')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.ok(existsSync(join(f.root, 'shorts', 'one', 'measure', '48h.json')))
  assert.ok(!existsSync(join(f.root, 'measure', '48h.json')), 'the long reading is not written')
  assert.equal(readFileSync(join(f.root, 'measure', 'shipped.json'), 'utf8'), longRec)
})

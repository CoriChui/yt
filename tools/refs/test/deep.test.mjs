import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { deepAsk, deepCollect, deepRun, deepStart, gradeRanges, pickDeepIds, soundChanges, warmthLabel, windows } from '../lib/deep.mjs'
import { parseDeep } from '../refs.mjs'
import { libraryDir, refsConfig, sharedDir } from '../lib/paths.mjs'
import { readRecord, writeRecord } from '../lib/records.mjs'

const idOf = (i) => `v${String(i).padStart(10, '0')}`
const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-deep-'))
  t.after(() => fs.rmSync(d, { recursive: true, force: true }))
  return d
}
const configOf = (base) => ({ paths: { outputBase: base } })
const setOf = (n = 6) => ({ proven: Array.from({ length: n }, (_, i) => ({ id: idOf(i), multiple: 3 + i })), trending: [], controls: [] })
const cfg = refsConfig(null)

function studyFolder(t, n = 6) {
  const base = tmp(t)
  const root = path.join(base, 'video')
  const study = path.join(root, 'refs')
  fs.mkdirSync(study, { recursive: true })
  writeRecord(path.join(study, 'set.json'), setOf(n))
  return { base, root, config: configOf(base) }
}

// A rea package: shots 1, 2, 3, 4 s; 2 sheets of 4 tiles (2x2 grid, 20x10 px tiles); one hint of each kind.
function reaPackage(base, id, { beats = null } = {}) {
  const dir = path.join(base, '_study', id)
  const rea = path.join(dir, 'rea')
  fs.mkdirSync(path.join(rea, 'sheets'), { recursive: true })
  fs.mkdirSync(path.join(rea, 'video'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'study.json'), JSON.stringify({ name: id, stats: { durationSec: 100 }, shots: [1, 2, 3, 4].map((len, i) => ({ start: i, len })) }))
  fs.writeFileSync(path.join(rea, 'rea.json'), JSON.stringify({ name: id, card: { durationSec: 100 } }))
  fs.writeFileSync(path.join(rea, 'hints.json'), JSON.stringify({ hints: [{ id: 1, kind: 'hold', start: 0, end: 30 }, { id: 2, kind: 'burst', start: 12.34, end: 13 }, { id: 3, kind: 'silence', start: 50, end: 55.55 }] }))
  const times = [5, 20, 40, 70, 80, 95]
  fs.writeFileSync(path.join(rea, 'sheets', 'sheets.json'), JSON.stringify({ sheets: [{ sheet: 1, file: 'overview-01.jpg', tiles: times.slice(0, 3).map((t, i) => ({ n: i + 1, t })) }, { sheet: 2, file: 'overview-02.jpg', tiles: times.slice(3).map((t, i) => ({ n: i + 1, t })) }] }))
  if (beats) {
    fs.writeFileSync(path.join(rea, 'beats.json'), JSON.stringify(beats))
    fs.writeFileSync(path.join(rea, 'video', 'story.md'), '# story')
  }
  return rea
}

// Fake magick: identify gives a height; a crop gives colours by the tile's x position (warm sheet 1, cool sheet 2).
function fakeMagick(calls = []) {
  return async (args) => {
    calls.push(args)
    if (args[0] === 'identify') return '36'
    const sheet2 = /overview-02/.test(args[0])
    return sheet2 ? '0.1 0.2 0.4\n0.5' : '0.5 0.4 0.2\n0.25'
  }
}

test('deepAsk names the top 5 by multiple', () => {
  const s = deepAsk(setOf(8), cfg)
  assert.match(s, /^Deep-read 5 of the references now\? \(top 5 by multiple: /)
  assert.ok(s.includes(`${idOf(7)} 10x`))
  assert.ok(!s.includes(idOf(0)))
})

test('deepAsk with too few references says so', () => {
  assert.match(deepAsk(setOf(2), cfg), /at least 3/)
})

test('--n 2 is refused, before anything is spawned', (t) => {
  const f = studyFolder(t)
  let spawned = 0
  assert.throws(() => deepStart({ ...f, flags: { n: 2 }, deps: { isRecording: () => false, spawn: () => { spawned++ } } }), /--n 2 is too few/)
  assert.equal(spawned, 0)
})

test('--ids under the minimum is refused too', () => {
  assert.throws(() => pickDeepIds(setOf(), cfg, { ids: [idOf(0), idOf(1)] }), /at least 3/)
  assert.throws(() => pickDeepIds(setOf(), cfg, { ids: [idOf(0), idOf(1), 'zzzzzzzzzzz'] }), /not a proven reference/)
})

test('recording refuses before any spawn', (t) => {
  const f = studyFolder(t)
  let spawned = 0
  assert.throws(() => deepStart({ ...f, flags: {}, deps: { isRecording: () => true, spawn: () => { spawned++ } } }), /recording/)
  assert.equal(spawned, 0)
})

test('start spawns detached with the log as stdio and unrefs', (t) => {
  const f = studyFolder(t)
  const calls = []
  let unref = 0
  const r = deepStart({ ...f, flags: { n: 3 }, deps: { isRecording: () => false, now: Date.parse('2026-12-17T10:20:30Z'), spawn: (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { pid: 4242, unref: () => { unref++ } } } } })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].opts.detached, true)
  assert.equal(calls[0].opts.stdio[0], 'ignore')
  assert.equal(calls[0].opts.stdio[1], calls[0].opts.stdio[2])
  assert.deepEqual(calls[0].args.slice(1, 4), ['deep', '--run', [idOf(5), idOf(4), idOf(3)].join(',')])
  assert.equal(unref, 1)
  assert.equal(r.pid, 4242)
  assert.equal(path.dirname(r.log), sharedDir(f.config))
  assert.match(path.basename(r.log), /^deep-2026-12-17T10-20-30Z\.log$/)
  assert.ok(fs.existsSync(r.log))
  assert.ok(r.lines.some((l) => l.includes(r.log)) && r.lines.some((l) => l.includes('4242')))
})

test('--run builds once per id and skips one that already has rea/', (t) => {
  const base = tmp(t)
  const config = configOf(base)
  reaPackage(base, idOf(1))
  const built = []
  const slots = []
  const r = deepRun({ ids: [idOf(0), idOf(1), idOf(2)], config, root: null, deps: {
    isRecording: () => false, log: () => {},
    withHeavy: (what, fn) => { slots.push(what); return fn() },
    build: (src, o) => { built.push({ src, base: o.base }) },
  } })
  assert.deepEqual(slots, ['yt refs deep'])
  assert.deepEqual(built.map((b) => b.src), [`https://www.youtube.com/watch?v=${idOf(0)}`, `https://www.youtube.com/watch?v=${idOf(2)}`])
  assert.equal(built[0].base, path.join(base, '_study'))
  assert.deepEqual(r.skipped, [idOf(1)])
  assert.deepEqual(r.built, [idOf(0), idOf(2)])
})

test('--run stops with a log line when a recording starts', (t) => {
  const config = configOf(tmp(t))
  const lines = []
  let checks = 0
  const built = []
  const r = deepRun({ ids: [idOf(0), idOf(1), idOf(2)], config, root: null, deps: {
    isRecording: () => ++checks > 1, log: (m) => lines.push(m), withHeavy: (w, fn) => fn(), build: (src) => { built.push(src) },
  } })
  assert.equal(built.length, 1)
  assert.equal(r.stopped, true)
  assert.ok(lines.some((l) => /recording started; stopping before/.test(l)))
})

test('--run goes on after a failed build and reports it', (t) => {
  const config = configOf(tmp(t))
  const lines = []
  const r = deepRun({ ids: [idOf(0), idOf(1)], config, root: null, deps: {
    isRecording: () => false, log: (m) => lines.push(m), withHeavy: (w, fn) => fn(),
    build: (src) => { if (src.endsWith(idOf(0))) throw new Error('yt-dlp said no') },
  } })
  assert.deepEqual(r.failed, [idOf(0)])
  assert.deepEqual(r.built, [idOf(1)])
  assert.ok(lines.some((l) => /yt-dlp said no/.test(l)))
})

test('--collect without beats: shot stats, 30 s windows, sound changes, music null', async (t) => {
  const f = studyFolder(t, 3)
  reaPackage(f.base, idOf(2))
  const r = await deepCollect({ ...f, deps: { magick: fakeMagick(), now: Date.parse('2026-12-17T00:00:00Z') } })
  assert.deepEqual(r.written, [idOf(2)])
  assert.deepEqual(r.skipped, [idOf(1), idOf(0)])
  assert.ok(r.lines.some((l) => /yt rea check is still due/.test(l)))
  const d = readRecord(path.join(libraryDir(f.config, idOf(2)), 'deep.json'))
  assert.equal(d.schema_version, 1)
  assert.equal(typeof d.rubric_version, 'number')
  assert.equal(d.made_at, '2026-12-17T00:00:00Z')
  assert.equal(d.rea_dir, path.join(f.base, '_study', idOf(2), 'rea'))
  assert.equal(d.fields.shot_median_sec, 2.5)
  assert.equal(d.fields.shot_p25_sec, 1.75)
  assert.equal(d.fields.shot_p75_sec, 3.25)
  assert.equal(d.fields.beats, null)
  assert.deepEqual(d.fields.sound_changes, [12.3, 50, 55.6])
  assert.equal(d.fields.style_music_under_talk, null)
  assert.equal(d.why.style_music_under_talk, 'needs a music detector; not measured yet')
  // 100 s: windows 0-30, 30-60, 60-90, 90-100
  assert.deepEqual(d.fields.grade.map((g) => [g.from, g.to]), [[0, 30], [30, 60], [60, 90], [90, 100]])
  assert.deepEqual(d.fields.grade.map((g) => g.warmth), ['warm', 'warm', 'cool', 'cool'])
  assert.equal(d.fields.grade[0].saturation, 0.25)
  assert.equal(d.fields.grade[0].brightness, Math.round((0.2126 * 0.5 + 0.7152 * 0.4 + 0.0722 * 0.2) * 1000) / 1000)
})

test('--collect with checked beats grades per beat and keeps role and times only', async (t) => {
  const f = studyFolder(t, 3)
  reaPackage(f.base, idOf(0), { beats: [{ role: 'hook', start: 0, end: 25, what: 'secret words', evidence: ['t:1'] }, { role: 'payoff', start: 60, end: 100, what: 'more words', evidence: ['t:2'] }] })
  const r = await deepCollect({ ...f, flags: { ids: [idOf(0)] }, deps: { magick: fakeMagick(), now: 0 } })
  assert.ok(!r.lines.some((l) => /still due/.test(l)))
  const d = readRecord(path.join(libraryDir(f.config, idOf(0)), 'deep.json'))
  assert.deepEqual(d.fields.beats, [{ role: 'hook', start: 0, end: 25 }, { role: 'payoff', start: 60, end: 100 }])
  assert.deepEqual(d.fields.grade.map((g) => [g.from, g.to, g.warmth]), [[0, 25, 'warm'], [60, 100, 'cool']])
  assert.ok(!JSON.stringify(d).includes('secret words'))
})

test('beats.json without a passing check (no story.md) counts as unchecked', async (t) => {
  const f = studyFolder(t, 3)
  const rea = reaPackage(f.base, idOf(0), { beats: [{ role: 'hook', start: 0, end: 25 }] })
  fs.rmSync(path.join(rea, 'video', 'story.md'))
  await deepCollect({ ...f, deps: { magick: fakeMagick(), now: 0 } })
  assert.equal(readRecord(path.join(libraryDir(f.config, idOf(0)), 'deep.json')).fields.beats, null)
})

test('a window with no tile takes the nearest tile; tile crops follow the sheet grid', async () => {
  const calls = []
  const tiles = [{ t: 5, n: 1, file: 'a.jpg' }, { t: 70, n: 4, file: 'a.jpg' }]
  const g = await gradeRanges([{ from: 30, to: 60 }], tiles, { magick: fakeMagick(calls), geometry: { cols: 2, rows: 2, w: 20 }, thresholds: { warm: 0.03, cool: -0.03 } })
  assert.equal(g.length, 1)
  // nearest to 45 s is 5 s (40 away) vs 70 s (25 away): tile 4 at col 1, row 1; h = (36 - 8 - 4) / 2 = 12
  assert.ok(calls.some((c) => c.includes('20x12+28+20')))
})

test('warmth thresholds and helpers', () => {
  const th = { warm: 0.03, cool: -0.03 }
  assert.equal(warmthLabel(0.031, th), 'warm')
  assert.equal(warmthLabel(0.03, th), 'neutral')
  assert.equal(warmthLabel(-0.031, th), 'cool')
  assert.deepEqual(windows(65, 30), [{ from: 0, to: 30 }, { from: 30, to: 60 }, { from: 60, to: 65 }])
  assert.deepEqual(soundChanges([{ kind: 'hold', start: 1, end: 9 }]), [])
  assert.ok(cfg.deep.warm === 0.03 && cfg.deep.cool === -0.03 && cfg.deep.windowSec === 30)
})

test('the report reads the plain values of deep.json', async () => {
  const { fieldValue } = await import('../lib/report.mjs')
  const f = { id: 'shot_median_sec', source: 'deep', v: 1 }
  assert.equal(fieldValue({ deep: { fields: { shot_median_sec: 2.5 } } }, f), 2.5)
  assert.equal(fieldValue({ deep: { fields: { shot_median_sec: null } } }, f), undefined)
  assert.equal(fieldValue({ deep: null }, f), undefined)
})

test('parseDeep reads its flags and refuses unknown ones', () => {
  assert.deepEqual(parseDeep(['--n', '4', '--ids', 'a,b', '--collect']), { n: 4, ids: ['a', 'b'], out: null, run: null, collect: true, ask: false })
  assert.deepEqual(parseDeep(['--run', 'a,b']).run, ['a', 'b'])
  assert.equal(parseDeep(['--ask']).ask, true)
  assert.throws(() => parseDeep(['--n', 'x']), /whole number/)
  assert.throws(() => parseDeep(['--bogus']), /unknown flag/)
})

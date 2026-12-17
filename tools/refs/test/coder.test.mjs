import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { checkAnswer, codeRun, hookFamilies, shuffledOptions, sheetTiles, tileTime } from '../lib/coder.mjs'
import { libraryDir, sharedDir, studyKey } from '../lib/paths.mjs'
import { loadRubric, readRecord, writeRecord } from '../lib/records.mjs'

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-coder-'))
  t.after(() => fs.rmSync(d, { recursive: true, force: true }))
  return fs.realpathSync(d)
}
const id = (i) => `v${String(i).padStart(10, '0')}`
const FAMILIES = { stakes: {}, mystery: {}, 'result-show': {} }
const mkConfig = (base) => ({ paths: { outputBase: base }, hook: { families: FAMILIES } })

const SB = { width: 320, height: 180, rows: 3, cols: 3, tile_sec: 10 }
// 14 sheets of 9 tiles; the last one is cropped to one row of 3 tiles (image height 180).
const sizeOf = (file) => {
  const n = Number(path.basename(file).match(/sb-(\d+)/)?.[1])
  return n === 13 ? { width: 960, height: 180 } : { width: 960, height: 540 }
}

function mkVideo(config, i, o = {}) {
  const vid = id(i)
  const dir = libraryDir(config, vid)
  fs.mkdirSync(path.join(dir, 'sprites'), { recursive: true })
  for (let s = 0; s < 14; s++) fs.writeFileSync(path.join(dir, 'sprites', `sb-${String(s).padStart(2, '0')}.jpg`), 'x')
  fs.writeFileSync(path.join(dir, 'thumb.jpg'), 'x')
  writeRecord(path.join(dir, 'snapshot.json'), { id: vid, title: `Title ${i}`, duration: o.duration ?? 600, storyboard: SB, heatmap: null, lane: 'proven' })
  if (!o.noTranscript) writeRecord(path.join(dir, 'transcript.json'), { source: 'parakeet', segments: [{ start: 0, end: 4, text: `Secret words of video ${i}.` }, { start: 12.5, end: 20, text: 'Second sentence here.' }] })
  writeRecord(path.join(dir, 'measures.json'), { rubric_version: 2, fields: { heatmap_peaks: { value: [0.1, 0.5], v: 1 } } })
  return vid
}
const mkSet = (study, ids) => {
  fs.mkdirSync(study, { recursive: true })
  writeRecord(path.join(study, 'set.json'), { made_at: 'x', format: 'long', proven: ids.map((v) => ({ id: v })), trending: [], controls: [], short: null })
}
const setup = (t, n = 5) => {
  const base = tmp(t)
  const config = mkConfig(base)
  const root = path.join(base, 'video-x')
  fs.mkdirSync(path.join(root, 'hook'), { recursive: true })
  const ids = Array.from({ length: n }, (_, i) => mkVideo(config, i + 1))
  mkSet(path.join(root, 'refs'), ids)
  return { base, config, root, ids, deps: { imageSize: sizeOf, now: () => Date.parse('2026-12-17T00:00:00Z') } }
}
const briefsDir = (config, root) => path.join(sharedDir(config), 'briefs', studyKey({ root }))
const val = (value, evidence = ['t:1']) => ({ value, evidence })
const fullFields = (extra = {}) => ({
  format: val('race'), hook_family: val('stakes'), hook_stake_sec: val(12, ['t:12']), hook_first20: val('screen', ['p:0-1']), story_attempts: val(2),
  story_turn: val('setback'), peak_kinds: val(['fail', 'twist']), ending: val('win'), packaging_fit: val('yes'), style_face: val('no'),
  style_narration: val('voiceover'), style_edit: val('clean'), picture_main: val('screen', ['p:0-2']), ...extra,
})

const rubric = loadRubric()
const snapOf = (duration = 600, sheets = [...Array(13).fill(9), 3]) => ({ duration, storyboard: SB, sheets })
const check = (videos, o = {}) => checkAnswer({ coder: 'c1', videos }, { rubric, snapshots: o.snapshots ?? { [id(1)]: snapOf(), [id(2)]: snapOf() }, families: Object.keys(FAMILIES) })

// ---- checkAnswer

test('checkAnswer rejects a format outside the options', () => {
  const { good, bad } = check([{ id: id(1), fields: { format: val('vlog') } }])
  assert.equal(good.size, 0)
  assert.match(bad.join('\n'), /format/)
  assert.match(bad.join('\n'), /vlog/)
})

test('checkAnswer rejects t:9999 on a 600 s video and p:20-0 with 14 sheets', () => {
  assert.equal(check([{ id: id(1), fields: { format: val('race', ['t:9999']) } }]).good.size, 0)
  assert.equal(check([{ id: id(1), fields: { format: val('race', ['p:20-0']) } }]).good.size, 0)
  assert.equal(check([{ id: id(1), fields: { format: val('race', ['t:599.5', 'p:5-4']) } }]).good.size, 1)
  // the cropped last sheet on a video long enough to reach it
  assert.equal(check([{ id: id(1), fields: { format: val('race', ['p:13-2']) } }], { snapshots: { [id(1)]: snapOf(1300) } }).good.size, 1)
})

test('checkAnswer accepts unclear and null with no evidence, but not a plain value', () => {
  assert.equal(check([{ id: id(1), fields: { ending: { value: 'unclear', evidence: [] } } }]).good.size, 1)
  assert.equal(check([{ id: id(1), fields: { hook_stake_sec: { value: null, evidence: [] } } }]).good.size, 1)
  const r = check([{ id: id(1), fields: { ending: { value: 'win', evidence: [] } } }])
  assert.equal(r.good.size, 0)
  assert.match(r.bad.join('\n'), /evidence/)
})

test('checkAnswer: unknown field, deep field, unknown video, bad quote, bad hook family', () => {
  assert.match(check([{ id: id(1), fields: { colour: val('red') } }]).bad.join('\n'), /colour/)
  assert.match(check([{ id: id(1), fields: { style_music_under_talk: val('yes') } }]).bad.join('\n'), /style_music_under_talk/)
  assert.match(check([{ id: id(9), fields: { format: val('race') } }]).bad.join('\n'), /unknown video/)
  const long = { value: 'race', evidence: ['t:1'], quote: 'one two three four five six seven eight nine ten eleven twelve thirteen' }
  assert.match(check([{ id: id(1), fields: { format: long } }]).bad.join('\n'), /quote/)
  assert.equal(check([{ id: id(1), fields: { hook_family: val('nonsense') } }]).good.size, 0)
  assert.equal(check([{ id: id(1), fields: { hook_family: val('stakes') } }]).good.size, 1)
})

test('checkAnswer checks list options and a malformed evidence string by schema', () => {
  assert.equal(check([{ id: id(1), fields: { peak_kinds: val(['fail', 'cannot-tell']) } }]).good.size, 0)
  assert.equal(check([{ id: id(1), fields: { peak_kinds: val(['fail', 'unclear']) } }]).good.size, 1)
  assert.equal(check([{ id: id(1), fields: { format: val('race', ['x:1']) } }]).good.size, 0)
})

test('tileTime: cropped last sheet decides the time, a sheet past the end does not exist', () => {
  const s = snapOf(130, [...Array(13).fill(9), 3])
  assert.equal(tileTime(s, 0, 1), 10)
  assert.equal(tileTime(s, 13, 2), (13 * 9 + 2) * 10)
  assert.equal(tileTime(s, 13, 3), null)
  assert.equal(tileTime(s, 14, 0), null)
  // 117 + 2 tiles = 1190 s on a 130 s video: out
  assert.equal(check([{ id: id(1), fields: { format: val('race', ['p:13-2']) } }], { snapshots: { [id(1)]: s } }).good.size, 0)
})

test('shuffledOptions is stable per id and field, keeps unclear last', () => {
  const o = ['a', 'b', 'c', 'd', 'e', 'unclear']
  assert.deepEqual(shuffledOptions(o, 'x', 'f'), shuffledOptions(o, 'x', 'f'))
  assert.equal(shuffledOptions(o, 'x', 'f').at(-1), 'unclear')
  assert.deepEqual([...shuffledOptions(o, 'x', 'f')].sort(), [...o].sort())
  assert.notDeepEqual(shuffledOptions(o, 'x', 'f'), shuffledOptions(o, 'yy', 'f'))
})

// ---- codeRun

test('first run: briefs in the shared dir in batches of 5, none in refs/, transcript marks and peaks in them', async (t) => {
  const { config, root, ids, deps } = setup(t, 7)
  const r = await codeRun({ root, out: null, config, deps })
  assert.equal(r.state, 'briefs')
  const dir = briefsDir(config, root)
  assert.deepEqual(fs.readdirSync(dir).filter((f) => /^coder-\d+\.md$/.test(f)).sort(), ['coder-01.md', 'coder-02.md'])
  const b1 = fs.readFileSync(path.join(dir, 'coder-01.md'), 'utf8')
  assert.ok(b1.includes(ids[0]) && b1.includes(ids[4]) && !b1.includes(ids[5]))
  assert.match(b1, /\[t:0\] Secret words of video 1/)
  assert.match(b1, /\[t:12\.5\] Second sentence/)
  assert.match(b1, /coder-01\.answer\.json/)
  assert.match(b1, /duration: 600 s/)
  assert.match(b1, /sb-13\.jpg/)
  assert.match(b1, /3 tiles/)
  assert.match(b1, /thumb\.jpg/)
  assert.doesNotMatch(b1, /style_music_under_talk/)
  assert.match(b1, /hook_family/)
  assert.match(b1, /mystery/)
  assert.ok(fs.readFileSync(path.join(dir, 'coder-02.md'), 'utf8').includes(ids[5]))
  assert.equal(fs.existsSync(path.join(root, 'refs', 'coder-01.md')), false)
  assert.deepEqual(fs.readdirSync(path.join(root, 'refs')), ['set.json'])
})

test('a brief says what is missing and lists only the stale fields after a v bump', async (t) => {
  const { config, root, ids, deps } = setup(t, 2)
  fs.rmSync(path.join(libraryDir(config, ids[1]), 'transcript.json'))
  const fields = Object.fromEntries(rubric.fields.filter((f) => f.source === 'model').map((f) => [f.id, { value: 'unclear', evidence: [], v: f.v, coder: 'hand' }]))
  const codedFile = path.join(libraryDir(config, ids[0]), 'coded.json')
  fs.writeFileSync(codedFile, JSON.stringify({ schema_version: 1, rubric_version: 2, coded_at: 'x', fields: { ...fields, ending: { ...fields.ending, v: 0 } } }))
  const r = await codeRun({ root, out: null, config, deps })
  assert.equal(r.state, 'briefs')
  const b = fs.readFileSync(path.join(briefsDir(config, root), 'coder-01.md'), 'utf8')
  assert.match(b, /no transcript/)
  const mine = b.slice(b.indexOf(ids[0]), b.indexOf(ids[1]))
  assert.match(mine, /ending/)
  assert.doesNotMatch(mine, /packaging_fit/)
})

test('answers: good videos stored, a bad video listed for a redo, the rest stored', async (t) => {
  const { config, root, ids, deps } = setup(t, 5)
  await codeRun({ root, out: null, config, deps })
  const dir = briefsDir(config, root)
  const videos = ids.map((v, i) => ({ id: v, fields: fullFields(i === 2 ? { format: val('vlog') } : {}) }))
  fs.writeFileSync(path.join(dir, 'coder-01.answer.json'), JSON.stringify({ coder: 'sonnet-1', videos }))
  const r = await codeRun({ root, out: null, config, deps })
  assert.equal(r.state, 'briefs')
  assert.match(r.lines.join('\n'), new RegExp(`${ids[2]}.*format`))
  for (const [i, v] of ids.entries()) {
    const c = readRecord(path.join(libraryDir(config, v), 'coded.json'))
    if (i === 2) assert.equal(c, null)
    else {
      assert.equal(c.fields.format.value, 'race')
      assert.equal(c.fields.format.v, 1)
      assert.equal(c.fields.format.coder, 'sonnet-1')
      assert.equal(c.rubric_version, 2)
      assert.equal(c.schema_version, 1)
    }
  }
  // the redo brief holds only the rejected video
  const redo = fs.readFileSync(path.join(dir, 'coder-01.md'), 'utf8')
  assert.ok(redo.includes(ids[2]) && !redo.includes(ids[0]))
})

test('answers: tags file keeps rows for other ids and replaces set ids with from: refs', async (t) => {
  const { config, root, ids, deps } = setup(t, 1)
  const tags = path.join(root, 'hook', 'outlier-tags.json')
  fs.writeFileSync(tags, JSON.stringify([{ id: 'A', family: 'x' }, { id: ids[0], family: 'old' }]))
  await codeRun({ root, out: null, config, deps })
  fs.writeFileSync(path.join(briefsDir(config, root), 'coder-01.answer.json'), JSON.stringify({ coder: 'c', videos: [{ id: ids[0], fields: fullFields() }] }))
  const r = await codeRun({ root, out: null, config, deps })
  assert.equal(r.state, 'stored')
  assert.deepEqual(JSON.parse(fs.readFileSync(tags, 'utf8')), [{ id: 'A', family: 'x' }, { id: ids[0], family: 'stakes', from: 'refs' }])
})

test('answers: an unclear hook family writes no tag and keeps the old row', async (t) => {
  const { config, root, ids, deps } = setup(t, 1)
  const tags = path.join(root, 'hook', 'outlier-tags.json')
  fs.writeFileSync(tags, JSON.stringify([{ id: ids[0], family: 'old' }]))
  await codeRun({ root, out: null, config, deps })
  fs.writeFileSync(path.join(briefsDir(config, root), 'coder-01.answer.json'), JSON.stringify({ coder: 'c', videos: [{ id: ids[0], fields: fullFields({ hook_family: val('unclear', []) }) }] }))
  await codeRun({ root, out: null, config, deps })
  assert.deepEqual(JSON.parse(fs.readFileSync(tags, 'utf8')), [{ id: ids[0], family: 'old' }])
})

test('--out studies write no tags file', async (t) => {
  const base = tmp(t)
  const config = mkConfig(base)
  const out = path.join(base, 'study')
  const v = mkVideo(config, 1)
  mkSet(out, [v])
  const deps = { imageSize: sizeOf }
  await codeRun({ root: null, out, config, deps })
  const dir = path.join(sharedDir(config), 'briefs', studyKey({ root: null, out }))
  fs.writeFileSync(path.join(dir, 'coder-01.answer.json'), JSON.stringify({ coder: 'c', videos: [{ id: v, fields: fullFields() }] }))
  const r = await codeRun({ root: null, out, config, deps })
  assert.equal(r.state, 'stored')
  assert.ok(fs.existsSync(path.join(libraryDir(config, v), 'coded.json')))
})

test('hand-made coded.json with current v is not stale: nothing to brief', async (t) => {
  const { config, root, ids, deps } = setup(t, 1)
  const fields = Object.fromEntries(rubric.fields.filter((f) => f.source === 'model').map((f) => [f.id, { value: 'unclear', evidence: [], v: f.v, coder: `${runtimeName()}-sonnet-hand` }]))
  fs.writeFileSync(path.join(libraryDir(config, ids[0]), 'coded.json'), JSON.stringify({ schema_version: 1, rubric_version: 1, coded_at: 'x', fields }))
  const r = await codeRun({ root, out: null, config, deps })
  assert.equal(r.state, 'stored')
  assert.deepEqual(fs.readdirSync(briefsDir(config, root)).filter((f) => /^coder-\d/.test(f)), [])
})

test('spot check: 3 newest-coded proven videos get a shuffled coder-spot brief, the answer is paired in calibration.json', async (t) => {
  const { config, root, ids, deps } = setup(t, 4)
  const fields = (v) => Object.fromEntries(rubric.fields.filter((f) => f.source === 'model').map((f) => [f.id, { value: f.id === 'ending' ? 'win' : 'unclear', evidence: [], v: f.v, coder: 'hand' }]))
  ids.forEach((v, i) => fs.writeFileSync(path.join(libraryDir(config, v), 'coded.json'), JSON.stringify({ schema_version: 1, rubric_version: 2, coded_at: `2026-12-1${i}T00:00:00Z`, fields: fields(v) })))
  const r = await codeRun({ root, out: null, config, deps })
  assert.equal(r.state, 'stored')
  const spot = path.join(briefsDir(config, root), 'coder-spot.md')
  const text = fs.readFileSync(spot, 'utf8')
  assert.ok(text.includes(ids[3]) && text.includes(ids[2]) && text.includes(ids[1]) && !text.includes(ids[0]))
  assert.match(text, /coder-spot\.answer\.json/)
  const ans = ids.slice(1).map((v) => ({ id: v, fields: { ending: val('loss'), format: val('race') } }))
  fs.writeFileSync(path.join(briefsDir(config, root), 'coder-spot.answer.json'), JSON.stringify({ coder: 'fresh', videos: ans }))
  await codeRun({ root, out: null, config, deps })
  const cal = JSON.parse(fs.readFileSync(path.join(sharedDir(config), 'calibration.json'), 'utf8'))
  assert.equal(cal.spot.length, 3)
  assert.equal(cal.spot[0].fields.ending.same, false)
  assert.equal(cal.spot.every((r) => r.study === 'video-x'), true)
  // the study has its 3: no more spot briefs, however often it runs
  assert.equal(fs.existsSync(spot), false)
  await codeRun({ root, out: null, config, deps })
  assert.equal(fs.existsSync(spot), false)
})

test('spot check: study B gets its own 3 after 9 are already double-coded, and one study never gets more than 3', async (t) => {
  const { config, root, deps } = setup(t, 1)
  const calFile = path.join(sharedDir(config), 'calibration.json')
  fs.mkdirSync(path.dirname(calFile), { recursive: true })
  const prior = Array.from({ length: 9 }, (_, i) => ({ study: 'other', id: `old${String(i).padStart(8, '0')}`, coder: 'x', made_at: 'x', fields: {} }))
  fs.writeFileSync(calFile, JSON.stringify({ schema_version: 1, spot: prior }))
  const ids = Array.from({ length: 5 }, (_, i) => mkVideo(config, 50 + i))
  mkSet(path.join(root, 'refs'), ids)
  const fields = Object.fromEntries(rubric.fields.filter((f) => f.source === 'model').map((f) => [f.id, { value: 'unclear', evidence: [], v: f.v, coder: 'h' }]))
  ids.forEach((v, i) => fs.writeFileSync(path.join(libraryDir(config, v), 'coded.json'), JSON.stringify({ schema_version: 1, rubric_version: 2, coded_at: `2026-12-0${i + 1}T00:00:00Z`, fields })))
  await codeRun({ root, out: null, config, deps })
  const spot = path.join(briefsDir(config, root), 'coder-spot.md')
  const text = fs.readFileSync(spot, 'utf8')
  assert.equal(ids.filter((v) => text.includes(v)).length, 3)
  // the answer for two of them: the next run asks for exactly one more, never more than 3 in all
  const ans = ids.slice(2).filter((v) => text.includes(v)).slice(0, 2).map((v) => ({ id: v, fields: { ending: val('unclear', []) } }))
  fs.writeFileSync(path.join(briefsDir(config, root), 'coder-spot.answer.json'), JSON.stringify({ coder: 'f', videos: ans }))
  await codeRun({ root, out: null, config, deps })
  const again = fs.readFileSync(spot, 'utf8')
  assert.equal(ids.filter((v) => again.includes(v)).length, 1)
  const one = ids.find((v) => again.includes(v))
  fs.writeFileSync(path.join(briefsDir(config, root), 'coder-spot.answer.json'), JSON.stringify({ coder: 'f', videos: [{ id: one, fields: { ending: val('unclear', []) } }] }))
  await codeRun({ root, out: null, config, deps })
  assert.equal(fs.existsSync(spot), false)
  assert.equal(JSON.parse(fs.readFileSync(calFile, 'utf8')).spot.filter((r) => r.study === 'video-x').length, 3)
})

test('sheetTiles sorts sheet numbers numerically and reports a missing one', (t) => {
  const d = tmp(t)
  fs.mkdirSync(path.join(d, 'sprites'))
  for (const n of ['00', '01', '02', '11', '100']) fs.writeFileSync(path.join(d, 'sprites', `sb-${n}.jpg`), 'x')
  const r = sheetTiles(d, SB, () => null)
  assert.deepEqual(r.sheets.map((s) => path.basename(s.file)), ['sb-00.jpg', 'sb-01.jpg', 'sb-02.jpg', 'sb-11.jpg', 'sb-100.jpg'])
  assert.equal(r.gap, 3)
  fs.rmSync(path.join(d, 'sprites', 'sb-11.jpg'))
  fs.rmSync(path.join(d, 'sprites', 'sb-100.jpg'))
  assert.equal(sheetTiles(d, SB, () => null).gap, null)
})

test('a sheet gap or unknown sheet sizes reject a p: ref instead of accepting it', () => {
  const gap = { ...snapOf(), sheetGap: 5 }
  const r = check([{ id: id(1), fields: { format: val('race', ['p:0-1']) } }], { snapshots: { [id(1)]: gap } })
  assert.equal(r.good.size, 0)
  assert.match(r.bad.join('\n'), /sb-05 is missing/)
  const unknown = { duration: 600, storyboard: { ...SB, rows: undefined }, sheets: [null, null] }
  const r2 = check([{ id: id(1), fields: { format: val('race', ['p:1-1']) } }], { snapshots: { [id(1)]: unknown } })
  assert.equal(r2.good.size, 0)
  assert.match(r2.bad.join('\n'), /cannot be placed/)
  assert.equal(tileTime(unknown, 1, 1), null)
  assert.equal(check([{ id: id(1), fields: { format: val('race', ['t:5']) } }], { snapshots: { [id(1)]: unknown } }).good.size, 1)
})

// ---- calibration

test('calibrate: second-coder briefs go in _calibration; identical format and opposite ending marks ending weak', async (t) => {
  const { config, root, base, deps } = setup(t, 1)
  const pool = Array.from({ length: 6 }, (_, i) => mkVideo(config, 20 + i))
  const first = (i) => ({ format: 'race', ending: i % 2 ? 'win' : 'loss' })
  pool.forEach((v, i) => {
    const fields = Object.fromEntries(Object.entries(first(i)).map(([k, value]) => [k, { value, evidence: ['t:1'], v: 1, coder: 'hand' }]))
    fs.writeFileSync(path.join(libraryDir(config, v), 'coded.json'), JSON.stringify({ schema_version: 1, rubric_version: 1, coded_at: 'x', fields }))
  })
  const r = await codeRun({ root, out: null, config, calibrate: true, deps })
  assert.equal(r.state, 'briefs')
  const cdir = path.join(sharedDir(config), 'briefs', '_calibration')
  const files = fs.readdirSync(cdir).filter((f) => /^coder-\d+\.md$/.test(f)).sort()
  assert.deepEqual(files, ['coder-01.md', 'coder-02.md'])
  const text = fs.readFileSync(path.join(cdir, 'coder-01.md'), 'utf8')
  assert.match(text, /style_edit/)
  assert.doesNotMatch(text, /"win"|first coder/)
  assert.equal(fs.existsSync(path.join(sharedDir(config), 'calibration.json')), false)
  assert.equal(fs.readdirSync(base).includes('refs'), false)
  const answered = pool.map((v, i) => ({ id: v, fields: { format: val('race'), ending: val(i % 2 ? 'loss' : 'win') } }))
  fs.writeFileSync(path.join(cdir, 'coder-01.answer.json'), JSON.stringify({ coder: 'second', videos: answered.slice(0, 5) }))
  fs.writeFileSync(path.join(cdir, 'coder-02.answer.json'), JSON.stringify({ coder: 'second', videos: answered.slice(5) }))
  const r2 = await codeRun({ root, out: null, config, calibrate: true, deps })
  assert.equal(r2.state, 'stored')
  const cal = JSON.parse(fs.readFileSync(path.join(sharedDir(config), 'calibration.json'), 'utf8'))
  assert.equal(cal.fields.format.kappa, 1)
  assert.equal(cal.fields.format.weak, false)
  assert.equal(cal.fields.ending.weak, true)
  assert.equal(cal.fields.ending.n, 6)
  assert.equal(cal.fields.ending.agreement, 0)
  assert.ok(cal.made_at)
  assert.equal(cal.fields.story_turn, undefined)
})

test('calibrate: a pooled video whose snapshot is gone is skipped, not a crash', async (t) => {
  const { config, root, deps } = setup(t, 1)
  const a = mkVideo(config, 30)
  const b = mkVideo(config, 31)
  for (const v of [a, b]) fs.writeFileSync(path.join(libraryDir(config, v), 'coded.json'), JSON.stringify({ schema_version: 1, fields: { format: { value: 'race', evidence: [], v: 1, coder: 'h' } } }))
  await codeRun({ root, out: null, config, calibrate: true, deps })
  fs.rmSync(path.join(libraryDir(config, b), 'snapshot.json'))
  fs.writeFileSync(path.join(briefsDir(config, root), '..', '_calibration', 'coder-01.answer.json'), JSON.stringify({ coder: 's', videos: [{ id: a, fields: { format: val('race') } }] }))
  const r = await codeRun({ root, out: null, config, calibrate: true, deps })
  assert.equal(r.state, 'stored')
})

test('calibrate: two partial runs add up, nothing earlier is overwritten, briefs are not rewritten while some are unanswered', async (t) => {
  const { config, root, deps } = setup(t, 1)
  const pool = Array.from({ length: 6 }, (_, i) => mkVideo(config, 60 + i))
  pool.forEach((v, i) => {
    const fields = { format: { value: 'race', evidence: ['t:1'], v: 1, coder: 'hand' }, ending: { value: i % 2 ? 'win' : 'loss', evidence: ['t:1'], v: 1, coder: 'hand' } }
    fs.writeFileSync(path.join(libraryDir(config, v), 'coded.json'), JSON.stringify({ schema_version: 1, rubric_version: 1, coded_at: 'x', fields }))
  })
  await codeRun({ root, out: null, config, calibrate: true, deps })
  const cdir = path.join(sharedDir(config), 'briefs', '_calibration')
  const brief2 = path.join(cdir, 'coder-02.md')
  const before = fs.readFileSync(brief2, 'utf8')
  const answer = (v, i) => ({ id: v, fields: { format: val('race'), ending: val(i % 2 ? 'win' : 'loss') } })
  fs.writeFileSync(path.join(cdir, 'coder-01.answer.json'), JSON.stringify({ coder: 's', videos: pool.slice(0, 5).map(answer) }))
  const r1 = await codeRun({ root, out: null, config, calibrate: true, deps })
  assert.equal(r1.state, 'stored')
  const calFile = path.join(sharedDir(config), 'calibration.json')
  assert.equal(JSON.parse(fs.readFileSync(calFile, 'utf8')).fields.ending.n, 5)
  // a run with batch 2 still unanswered rewrites no brief
  const r2 = await codeRun({ root, out: null, config, calibrate: true, deps })
  assert.equal(r2.state, 'briefs')
  assert.match(r2.lines.join('\n'), /1 of 2 batches answered/)
  assert.equal(fs.readFileSync(brief2, 'utf8'), before)
  // the second batch disagrees on ending; the totals cover all 6 videos
  fs.writeFileSync(path.join(cdir, 'coder-02.answer.json'), JSON.stringify({ coder: 's', videos: [{ id: pool[5], fields: { format: val('race'), ending: val('loss') } }] }))
  const r3 = await codeRun({ root, out: null, config, calibrate: true, deps })
  assert.equal(r3.state, 'stored')
  const cal = JSON.parse(fs.readFileSync(calFile, 'utf8'))
  assert.equal(cal.fields.ending.n, 6)
  assert.equal(cal.fields.format.n, 6)
  assert.equal(Object.keys(cal.pairs).length, 6)
  assert.deepEqual(cal.pairs[pool[0]].ending, { a: 'loss', b: 'loss' })
})

test('hook families: an empty channel list falls back to the defaults, a full one is kept', () => {
  const defaults = hookFamilies(null)
  assert.ok(defaults.length > 0)
  assert.deepEqual(hookFamilies({ hook: { families: {} } }), defaults)
  assert.deepEqual(hookFamilies({ hook: { families: { mine: {} } } }), ['mine'])
})

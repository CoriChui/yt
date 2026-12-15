import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { DEFAULT_PATTERN, fcpxmlFiles, newestFcpxmlFiles, findClipFolders, formatPlan, isRaw, listOf, parseInventory, planPrune, prefixOf, unusedClipFolders } from '../lib/prune.mjs'
import { luaValue, runTask } from '../lib/resolve-task.mjs'
import { longNameOf, main, parseArgs, shortNamesOf } from '../prune-resolve.mjs'

const T = (uid, name, clips) => `timeline=${uid}\t${name}\t${clips.join(',')}`
const C = (uid, type, file, name = uid) => `clip=${uid}\t${type}\t${file}\t${name}`
const inventory = (rows) => ['project=demo', 'current=t4', ...rows, 'done=yes'].join('\n')
const ROWS = [
  T('t1', 'Ep 2026-11-01 10:00', ['a']),
  T('t2', 'Ep 2026-11-02 10:00', ['a', 'b']),
  T('t3', 'Ep 2026-11-03 10:00', ['c']),
  T('t4', 'Ep 2026-11-04 10:00', ['d']),
  T('t5', 'Hand made', ['e']),
  C('a', 'Video', '/m/a.mp4'),
  C('b', 'Video', '/m/b.mp4'),
  C('c', 'Video', '/m/c.mp4'),
  C('d', 'Video', '/m/d.mp4'),
  C('e', 'Video', '/m/e.mp4'),
  C('f', 'Video', '/m/f.mp4'),
  C('g', 'Video', '/video/raw/g.mp4'),
  C('h', 'Generator', ''),
  C('tl', 'Timeline', ''),
]
const opts = { keepNewest: 2, rawDirs: ['raw', 'casts'], root: '/video', project: 'demo' }

test('parseInventory reads the key=value and tab rows', () => {
  const inv = parseInventory(inventory(ROWS))
  assert.equal(inv.project, 'demo')
  assert.equal(inv.current, 't4')
  assert.equal(inv.timelines.length, 5)
  assert.deepEqual(inv.timelines[1].clips, ['a', 'b'])
  assert.equal(inv.clips[1].file, '/m/b.mp4')
  assert.ok(inv.done)
})

test('the newest N stay, older ones go, and a hand-made timeline is never a candidate', () => {
  const plan = planPrune(parseInventory(inventory(ROWS)), opts)
  assert.deepEqual(plan.keep.map((t) => t.uid), ['t4', 't3'])
  assert.deepEqual(plan.drop.map((t) => t.uid), ['t2', 't1'])
  assert.equal(plan.otherKept, 1)
})

test('the open timeline stays even when it is old', () => {
  const inv = parseInventory(inventory(ROWS).replace('current=t4', 'current=t1'))
  const plan = planPrune(inv, opts)
  assert.deepEqual(plan.keep.map((t) => t.uid).sort(), ['t1', 't3', 't4'])
  assert.deepEqual(plan.drop.map((t) => t.uid), ['t2'])
})

test('clips: only those no kept or other timeline uses, never raw, never file-less, never Timeline rows', () => {
  const plan = planPrune(parseInventory(inventory(ROWS)), opts)
  // a, b used only by dropped timelines; f used by nothing; c, d, e stay; g is raw; h has no path
  assert.deepEqual(plan.dropClips.map((c) => c.uid).sort(), ['a', 'b', 'f'])
  assert.deepEqual(plan.rawKept.map((c) => c.uid), ['g'])
  assert.deepEqual(plan.noPathKept.map((c) => c.uid), ['h'])
  assert.equal(plan.clipsTotal, 8)
})

test('a clip used by a kept timeline stays even if a dropped one also uses it', () => {
  const inv = parseInventory(inventory([T('t1', 'Ep 2026-11-01 10:00', ['a']), T('t2', 'Ep 2026-11-02 10:00', ['a']), T('t4', 'Ep 2026-11-04 10:00', []), C('a', 'Video', '/m/a.mp4')]))
  const plan = planPrune(inv, { ...opts, keepNewest: 2 })
  assert.deepEqual(plan.drop.map((t) => t.uid), ['t1'])
  assert.equal(plan.dropClips.length, 0)
})

test('isRaw: under a raw folder of the video, or in a folder of that name', () => {
  assert.ok(isRaw('/video/raw/x.mp4', ['raw'], '/video'))
  assert.ok(isRaw('/elsewhere/casts/x.mp4', ['casts'], '/video'))
  assert.ok(isRaw('/abs/rec/x.mp4', ['/abs/rec'], '/video'))
  assert.ok(!isRaw('/video/render/x.mp4', ['raw', 'casts'], '/video'))
  assert.ok(!isRaw('/video/rawish/x.mp4', ['raw'], '/video'))
  assert.ok(!isRaw('', ['raw'], '/video'))
})

test('problems: another project open, an empty project, a Resolve error', () => {
  assert.match(planPrune(parseInventory(inventory(ROWS)), { ...opts, project: 'other' }).problems[0], /open, but.*"other".*Nothing was changed/)
  assert.match(planPrune(parseInventory('project=demo\ndone=yes'), opts).problems[0], /no timelines/)
  assert.match(planPrune(parseInventory('error=boom\ndone=yes'), opts).problems[0], /boom/)
  assert.match(formatPlan(planPrune(parseInventory('error=boom'), opts)).join('\n'), /problem: Resolve said: boom/)
})

test('the plan text marks drop rows and says a dry run changed nothing', () => {
  const plan = planPrune(parseInventory(inventory(ROWS)), opts)
  const text = formatPlan(plan).join('\n')
  assert.match(text, /drop  Ep 2026-11-01 10:00/)
  assert.match(text, /Dry run: nothing changed/)
  assert.match(formatPlan(plan, { apply: true }).join('\n'), /never deleted/)
})

test('luaValue writes strings, numbers, lists and tables', () => {
  assert.equal(luaValue({ mode: 'apply', n: 2, ok: true, ids: ['a"b'], none: null }), '{ mode = "apply", n = 2, ok = true, ids = { "a\\"b" }, none = nil }')
})

test('parseArgs: --keep needs a whole number', () => {
  assert.deepEqual(parseArgs([], 3), { keep: 3, apply: false, deleteFolders: false })
  assert.deepEqual(parseArgs(['--keep', '5', '--apply'], 3), { keep: 5, apply: true, deleteFolders: false })
  assert.equal(parseArgs(['--delete-old-clip-folders'], 3).deleteFolders, true)
  assert.throws(() => parseArgs(['--keep', '0'], 3), /1 or more/)
})

// A fake Resolve: answers the inventory, and records the apply spec.
function fakeFlow(apply) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-'))
  const config = { slug: 'demo', paths: { outputBase: out, raw: ['raw'] }, resolve: { scriptName: 'yt_import', project: null, prune: { keepNewest: 2 } } }
  const files = {}
  let mtime = 0
  let report = ''
  const calls = []
  const deps = {
    running: () => true, accessible: () => true,
    click: () => { const spec = files[path.join(out, 'next-prune.lua')]; calls.push(spec); report = /mode = "inventory"/.test(spec) ? inventory(ROWS) : 'deleted_timelines=2 of 2 true\napplied=yes\ndone=yes'; mtime += 1; return { exitCode: null } },
    sleep: async () => {}, now: () => 0,
    reportMtime: () => mtime, readReport: () => report,
    write: (f, t) => { files[f] = t }, remove: (f) => { delete files[f] },
  }
  const lines = []
  return { config, deps, lines, calls, files, run: () => main(apply ? ['--apply'] : [], { root: '/video', config, deps, log: (l) => lines.push(l) }) }
}

test('dry run asks Resolve once, reads only, and never sends a delete', async () => {
  const f = fakeFlow(false)
  assert.equal(await f.run(), 0)
  assert.equal(f.calls.length, 1)
  assert.match(f.calls[0], /mode = "inventory"/)
  assert.ok(!f.calls.some((c) => /mode = "apply"/.test(c)))
  assert.match(f.lines.join('\n'), /dry run/)
  assert.deepEqual(f.files, {}, 'the task file is removed')
})

test('--apply sends the exact ids the plan showed', async () => {
  const f = fakeFlow(true)
  assert.equal(await f.run(), 0)
  assert.equal(f.calls.length, 2)
  assert.match(f.calls[1], /mode = "apply"/)
  assert.match(f.calls[1], /timelines = \{ "t2", "t1" \}/)
  assert.match(f.calls[1], /clips = \{ "a", "b", "f" \}/)
  assert.ok(!/"g"/.test(f.calls[1]), 'a raw clip is never sent')
  assert.match(f.lines.join('\n'), /applied=yes/)
})

test('runTask says why when Resolve is not running', async () => {
  const r = await runTask({ task: 'prune', luaFile: 'prune.lua', spec: {}, config: { paths: { outputBase: '/x' }, resolve: { scriptName: 'yt_import' } } }, { running: () => false })
  assert.equal(r.ok, false)
  assert.match(r.why, /not running/)
})

test('the Lua scripts name the spec token and the waiting task files', () => {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'resolve')
  const prune = fs.readFileSync(path.join(dir, 'prune.lua'), 'utf8')
  assert.match(prune, /local spec = SPEC/)
  assert.match(prune, /DeleteTimelines/)
  const imp = fs.readFileSync(path.join(dir, 'yt_import.lua'), 'utf8')
  assert.match(imp, /next-prune\.lua/)
})

test('prune.lua compiles', { skip: spawnSync('which', ['luajit']).status !== 0 && 'no luajit' }, () => {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'resolve')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-lua-'))
  fs.writeFileSync(path.join(tmp, 'p.lua'), fs.readFileSync(path.join(dir, 'prune.lua'), 'utf8').replace('local spec = SPEC', 'local spec = {}'))
  assert.equal(spawnSync('luajit', ['-b', path.join(tmp, 'p.lua'), path.join(tmp, 'p.bc')]).status, 0)
})

test('the Resolve and text view how-tos name their commands and read like a person wrote them', async () => {
  const { FOUNDATION_ROOT } = await import('../../core/lib/foundation.mjs')
  const { findBannedWord, findEmDashes } = await import('../../core/lib/text-rules.mjs')
  const read = (f) => fs.readFileSync(path.join(FOUNDATION_ROOT, 'docs', 'how-to', f), 'utf8')
  const resolveDoc = read('import-into-resolve.md')
  for (const c of ['yt cut prune-resolve', '--apply', 'resolve.pinnedVersion', 'yt doctor --resolve-smoke', 'resolve.prune.keepNewest']) assert.ok(resolveDoc.includes(c), c)
  const textDoc = read('read-a-cut-as-text.md')
  for (const c of ['cut-qa.txt', 'yt storyboard --built', 'storyboard.sheetBeats']) assert.ok(textDoc.includes(c), c)
  for (const d of [resolveDoc, textDoc]) {
    assert.deepEqual(findEmDashes(d), [])
    assert.deepEqual(findBannedWord(d), [])
  }
})

const tl = (uid, name, clips = []) => ({ uid, name, clips })

test('three Short builds do not push the long video timelines out', () => {
  const inv = { project: 'p', current: null, clips: [], timelines: [
    tl('l1', 'NES 2026-11-10 10:00'), tl('l2', 'NES 2026-11-11 10:00'), tl('l3', 'NES 2026-11-12 10:00'), tl('l4', 'NES 2026-11-09 10:00'),
    tl('a1', 'NES short fast-fail 2026-11-16 10:00'), tl('a2', 'NES short fast-fail 2026-11-16 11:00'),
    tl('b1', 'NES short sprite 2026-11-16 12:00'), tl('c1', 'NES short demo 2026-11-16 13:00'),
  ] }
  const plan = planPrune(inv, { keepNewest: 3, shortNames: ['fast-fail', 'sprite', 'demo'] })
  assert.deepEqual(plan.keep.map(x => x.uid).sort(), ['a1', 'a2', 'b1', 'c1', 'l1', 'l2', 'l3'])
  assert.deepEqual(plan.drop.map(x => x.uid), ['l4'])
})

test('per list: the newest N of one Short stay and its older ones go', () => {
  const inv = { project: 'p', current: null, clips: [], timelines: [
    tl('l1', 'NES 2026-11-10 10:00'),
    tl('d1', 'NES short demo 2026-11-16 10:00'), tl('d2', 'NES short demo 2026-11-16 11:00'), tl('d3', 'NES short demo 2026-11-16 12:00'), tl('d4', 'NES short demo 2026-11-16 13:00'),
  ] }
  const plan = planPrune(inv, { keepNewest: 2, shortNames: ['demo'] })
  assert.deepEqual(plan.keep.map(x => x.uid).sort(), ['d3', 'd4', 'l1'])
  assert.deepEqual(plan.drop.map(x => x.uid).sort(), ['d1', 'd2'])
})

test('a long cut whose name has the word short in it is still the main list', () => {
  assert.equal(listOf('My short film 2026-11-16 10:00', { shortNames: ['demo'] }), 'My short film')
  assert.equal(listOf('NES short demo 2026-11-16 10:00', { shortNames: ['demo'] }), 'short:demo')
  assert.equal(listOf('NES short demo 2026-11-16 10:00', {}), 'NES short demo')
})

test('the plan names the list of each row only when it holds more than one', () => {
  const inv = { project: 'p', current: null, clips: [], timelines: [tl('l1', 'NES 2026-11-10 10:00'), tl('l2', 'NES 2026-11-09 10:00'), tl('d1', 'NES short demo 2026-11-16 10:00')] }
  const two = formatPlan(planPrune(inv, { keepNewest: 1, longName: 'NES', shortNames: ['demo'] })).join('\n')
  assert.match(two, /keep  NES 2026-11-10 10:00  \[main\]/)
  assert.match(two, /keep  NES short demo 2026-11-16 10:00  \[short:demo\]/)
  assert.match(two, /drop  NES 2026-11-09 10:00  \[main\]/)
  const one = formatPlan(planPrune(inv, { keepNewest: 1 })).join('\n')
  assert.doesNotMatch(one, /\[main\]/)
})

test('the Short names are the folders under shorts/ that hold a cut.json', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-shorts-'))
  assert.deepEqual(shortNamesOf(root), [])
  for (const n of ['demo', 'fast-fail']) {
    fs.mkdirSync(path.join(root, 'shorts', n), { recursive: true })
    fs.writeFileSync(path.join(root, 'shorts', n, 'cut.json'), '{}')
  }
  fs.mkdirSync(path.join(root, 'shorts', 'empty'))
  assert.deepEqual(shortNamesOf(root).sort(), ['demo', 'fast-fail'])
})

test('a Short whose folder is gone still counts as its own list by the timeline name', () => {
  const inv = { project: 'p', current: null, clips: [], timelines: [
    tl('l1', 'NES 2026-11-10 10:00'), tl('l2', 'NES 2026-11-11 10:00'), tl('l3', 'NES 2026-11-12 10:00'),
    tl('d1', 'NES short demo 2026-11-16 10:00'), tl('d2', 'NES short demo 2026-11-16 11:00'),
  ] }
  const plan = planPrune(inv, { keepNewest: 3, longName: 'NES', shortNames: [] })
  assert.deepEqual(plan.drop.map(x => x.uid), [])
  assert.equal(listOf('NES short demo 2026-11-16 10:00', { longName: 'NES' }), 'short:demo')
  assert.equal(listOf('My short film 2026-11-16 10:00', { longName: 'My short film' }), 'main')
  assert.equal(listOf('Other short demo 2026-11-16 10:00', { longName: 'NES' }), 'Other short demo')
})

test('prune reads the long cut name from the video folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-long-'))
  assert.equal(longNameOf(root), null)
  fs.writeFileSync(path.join(root, 'cut.json'), JSON.stringify({ name: 'NES', beats: [] }))
  assert.equal(longNameOf(root), 'NES')
})

test('a timeline Resolve renamed on import (seconds added to the stamp) is still a prune candidate in its own list', () => {
  const re = new RegExp(DEFAULT_PATTERN)
  assert.ok(re.test('Cut 2026-11-23 14:05:37'))
  assert.ok(re.test('Cut draft 2026-11-23 14:05'))
  assert.ok(!re.test('Cut 2026-11-23 14:05 by hand'))
  assert.equal(listOf('Long short fast-fail 2026-11-23 14:05:37', { longName: 'Long' }), 'short:fast-fail')
  assert.equal(listOf('Long short fast-fail draft 2026-11-23 14:05', { longName: 'Long' }), 'short:fast-fail')
})

test('prefixOf drops the stamp and a draft', () => {
  assert.equal(prefixOf('booth-retime-pvc 2026-12-03 22:10'), 'booth-retime-pvc')
  assert.equal(prefixOf('Ep draft 2026-12-03 22:10:05-2'), 'Ep')
})

test('keep 1 counts per name prefix: a preview never costs the cut its newest timeline', () => {
  const inv = { project: 'p', current: null, clips: [], timelines: [
    tl('c1', 'booth-retime-pvc 2026-12-03 21:00'), tl('c2', 'booth-retime-pvc 2026-12-03 22:00'),
    tl('p1', 'booth-retime-pvp 2026-12-03 20:00'), tl('p2', 'booth-retime-pvp draft 2026-12-03 20:30'),
  ] }
  const plan = planPrune(inv, { keepNewest: 1 })
  assert.deepEqual(plan.keep.map((x) => x.uid).sort(), ['c2', 'p2'])
  assert.deepEqual(plan.drop.map((x) => x.uid).sort(), ['c1', 'p1'])
  assert.equal(plan.lists, 2)
})

test('clip folders no kept timeline uses are listed, and are found by their name', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-folders-'))
  const a = path.join(dir, 'build', 'clips-1203-2100')
  const b = path.join(dir, 'build', 'clips-1203-2200')
  fs.mkdirSync(a, { recursive: true })
  fs.mkdirSync(b, { recursive: true })
  fs.mkdirSync(path.join(dir, 'build', 'clips'), { recursive: true })
  assert.deepEqual(findClipFolders([dir]), [a, b])
  const inv = { project: 'p', current: null, timelines: [tl('c1', 'X 2026-12-03 21:00', ['u1']), tl('c2', 'X 2026-12-03 22:00', ['u2'])], clips: [
    { uid: 'u1', type: 'Video', file: path.join(a, 'voice-1.wav'), name: 'v1' }, { uid: 'u2', type: 'Video', file: path.join(b, 'voice-2.wav'), name: 'v2' },
  ] }
  const plan = planPrune(inv, { keepNewest: 1 })
  assert.deepEqual(unusedClipFolders(inv, plan, findClipFolders([dir])), [a])
  assert.match(formatPlan({ ...plan, oldFolders: [a] }).join('\n'), /1 old per-build clip folder\(s\).*\n.*clips-1203-2100/)
})

// A lane-2 overlay the inventory missed (connected clip): the newest fcpxml still uses its file, so it is never dropped.
test('a clip whose file the newest fcpxml uses is never dropped, even if no timeline lists it', () => {
  const rows = [T('t1', 'Ep 2026-11-01 10:00', ['a']), T('t4', 'Ep 2026-11-04 10:00', ['a']), C('a', 'Video', '/m/a.mp4'), C('hud', 'Video', '/m/hud dogs_f1.mov')]
  const inv = parseInventory(inventory(rows))
  assert.deepEqual(planPrune(inv, opts).dropClips.map((c) => c.uid), ['hud'])
  const plan = planPrune(inv, { ...opts, protectedFiles: ['/m/hud dogs_f1.mov'] })
  assert.deepEqual(plan.dropClips, [])
  assert.deepEqual(plan.fcpxmlKept.map((c) => c.uid), ['hud'])
  assert.match(formatPlan(plan).join('\n'), /newest build's fcpxml uses/)
})

test('fcpxmlFiles reads every src, lane 2 overlays included, and newestFcpxmlFiles picks the newest file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fcp-'))
  const xml = (f) => `<fcpxml><resources><asset id="r1"><media-rep kind="original-media" src="file://${f}"/></asset></resources><spine><asset-clip ref="r1"><asset-clip lane="2" ref="r1"/></asset-clip></spine></fcpxml>`
  assert.deepEqual(fcpxmlFiles(xml('/m/hud%20dogs_f1.mov')), ['/m/hud dogs_f1.mov'])
  fs.writeFileSync(path.join(dir, 'old.fcpxml'), xml('/m/old.mov'))
  fs.utimesSync(path.join(dir, 'old.fcpxml'), 1, 1)
  fs.writeFileSync(path.join(dir, 'cut.fcpxml'), xml('/m/new.mov'))
  assert.deepEqual(newestFcpxmlFiles([dir, null, '/nonexistent']), ['/m/new.mov'])
})

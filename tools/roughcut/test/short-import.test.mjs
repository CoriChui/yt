import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { listConfig } from '../../core/lib/short.mjs'
import { importStep } from '../build.mjs'
import { timelineNameFor } from '../build-timeline.mjs'
import { ONCE_IMPORT, importFile } from '../lib/resolve.mjs'
import { cutStampOf } from '../lib/stamp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const yt = path.join(here, '..', '..', 'yt', 'yt.mjs')
const has = (cmd) => spawnSync(cmd, ['-version']).status === 0
const OLD_SCRIPT = 'local nextImport = "/x/next-import.lua"'
const NEW_SCRIPT = `${OLD_SCRIPT}\nlocal once = dir .. "/next-import-once.lua"`

// A video folder with a long cut and a Short, and next-import.lua holding the long video's import.
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-short-import-')))
  const base = path.join(dir, 'Movies')
  fs.mkdirSync(base)
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'tiny', title: 'Tiny', pitch: { id: 'p' }, paths: { outputBase: base } }))
  const clip = path.join(dir, 'clip.mp4')
  fs.writeFileSync(path.join(dir, 'cut.json'), JSON.stringify({ name: 'Tiny cut', fps: 30, width: 320, height: 180, media: { A: clip }, beats: [{ label: 'Hook', src: 'A', in: 0, dur: 2 }] }))
  fs.mkdirSync(path.join(dir, 'shorts', 'demo'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'shorts/demo/cut.json'), JSON.stringify({ name: 'Demo', fps: 30, width: 1080, height: 1920, media: { A: clip }, beats: [{ label: 'Hook', src: 'A', in: 0, dur: 2 }] }))
  fs.writeFileSync(path.join(base, 'next-import.lua'), 'LONG')
  const long = loadConfig(dir).config
  return { dir, base, long, next: path.join(base, 'next-import.lua'), once: path.join(base, ONCE_IMPORT) }
}

// What the timeline step would have written for this list: a hand-off naming its FCPXML and its stamp.
function mine(f, file, config) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  return importFile({ fcpxml: path.join(config.paths.output, 'x.fcpxml'), timelineName: 'T', project: 'tiny', markers: [], report: path.join(config.paths.output, 'resolve-report.txt'), cutHash: cutStampOf({ raw, file, root: f.dir }) })
}

function shortCase(f) {
  const file = path.join(f.dir, 'shorts/demo/cut.json')
  const config = listConfig(f.long, { root: f.dir, file })
  return { file, config, mineText: mine(f, file, config), log: path.join(f.dir, 'resolve.log') }
}

test('a Short timeline is named after the long cut, the Short and the build time', () => {
  const now = new Date(2026, 10, 16, 14, 5)
  const config = { short: { name: 'fast-fail', longCut: '/v/cut.json' } }
  assert.equal(timelineNameFor({ cut: { name: 'Fast fail' }, config, now, readLong: () => ({ name: 'NES rebuild' }) }), 'NES rebuild short fast-fail 2026-11-16 14:05')
  assert.equal(timelineNameFor({ cut: { name: 'Fast fail' }, config, now, readLong: () => { throw new Error('gone') } }), 'Fast fail short fast-fail 2026-11-16 14:05')
  assert.equal(timelineNameFor({ cut: { name: 'NES rebuild' }, config: {}, now }), 'NES rebuild 2026-11-16 14:05')
})

test('a draft timeline has the word draft before its stamp, long cut and Short alike', () => {
  const now = new Date(2026, 10, 16, 14, 5)
  assert.equal(timelineNameFor({ cut: { name: 'NES rebuild' }, config: {}, now, draft: true }), 'NES rebuild draft 2026-11-16 14:05')
  const config = { short: { name: 'fast-fail', longCut: '/v/cut.json' } }
  assert.equal(timelineNameFor({ cut: { name: 'Fast fail' }, config, now, draft: true, readLong: () => ({ name: 'NES rebuild' }) }), 'NES rebuild short fast-fail draft 2026-11-16 14:05')
})

test('an import with an older installed Resolve script still runs, with a note to reinstall', async () => {
  const f = folder()
  const file = path.join(f.dir, 'cut.json')
  const r = await importStep({ root: f.dir, file, config: f.long, mineText: mine(f, file, f.long), log: path.join(f.dir, 'resolve.log') }, { run: async () => ({ ok: true, output: 'ok', notes: [] }), machineFor: () => ({}), installed: () => f.next, scriptText: () => NEW_SCRIPT })
  assert.equal(r.ok, true, r.output)
  assert.ok(r.notes.some((n) => /the installed Resolve script is older than the foundation's copy: run yt cut install-resolve, then restart Resolve once/.test(n)), r.notes.join('\n'))
})

test('a Short import clicks through the once file and never writes next-import.lua', async () => {
  const f = folder()
  const s = shortCase(f)
  let seen = null
  const run = async (spec) => {
    seen = { once: fs.existsSync(f.once) ? fs.readFileSync(f.once, 'utf8') : null, size: spec.size }
    return { ok: true, output: 'ok' }
  }
  const r = await importStep({ root: f.dir, ...s }, { run, machineFor: () => ({}), installed: () => f.next, scriptText: () => NEW_SCRIPT })
  assert.equal(r.ok, true, r.output)
  assert.equal(seen.once, s.mineText)
  assert.deepEqual(seen.size, { width: 1080, height: 1920 })
  assert.ok(!fs.existsSync(f.once))
  assert.equal(fs.readFileSync(f.next, 'utf8'), 'LONG')
})

test('a failed Short click leaves no once file behind and the long import untouched', async () => {
  for (const run of [async () => ({ ok: false, output: 'not running' }), async () => { throw new Error('boom') }]) {
    const f = folder()
    const s = shortCase(f)
    let r = null
    try { r = await importStep({ root: f.dir, ...s }, { run, machineFor: () => ({}), installed: () => f.next, scriptText: () => NEW_SCRIPT }) } catch { /* the throw case */ }
    if (r) assert.equal(r.ok, false)
    assert.ok(!fs.existsSync(f.once))
    assert.equal(fs.readFileSync(f.next, 'utf8'), 'LONG')
  }
})

test('an installed menu script that predates the once file refuses a Short import and writes nothing', async () => {
  for (const scriptText of [() => OLD_SCRIPT, () => null]) {
    const f = folder()
    const s = shortCase(f)
    let ran = false
    const r = await importStep({ root: f.dir, ...s }, { run: async () => { ran = true; return { ok: true, output: '' } }, machineFor: () => ({}), installed: () => f.next, scriptText })
    assert.equal(r.ok, false)
    assert.match(r.output, /the installed Resolve script cannot import a Short yet: run yt cut install-resolve, then restart Resolve once/)
    assert.equal(ran, false)
    assert.ok(!fs.existsSync(f.once))
    assert.equal(fs.readFileSync(f.next, 'utf8'), 'LONG')
  }
})

test('a long-video import removes a leftover once file before its click', async () => {
  const f = folder()
  const file = path.join(f.dir, 'cut.json')
  fs.writeFileSync(f.once, 'STALE')
  let onceAtClick = null
  const run = async () => { onceAtClick = fs.existsSync(f.once); return { ok: true, output: 'ok' } }
  const r = await importStep({ root: f.dir, file, config: f.long, mineText: mine(f, file, f.long), log: path.join(f.dir, 'resolve.log') }, { run, machineFor: () => ({}), installed: () => f.next, scriptText: () => NEW_SCRIPT })
  assert.equal(r.ok, true, r.output)
  assert.equal(onceAtClick, false)
  assert.ok(!fs.existsSync(f.once))
})

test('options and test cuts are still refused, as before', async () => {
  const f = folder()
  const file = path.join(f.dir, 'options.json')
  fs.copyFileSync(path.join(f.dir, 'cut.json'), file)
  const r = await importStep({ root: f.dir, file, config: f.long, mineText: mine(f, file, f.long), log: path.join(f.dir, 'resolve.log') }, { run: async () => ({ ok: true, output: '' }), machineFor: () => ({}), installed: () => f.next, scriptText: () => NEW_SCRIPT })
  assert.equal(r.ok, false)
  assert.match(r.output, /options\.json is not the main cut \(cut\.json\), so it is not imported by the build; its import file is next-import-options\.lua, copy it over next-import\.lua to import it on purpose/)
})

test('a Short build writes its own last-timeline.json and leaves the long record alone', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 120000 }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-short-tl-')))
  const base = path.join(dir, 'Movies')
  const clip = path.join(dir, 'clip.mp4')
  const ff = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip])
  assert.equal(ff.status, 0, String(ff.stderr))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'tiny', title: 'Tiny', pitch: { id: 'p' }, paths: { outputBase: base } }))
  fs.writeFileSync(path.join(dir, 'cut.json'), JSON.stringify({ name: 'Tiny cut', fps: 30, width: 320, height: 180, media: { A: clip }, beats: [{ label: 'Hook', src: 'A', in: 0, dur: 2 }, { label: 'Win', src: 'A', in: 2, dur: 2 }] }))
  fs.mkdirSync(path.join(dir, 'shorts', 'demo'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'shorts/demo/cut.json'), JSON.stringify({ name: 'Demo', fps: 30, width: 1080, height: 1920, media: { A: clip }, beats: [{ label: 'Hook', src: 'A', in: 0, dur: 2 }] }))
  const cut = (...a) => spawnSync(process.execPath, [yt, 'cut', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  let r = cut('timeline')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const longNext = fs.readFileSync(path.join(base, 'next-import.lua'))
  r = cut('timeline', 'shorts/demo/cut.json')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /Resolve: yt build --resolve imports it into the project "tiny" through the menu script; next-import\.lua is left alone/)
  const out = path.join(base, 'tiny')
  const longRec = JSON.parse(fs.readFileSync(path.join(out, 'build', 'last-timeline.json'), 'utf8'))
  const shortRec = JSON.parse(fs.readFileSync(path.join(out, 'shorts', 'demo', 'build', 'last-timeline.json'), 'utf8'))
  assert.doesNotMatch(longRec.timelineName, / short /)
  assert.match(shortRec.timelineName, /^Tiny cut short demo \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.deepEqual(fs.readFileSync(path.join(base, 'next-import.lua')), longNext)
  const handoff = fs.readFileSync(path.join(base, 'next-import-short-demo.lua'), 'utf8')
  assert.match(handoff, /width = 1080,/)
  assert.match(handoff, /height = 1920,/)
  assert.match(handoff, /masterPreset = "yt master",/)
  const xml = fs.readdirSync(path.join(out, 'shorts', 'demo')).filter((f) => f.endsWith('.fcpxml'))
  assert.equal(xml.length, 1)
  assert.match(fs.readFileSync(path.join(out, 'shorts', 'demo', xml[0]), 'utf8'), /width="1080" height="1920"/)
})

test('a Short click that timed out keeps the once file and says the import may still run', async () => {
  const f = folder()
  const s = shortCase(f)
  const run = async () => ({ ok: false, timedOut: true, output: 'no report from the import script within 180 s' })
  const r = await importStep({ root: f.dir, ...s }, { run, machineFor: () => ({}), installed: () => f.next, scriptText: () => NEW_SCRIPT })
  assert.equal(r.ok, false)
  assert.ok(fs.existsSync(f.once), 'the once file stays, so a late Resolve run imports the Short, not the long cut')
  assert.match(r.output, /Resolve did not answer in time; the Short import may still run\. Check the timelines before pruning\./)
  assert.equal(fs.readFileSync(f.next, 'utf8'), 'LONG')
})

test('resolve.prune.afterImport prunes after a clean import, and a failed prune never fails the import', async () => {
  const f = folder()
  const s = shortCase(f)
  const calls = []
  const on = { ...s.config, resolve: { ...s.config.resolve, prune: { keepNewest: 1, afterImport: true } } }
  const ok = async () => ({ ok: true, output: 'ok', notes: [] })
  const deps = (prune) => ({ run: ok, machineFor: () => ({}), installed: () => f.next, scriptText: () => NEW_SCRIPT, prune })
  const r = await importStep({ root: f.dir, ...s, config: on }, deps(async (o) => { calls.push(o.config.resolve.prune.keepNewest); o.log('  keep  X'); return 0 }))
  assert.equal(r.ok, true)
  assert.deepEqual(calls, [1])
  assert.match(r.output, /prune after import done:\n  keep  X/)
  const bad = await importStep({ root: f.dir, ...s, config: on }, deps(async () => { throw new Error('Resolve gone') }))
  assert.equal(bad.ok, true)
  assert.match(bad.output, /did not finish/)
  const off = await importStep({ root: f.dir, ...s }, deps(async () => { calls.push('off'); return 0 }))
  assert.equal(off.ok, true)
  assert.deepEqual(calls, [1], 'off by default')
})

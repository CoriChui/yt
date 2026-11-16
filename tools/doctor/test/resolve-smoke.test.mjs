import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { judgeSmoke, judgeVertical, makeFixture, parseKv, runSmoke, smokeNames } from '../lib/resolve-smoke.mjs'

const good = 'smoke=ran\nversion=20.2.2.9\nproject=yt-smoke\ntimeline=yt smoke\nitems=1\ndone=yes\n'

test('a report that shows the script ran and one clip passes', () => {
  assert.equal(judgeSmoke(good).level, 'ok')
  assert.match(judgeSmoke(good).detail, /no resolve.pinnedVersion set/)
})

test('no smoke line means the Lua script never ran', () => {
  const c = judgeSmoke('done=yes\n')
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /did not run/)
})

test('an error, or a wrong clip count, fails', () => {
  assert.match(judgeSmoke('smoke=ran\nerror=boom\ndone=yes').detail, /boom/)
  assert.match(judgeSmoke(good.replace('items=1', 'items=0')).detail, /0 clips/)
  assert.match(judgeSmoke('smoke=ran\ndone=yes').detail, /no clips/)
})

test('the pin is compared with the version the Lua script reports', () => {
  assert.equal(judgeSmoke(good, '20.2.2').level, 'ok')
  assert.equal(judgeSmoke(good, '20.2').level, 'ok')
  const c = judgeSmoke(good, '20.1')
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /pinnedVersion is 20\.1/)
})

test('the fixture is one clip placed once', { skip: spawnSync('which', ['ffmpeg']).status !== 0 && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'))
  const { fcpxml, media } = makeFixture(dir)
  assert.ok(fs.existsSync(media))
  const xml = fs.readFileSync(fcpxml, 'utf8')
  assert.match(xml, /<fcpxml/)
  assert.equal((xml.match(/<asset-clip /g) ?? []).length, 1)
})

test('runSmoke reports a failure plainly when Resolve is not running, and imports nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'))
  const config = { paths: { outputBase: dir }, resolve: { scriptName: 'yt_import', waitSec: 1, pinnedVersion: null } }
  const checks = await runSmoke(config, { install: () => {}, deps: { running: () => false } })
  assert.equal(checks.length, 2)
  for (const c of checks) {
    assert.equal(c.level, 'fail')
    assert.match(c.detail, /not running/)
  }
})

test('runSmoke passes the pin to the judge', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'))
  const config = { paths: { outputBase: dir }, resolve: { scriptName: 'yt_import', waitSec: 1, pinnedVersion: '20.2' } }
  let mtime = 0
  const deps = {
    running: () => true, accessible: () => true, click: () => { mtime = 1; return { exitCode: null } }, sleep: async () => {}, now: () => 0,
    reportMtime: () => mtime, readReport: () => good, write: () => {}, remove: () => {},
  }
  const now = new Date(2026, 10, 16, 14, 5, 9)
  const d = { ...deps, readReport: () => good.replace('timeline=yt smoke', `timeline=${smokeNames(now).landscape}`) }
  const c = (await runSmoke(config, { install: () => {}, deps: d, probe: () => null, now }))[0]
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /matches the pin 20\.2/)
})

const vGood = 'smoke=ran\nversion=20.2.2.9\nproject=yt-smoke\nitems=1\nv_timeline=yt smoke vertical\nv_width=1080\nv_height=1920\nv_fps=30\nv_size_set=no\nv_width_final=1080\nv_height_final=1920\nv_render=done\ndone=yes\n'
const r30 = { width: 1080, height: 1920, fps: 30 }

test('vertical: kept the XML size at 30 fps and rendered 1080x1920 at 30 fps passes', () => {
  const c = judgeVertical(parseKv(vGood), r30)
  assert.equal(c.name, 'resolve smoke vertical')
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /1080x1920 at 30 fps/)
  assert.match(c.detail, /kept the XML's size/)
  assert.match(c.detail, /rendered at 30 fps/)
})

test('vertical: a size that needed custom timeline settings still passes and says so', () => {
  const kv = parseKv(vGood.replace('v_width=1080', 'v_width=3840').replace('v_height=1920', 'v_height=2160').replace('v_size_set=no', 'v_size_set=yes'))
  const c = judgeVertical(kv, r30)
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /needed custom timeline settings/)
})

test('vertical: a final size that is not 1080x1920, a 60 fps timeline, or a 60 fps render fails and says this blocks Shorts; no render or an error fails too', () => {
  for (const [kv, render, why] of [
    [parseKv(vGood.replace('v_width_final=1080', 'v_width_final=3840').replace('v_height_final=1920', 'v_height_final=2160')), r30, /3840x2160, not 1080x1920/],
    [parseKv(vGood.replace('v_fps=30', 'v_fps=60')), r30, /timeline is 60 fps, not 30/],
    [parseKv(vGood), { ...r30, fps: 60 }, /rendered at 60 fps, not 30/],
  ]) {
    const c = judgeVertical(kv, render)
    assert.equal(c.level, 'fail')
    assert.match(c.detail, why)
    assert.match(c.fix, /blocks Shorts/)
  }
  for (const [kv, render, why] of [
    [parseKv(vGood), null, /no render file/],
    [parseKv(vGood + 'v_error=boom\n'), r30, /boom/],
  ]) {
    const c = judgeVertical(kv, render)
    assert.equal(c.level, 'fail')
    assert.match(c.detail, why)
  }
})

test('the vertical fixture is a 1080x1920 sequence at 30 fps over one 60 fps clip', { skip: spawnSync('which', ['ffmpeg']).status !== 0 && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'))
  const { fcpxml, media } = makeFixture(dir, undefined, { width: 1080, height: 1920, fps: 30, clipFps: 60, name: 'smoke-vertical' })
  const xml = fs.readFileSync(fcpxml, 'utf8')
  assert.match(xml, /width="1080" height="1920"/)
  assert.match(xml, /<format [^>]*frameDuration="1\/30s"[^>]*width="1080" height="1920"|<format [^>]*width="1080" height="1920"[^>]*frameDuration="1\/30s"/)
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', media], { encoding: 'utf8' })
  assert.equal(probe.stdout.trim(), '60/1')
  assert.equal((xml.match(/<asset-clip /g) ?? []).length, 1)
})

test('runSmoke asks for the vertical case in the same task and judges the render it probes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'))
  const config = { paths: { outputBase: dir }, resolve: { scriptName: 'yt_import', waitSec: 1, pinnedVersion: null }, shorts: { size: { width: 1080, height: 1920 }, fps: 30 } }
  let written = ''
  let mtime = 0
  const deps = { running: () => true, accessible: () => true, click: () => { mtime = 1; return { exitCode: null } }, sleep: async () => {}, now: () => 0,
    reportMtime: () => mtime, readReport: () => vGood, write: (_f, t) => { written = t }, remove: () => {} }
  const now = new Date(2026, 10, 16, 14, 5, 9)
  const names = smokeNames(now)
  const text = vGood.replace('v_timeline=yt smoke vertical', `timeline=${names.landscape}\nv_timeline=${names.vertical}`)
  const d = { ...deps, readReport: () => text }
  const checks = await runSmoke(config, { install: () => {}, deps: d, probe: () => r30, now })
  assert.deepEqual(checks.map(c => c.level), ['ok', 'ok'])
  assert.match(written, new RegExp(`timelineName = "${names.landscape}"`))
  assert.match(written, new RegExp(`timelineName = "${names.vertical}"`))
  assert.match(written, /vertical = \{/)
  assert.match(written, /fps = 30/)
  assert.match(written, /clipFps = 60/)
  assert.doesNotMatch(written, /renderFps/)
  assert.match(written, new RegExp(`renderDir = "${path.join(dir, 'resolve-smoke')}"`))
})

test('vertical: when the project guard refused, or the report has no vertical section, the line says it did not run and does not block Shorts', () => {
  const refused = 'smoke=ran\nversion=20.2.2.9\nerror=Resolve has "nes-rebuild" open, but the smoke check needs "yt-smoke". Nothing was changed.\ndone=yes\n'
  for (const text of [refused, good]) {
    const c = judgeVertical(parseKv(text), null)
    assert.equal(c.name, 'resolve smoke vertical')
    assert.equal(c.level, 'warn')
    assert.match(c.detail, /did not run/)
    assert.doesNotMatch(c.detail, /\?x\?/)
    assert.match(c.fix, /open the project yt-smoke/)
    assert.doesNotMatch(c.fix, /blocks Shorts/)
  }
  assert.match(judgeVertical(parseKv(refused), null).detail, /nes-rebuild/)
})

test('each run names its two timelines with the date and time to the second, so a rerun in the same project never reuses a name', () => {
  const n = smokeNames(new Date(2026, 10, 16, 14, 5, 9))
  assert.deepEqual(n, { landscape: 'yt smoke 2026-11-16 14:05:09', vertical: 'yt smoke vertical 2026-11-16 14:05:09' })
  assert.notEqual(smokeNames(new Date(2026, 10, 16, 14, 5, 10)).landscape, n.landscape)
})

test('landscape: a timeline Resolve named differently from the one asked for fails', () => {
  const asked = 'yt smoke 2026-11-16 14:05:09'
  const text = good.replace('timeline=yt smoke', `timeline=${asked}`)
  assert.equal(judgeSmoke(text, null, asked).level, 'ok')
  const c = judgeSmoke(good.replace('timeline=yt smoke', 'timeline=yt smoke vertical 30b'), null, asked)
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /"yt smoke vertical 30b", not "yt smoke 2026-11-16 14:05:09"/)
})

test('vertical: the fix says what failed; only a size or rate failure on an imported timeline blocks Shorts', () => {
  const asked = 'yt smoke vertical'
  const notImported = parseKv('smoke=ran\nitems=1\nv_error=Resolve could not import /v.fcpxml\ndone=yes\n')
  const c1 = judgeVertical(notImported, null, { timelineName: asked })
  assert.equal(c1.level, 'fail')
  assert.match(c1.detail, /could not import/)
  assert.match(c1.fix, /import/)
  assert.doesNotMatch(c1.fix, /blocks Shorts/)

  const renamed = judgeVertical(parseKv(vGood.replace('v_timeline=yt smoke vertical', 'v_timeline=yt smoke vertical 2')), r30, { timelineName: asked })
  assert.equal(renamed.level, 'fail')
  assert.match(renamed.detail, /"yt smoke vertical 2", not "yt smoke vertical"/)
  assert.doesNotMatch(renamed.fix, /blocks Shorts/)

  const noRender = judgeVertical(parseKv(vGood), null, { timelineName: asked })
  assert.match(noRender.fix, /render/)
  assert.doesNotMatch(noRender.fix, /blocks Shorts/)

  for (const [kv, render] of [
    [parseKv(vGood.replace('v_width_final=1080', 'v_width_final=3840')), r30],
    [parseKv(vGood.replace('v_fps=30', 'v_fps=60')), r30],
    [parseKv(vGood), { ...r30, fps: 60 }],
  ]) assert.match(judgeVertical(kv, render, { timelineName: asked }).fix, /blocks Shorts/)
})

test('both fixtures sit in <outputBase>/resolve-smoke, where the App Store Resolve can read them', { skip: spawnSync('which', ['ffmpeg']).status !== 0 && 'no ffmpeg' }, async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-out-'))
  const config = { paths: { outputBase: out }, resolve: { scriptName: 'yt_import', waitSec: 1, pinnedVersion: null } }
  let written = ''
  let mtime = 0
  const deps = { running: () => true, accessible: () => true, click: () => { mtime = 1; return { exitCode: null } }, sleep: async () => {}, now: () => 0,
    reportMtime: () => mtime, readReport: () => good, write: (_f, t) => { written = t }, remove: () => {} }
  await runSmoke(config, { install: () => {}, deps, probe: () => null })
  const dir = path.join(out, 'resolve-smoke')
  assert.match(written, new RegExp(`fcpxml = "${path.join(dir, 'smoke.fcpxml')}"`))
  assert.match(written, new RegExp(`fcpxml = "${path.join(dir, 'smoke-vertical.fcpxml')}"`))
})

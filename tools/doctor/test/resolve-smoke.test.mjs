import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { judgeSmoke, judgeVertical, makeFixture, parseKv, runSmoke } from '../lib/resolve-smoke.mjs'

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
  const checks = await runSmoke(config, { cacheDir: dir, install: () => {}, deps: { running: () => false } })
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
  const c = (await runSmoke(config, { cacheDir: dir, install: () => {}, deps, probe: () => null }))[0]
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

test('vertical: a final size that is not 1080x1920, a 60 fps timeline, or a 60 fps render fails and says this blocks Shorts', () => {
  for (const [kv, render, why] of [
    [parseKv(vGood.replace('v_width_final=1080', 'v_width_final=3840').replace('v_height_final=1920', 'v_height_final=2160')), r30, /3840x2160, not 1080x1920/],
    [parseKv(vGood.replace('v_fps=30', 'v_fps=60')), r30, /timeline is 60 fps, not 30/],
    [parseKv(vGood), { ...r30, fps: 60 }, /rendered at 60 fps, not 30/],
    [parseKv(vGood), null, /no render file/],
    [parseKv(vGood + 'v_error=boom\n'), r30, /boom/],
  ]) {
    const c = judgeVertical(kv, render)
    assert.equal(c.level, 'fail')
    assert.match(c.detail, why)
    assert.match(c.fix, /blocks Shorts/)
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
  const checks = await runSmoke(config, { cacheDir: dir, install: () => {}, deps, probe: () => r30 })
  assert.deepEqual(checks.map(c => c.level), ['ok', 'ok'])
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

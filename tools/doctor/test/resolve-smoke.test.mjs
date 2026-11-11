import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { judgeSmoke, makeFixture, runSmoke } from '../lib/resolve-smoke.mjs'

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
  const c = await runSmoke(config, { cacheDir: dir, install: () => {}, deps: { running: () => false } })
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /not running/)
})

test('runSmoke passes the pin to the judge', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'))
  const config = { paths: { outputBase: dir }, resolve: { scriptName: 'yt_import', waitSec: 1, pinnedVersion: '20.2' } }
  let mtime = 0
  const deps = {
    running: () => true, accessible: () => true, click: () => { mtime = 1; return { exitCode: null } }, sleep: async () => {}, now: () => 0,
    reportMtime: () => mtime, readReport: () => good, write: () => {}, remove: () => {},
  }
  const c = await runSmoke(config, { cacheDir: dir, install: () => {}, deps })
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /matches the pin 20\.2/)
})

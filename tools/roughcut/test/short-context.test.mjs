import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { listConfig } from '../../core/lib/short.mjs'
import { exportCheckFile, exportDir, lastTimelineFile } from '../../export/lib/records.mjs'
import { timingFile } from '../../audio/lib/retime.mjs'
import { sheetRecordFile, writeSheetRecord } from '../../storyboard/lib/approval.mjs'
import { sheetFile } from '../beat.mjs'
import { focusDir } from '../focus.mjs'
import { cutHash } from '../lib/cut-hash.mjs'
import { paperFile } from '../lib/paper.mjs'
import { importFileName } from '../lib/resolve.mjs'
import { motionListFor } from '../lib/shot-beats.mjs'
import { qaDir } from '../qa.mjs'
import { verifyDir } from '../verify.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const env = { ...process.env, YT_PROJECT: '' }

// A tiny video folder: a long cut with a motion list at the root, and one Short at shorts/demo/.
function video() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-short-'))
  const base = join(dir, 'Movies')
  const clip = join(dir, 'clip.mp4')
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'tiny', title: 'Tiny', pitch: { id: 'p' }, paths: { outputBase: base }, voice: { file: 'voice/long.wav' } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ name: 'Tiny cut', fps: 30, width: 320, height: 180, media: { A: clip }, beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 2 }, { label: 'Fail', src: 'A', in: 2, dur: 2 }, { label: 'Win', src: 'A', in: 4, dur: 2 },
  ] }))
  writeFileSync(join(dir, 'motion.json'), JSON.stringify({ shots: [{ id: 'm1', beat: 1 }] }))
  mkdirSync(join(dir, 'shorts', 'demo'), { recursive: true })
  writeFileSync(join(dir, 'shorts/demo/cut.json'), JSON.stringify({ name: 'Demo', fps: 30, width: 1080, height: 1920, media: { A: clip },
    short: { from: '../../cut.json', fromStamp: 'x' },
    beats: [{ label: 'Hook', src: 'A', in: 0, dur: 2 }, { label: 'Win', src: 'A', in: 4, dur: 2 }] }))
  return { dir, base, out: join(base, 'tiny') }
}
const cut = (cwd, ...args) => spawnSync(process.execPath, [yt, 'cut', ...args], { cwd, encoding: 'utf8', env })

test('every output path of a Short is under <output>/shorts/<name>/ and none of the long ones are', () => {
  const { dir, out } = video()
  const long = loadConfig(dir).config
  const sc = listConfig(long, { root: dir, file: join(dir, 'shorts/demo/cut.json') })
  const sFile = join(dir, 'shorts/demo/cut.json')
  const lFile = join(dir, 'cut.json')
  const pairs = [
    [verifyDir(sc, sFile), verifyDir(long, lFile)], [sheetFile(sc, sFile, [1]), sheetFile(long, lFile, [1])],
    [focusDir(sc), focusDir(long)], [qaDir(sc), qaDir(long)], [timingFile(sc), timingFile(long)],
    [lastTimelineFile(sc), lastTimelineFile(long)], [exportCheckFile(sc), exportCheckFile(long)], [exportDir(sc), exportDir(long)],
    [sheetRecordFile(sc, sFile), sheetRecordFile(long, lFile)],
  ]
  for (const [s, l] of pairs) {
    assert.ok(s.startsWith(join(out, 'shorts', 'demo') + sep), s)
    assert.ok(!l.includes(`${sep}shorts${sep}`), l)
    assert.notEqual(s, l)
  }
})

test('a Short writes next-import-short-<name>.lua, never next-import.lua or next-import-cut.lua', () => {
  assert.equal(importFileName('/v/shorts/demo/cut.json', '/v'), 'next-import-short-demo.lua')
  assert.equal(importFileName('/v/cut.json', '/v'), 'next-import.lua')
  assert.equal(importFileName('/v/options.json', '/v'), 'next-import-options.lua')
})

test('a Short never picks up the long video motion list', () => {
  const { dir } = video()
  assert.equal(motionListFor(join(dir, 'shorts/demo/cut.json'), dir), null)
  assert.ok(motionListFor(join(dir, 'cut.json'), dir))
  writeFileSync(join(dir, 'shorts/demo/motion.json'), JSON.stringify({ shots: [] }))
  assert.equal(motionListFor(join(dir, 'shorts/demo/cut.json'), dir).file, join(dir, 'shorts/demo/motion.json'))
})

test('the paper edit of a Short goes in its own folder', () => {
  assert.equal(paperFile('/v/shorts/demo/cut.json', '/v'), join('/v/shorts/demo', 'paper-edit.md'))
  assert.equal(paperFile('/v/cut.json', '/v'), join('/v', 'paper-edit.md'))
})

test('yt cut coverage passes a Short with one line and needs no scratchpad', () => {
  const { dir } = video()
  const r = cut(dir, 'coverage', 'shorts/demo/cut.json')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /is a Short; the long video's decisions are covered by the long cut \(cut\.json\)/)
})

test('yt cut run from inside the Short folder with a relative path is still the Short', () => {
  const { dir } = video()
  const r = cut(join(dir, 'shorts/demo'), 'coverage', 'cut.json')
  assert.match(r.stdout, /is a Short/)
})

test('yt cut with no list, run inside shorts/demo/, works on that Short', () => {
  const { dir } = video()
  const r = cut(join(dir, 'shorts/demo'), 'coverage')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /is a Short/)
  const long = cut(dir, 'coverage')
  assert.doesNotMatch(long.stdout, /is a Short/)
})

test('yt build with no list, run inside shorts/demo/, builds that Short', async () => {
  const { buildTarget } = await import('../build.mjs')
  const { dir } = video()
  const real = (p) => (existsSync(p) ? realpathSync(p) : p)
  assert.equal(real(buildTarget([], { root: dir, cwd: join(dir, 'shorts/demo') })), real(join(dir, 'shorts/demo/cut.json')))
  assert.equal(buildTarget([], { root: dir, cwd: dir }), join(dir, 'cut.json'))
  assert.equal(buildTarget(['x.json'], { root: dir, cwd: dir }), resolve('x.json'))
})

test('yt cut on a badly named Short folder refuses plainly and writes nothing', () => {
  const { dir, out } = video()
  mkdirSync(join(dir, 'shorts/My Clip'), { recursive: true })
  writeFileSync(join(dir, 'shorts/My Clip/cut.json'), readFileSync(join(dir, 'shorts/demo/cut.json')))
  const r = cut(dir, 'lint', 'shorts/My Clip/cut.json')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /lowercase letters, digits and dashes/)
  assert.doesNotMatch(r.stderr, /at .*\.mjs:\d+/)
  assert.ok(!existsSync(join(out, 'shorts')))
})

test('yt audio picture on a Short never reads the long voice', () => {
  const { dir } = video()
  const r = spawnSync(process.execPath, [yt, 'audio', 'picture', 'shorts/demo/cut.json'], { cwd: dir, encoding: 'utf8', env })
  assert.doesNotMatch(r.stdout + r.stderr, /voice\/long\.wav/)
  // the Short has no reading of its own yet, so it has no voice at all (never the long one, never its timing)
  assert.match(r.stdout + r.stderr, /voice\.file is not set/)
  assert.doesNotMatch(r.stdout + r.stderr, /tiny\/audio\/retime\.json/)
})

test('approving a Short storyboard leaves the long video approval live', () => {
  const { dir } = video()
  const long = loadConfig(dir).config
  const sFile = join(dir, 'shorts/demo/cut.json')
  const lFile = join(dir, 'cut.json')
  const sc = listConfig(long, { root: dir, file: sFile })
  // the storyboard sidecars approve needs: the sheet the owner was shown, for each list as it is now
  const record = (config, file, motion) => {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    mkdirSync(dirname(sheetRecordFile(config, file)), { recursive: true })
    writeSheetRecord(sheetRecordFile(config, file), cutHash(raw, { motion, fps: config.timeline.fps }))
  }
  record(long, lFile, JSON.parse(readFileSync(join(dir, 'motion.json'), 'utf8')))
  record(sc, sFile, null)
  const sb = (...a) => spawnSync(process.execPath, [yt, 'storyboard', ...a], { cwd: dir, encoding: 'utf8', env })
  let r = sb('approve', '--words', 'yes long')
  assert.equal(r.status, 0, r.stderr)
  r = sb('approve', 'shorts/demo/cut.json', '--words', 'yes short')
  assert.equal(r.status, 0, r.stderr)
  assert.match(sb('status').stdout, /approved .*"yes long"/)
  assert.match(sb('status', 'shorts/demo/cut.json').stdout, /approved .*"yes short"/)
  assert.ok(existsSync(join(dir, 'shorts/demo/storyboard/approvals.jsonl')))
})

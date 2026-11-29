import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { configRoot, loadConfig } from '../lib/project.mjs'
import { defaultList, listConfig, listDir, shortOf, shortOfFile, withList } from '../lib/short.mjs'
import { validate } from '../lib/validate.mjs'

const root = '/v/my-video'
const { config: base } = loadConfig(null)
const config = { ...base, paths: { ...base.paths, output: '/m/yt/my-video' }, voice: { ...base.voice, file: 'voice/final.wav' } }
// the smallest valid video.json (slug, title and pitch are required)
const VIDEO = { slug: 's', title: 'S', pitch: { id: 'abc123def' } }

test('shortOf: only shorts/<name>/cut.json is a Short', () => {
  assert.deepEqual(shortOf(`${root}/shorts/fast-fail/cut.json`, root), { name: 'fast-fail', dir: `${root}/shorts/fast-fail` })
  for (const f of [`${root}/cut.json`, `${root}/options.json`, `${root}/shorts/x/other.json`, `${root}/shorts/cut.json`, `${root}/a/shorts/x/cut.json`, '/elsewhere/shorts/x/cut.json']) assert.equal(shortOf(f, root), null)
})

test('shortOf refuses a folder name with capitals, spaces or dots, and names the folder', () => {
  for (const n of ['My Clip', 'clip.v2', 'Clip', '-x']) assert.throws(() => shortOf(`${root}/shorts/${n}/cut.json`, root), /lowercase letters, digits and dashes.*shorts\//)
})

test('listConfig leaves a non-Short list exactly as it was', () => {
  assert.equal(listConfig(config, { root, file: `${root}/cut.json` }), config)
  assert.equal(listConfig(config, { root, file: `${root}/options.json` }), config)
})

test('a Short gets its own output, size, thresholds, captions and approvals, and never the long voice', () => {
  const c = listConfig(config, { root, file: `${root}/shorts/fast-fail/cut.json`, exists: () => false })
  assert.equal(c.paths.output, '/m/yt/my-video/shorts/fast-fail')
  assert.equal(c.paths.outputBase, config.paths.outputBase)
  assert.deepEqual(c.timeline, { fps: 30, width: 1080, height: 1920 })
  assert.equal(c.story.thresholds.artifactFirstBy, 2)
  assert.equal(c.story.thresholds.minPeaks, 1)
  assert.equal(c.story.thresholds.goalRequired, false)
  assert.deepEqual(c.story.thresholds.lengthSec, [15, 40])
  assert.equal(c.story.thresholds.readWordsPerSec, config.story.thresholds.readWordsPerSec)
  assert.equal(c.captions.srt, 'shorts/fast-fail/captions.srt')
  assert.equal(c.voice.file, null)
  assert.equal(c.voice.changes, 'shorts/fast-fail/voice-changes.json')
  assert.equal(c.voice.approved, 'shorts/fast-fail/voice-approved.json')
  assert.deepEqual(c.short, { name: 'fast-fail', dir: `${root}/shorts/fast-fail`, longOutput: '/m/yt/my-video', longCut: `${root}/cut.json` })
  assert.equal(config.paths.output, '/m/yt/my-video', 'the input config is not changed')
  assert.equal(config.voice.file, 'voice/final.wav')
})

test('a Short never takes captions.overlay from the long video; shorts.captions.overlay sets it, else true', () => {
  const file = `${root}/shorts/fast-fail/cut.json`
  const off = { ...config, captions: { ...config.captions, overlay: false } }
  assert.equal(listConfig(off, { root, file, exists: () => false }).captions.overlay, true)
  assert.equal(listConfig(off, { root, file: `${root}/cut.json` }).captions.overlay, false)
  const shortsOff = { ...off, shorts: { ...off.shorts, captions: { overlay: false } } }
  assert.equal(listConfig(shortsOff, { root, file, exists: () => false }).captions.overlay, false)
  assert.deepEqual(validate('video', { ...VIDEO, shorts: { captions: { overlay: false } } }), [])
})

test('a Short with its own reading on disk points voice.file at it', () => {
  const c = listConfig(config, { root, file: `${root}/shorts/fast-fail/cut.json`, exists: (p) => p === `${root}/shorts/fast-fail/voice.wav` })
  assert.equal(c.voice.file, 'shorts/fast-fail/voice.wav')
})

test('withList and listDir', () => {
  const ctx = withList({ root, config }, `${root}/shorts/a/cut.json`)
  assert.equal(ctx.root, root)
  assert.equal(ctx.config.short.name, 'a')
  assert.equal(listDir(`${root}/shorts/a/cut.json`, root), `${root}/shorts/a`)
  assert.equal(listDir(`${root}/cut.json`, root), root)
})

test('the shorts block is in the defaults and a video.json may override it', () => {
  assert.deepEqual(base.shorts.size, { width: 1080, height: 1920 })
  assert.equal(base.shorts.fps, 30)
  assert.equal(validate('video', { ...VIDEO, shorts: { fps: 'x' } }).length > 0, true)
  assert.deepEqual(validate('video', { ...VIDEO, shorts: { lengthSec: [20, 35] } }), [])
})

test('config shorts carries the safe box, the reframe and the caption timing, and the schema types them', () => {
  assert.deepEqual(base.shorts.safeBox, { x0: 65, x1: 888, y0: 290, y1: 1250 })
  assert.equal(base.shorts.reframe.minTextPx, 36)
  assert.equal(base.shorts.look.captions.wordsPerChunk, 1)
  assert.match(validate('video', { ...VIDEO, shorts: { look: { captions: { holdSec: 'long' } } } }).join('\n'), /holdSec/)
  assert.deepEqual(validate('video', { ...VIDEO, shorts: { look: { captions: { holdSec: 0.8 } } } }), [])
})

test('captions are drawn by the style and the word slot: no caption band, no drawing keys in shorts.look.captions', () => {
  assert.equal(base.shorts.captionBand, undefined)
  for (const k of ['fontPx', 'weight', 'lineHeight', 'maxRows', 'padX', 'padY', 'radius']) assert.equal(base.shorts.look.captions[k], undefined, k)
  assert.ok(validate('video', { ...VIDEO, shorts: { captionBand: { y0: 700, y1: 1000 } } }).length > 0)
  assert.ok(validate('video', { ...VIDEO, shorts: { look: { captions: { fontPx: 80 } } } }).length > 0)
})

test('shortOf sees a Short through a symlinked video folder, both ways round', () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-shortof-')))
  const real = path.join(tmp, 'real')
  fs.mkdirSync(path.join(real, 'shorts', 'a'), { recursive: true })
  fs.symlinkSync(real, path.join(tmp, 'v'))
  const got = shortOf(path.join(tmp, 'v', 'shorts', 'a', 'cut.json'), real)
  assert.equal(got?.name, 'a')
  assert.equal(got.dir, path.join(real, 'shorts', 'a'))
  assert.equal(shortOf(path.join(real, 'shorts', 'a', 'cut.json'), path.join(tmp, 'v'))?.name, 'a')
  assert.equal(shortOf(path.join(tmp, 'v', 'cut.json'), real), null)
  // a list that does not exist yet still counts by its spelled path
  assert.equal(shortOf(path.join(tmp, 'v', 'shorts', 'new', 'cut.json'), real)?.name, 'new')
})

test('the default list is the Short whose folder you are in, else the long cut', () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-deflist-')))
  fs.mkdirSync(path.join(tmp, 'shorts', 'demo', 'notes'), { recursive: true })
  fs.mkdirSync(path.join(tmp, 'shorts', 'empty'), { recursive: true })
  fs.writeFileSync(path.join(tmp, 'shorts', 'demo', 'cut.json'), '{}')
  assert.equal(defaultList(tmp, tmp), path.join(tmp, 'cut.json'))
  assert.equal(defaultList(tmp, path.join(tmp, 'shorts', 'demo')), path.join(tmp, 'shorts', 'demo', 'cut.json'))
  assert.equal(defaultList(tmp, path.join(tmp, 'shorts', 'demo', 'notes')), path.join(tmp, 'shorts', 'demo', 'cut.json'))
  assert.equal(defaultList(tmp, path.join(tmp, 'shorts', 'empty')), path.join(tmp, 'cut.json'))
  assert.equal(defaultList(tmp, path.join(tmp, 'shorts')), path.join(tmp, 'cut.json'))
})

test('a loaded config knows its video folder without printing it, and a Short config keeps it', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-cfgroot-'))
  fs.writeFileSync(path.join(tmp, 'video.json'), JSON.stringify(VIDEO))
  const { config: c } = loadConfig(tmp)
  assert.equal(configRoot(c), tmp)
  assert.ok(!('root' in JSON.parse(JSON.stringify(c))))
  assert.equal(configRoot(listConfig(c, { root: tmp, file: path.join(tmp, 'shorts', 'x', 'cut.json'), exists: () => false })), tmp)
  assert.equal(configRoot(loadConfig(null).config), null)
  assert.equal(configRoot({}), null)
})

test('shortOfFile: a file in a Short\'s folder or its output folder belongs to that Short, when its cut.json is there', () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-shortfile-')))
  const root = path.join(tmp, 'video')
  const out = path.join(tmp, 'out')
  fs.mkdirSync(path.join(root, 'shorts', 'demo'), { recursive: true })
  fs.mkdirSync(path.join(root, 'shorts', 'loose'), { recursive: true })
  const cut = path.join(root, 'shorts', 'demo', 'cut.json')
  fs.writeFileSync(cut, '{}')
  assert.equal(shortOfFile(path.join(root, 'shorts', 'demo', 'voice.wav'), { root, output: out }), cut)
  assert.equal(shortOfFile(path.join(out, 'shorts', 'demo', 'audio', 'voice-clone.wav'), { root, output: out }), cut)
  for (const f of [path.join(root, 'voice', 'take.wav'), path.join(out, 'audio', 'voice-clone.wav'), path.join(root, 'shorts', 'loose', 'take.wav'), path.join(out, 'shorts', 'loose', 'a.wav'), path.join(root, 'shorts', 'x.wav')]) {
    assert.equal(shortOfFile(f, { root, output: out }), null, f)
  }
  // a badly named folder is not a Short here: the file goes where the long video's files go
  fs.mkdirSync(path.join(root, 'shorts', 'Bad'), { recursive: true })
  fs.writeFileSync(path.join(root, 'shorts', 'Bad', 'cut.json'), '{}')
  assert.equal(shortOfFile(path.join(root, 'shorts', 'Bad', 'voice.wav'), { root, output: out }), null)
})

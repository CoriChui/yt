import { test } from 'node:test'
import assert from 'node:assert/strict'

import { loadConfig } from '../lib/project.mjs'
import { listConfig, listDir, shortOf, withList } from '../lib/short.mjs'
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

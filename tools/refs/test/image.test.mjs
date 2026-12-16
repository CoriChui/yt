import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { MissingTool, changeShare, imageMeasures, parseHistogram, realTools, splitTiles } from '../lib/image.mjs'
import { makeMeasure } from '../refs.mjs'

const HAVE_MAGICK = spawnSync('magick', ['-version']).status === 0
const needMagick = { skip: HAVE_MAGICK ? false : 'magick is not installed' }
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-img-')))
const mk = (...args) => {
  const r = spawnSync('magick', args)
  assert.equal(r.status, 0, String(r.stderr))
}
const SB = { level: 'sb0', width: 320, height: 180, rows: 3, cols: 3, tile_sec: 10, fragments: [] }
const noOcr = async () => new Map()
const fakes = { ocr: async (ps) => new Map(ps.map((p) => [p, ['I MADE', 'SNAKE']])), face: async (ps) => new Map(ps.map((p) => [p, 2])) }

/** A folder with a thumb and sprites: sheet 0 is nine white tiles, the cropped sheet 1 is one row, white then black. */
function study({ sheets = 2 } = {}) {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'sprites'))
  mk('-size', '1280x720', 'xc:white', '-fill', 'red', '-draw', 'rectangle 0,0 640,720', path.join(dir, 'thumb.jpg'))
  mk('-size', '960x540', 'xc:white', path.join(dir, 'sprites', 'sb-00.jpg'))
  if (sheets > 1) mk('-size', '320x180', 'xc:white', '-size', '320x180', 'xc:black', '+append', path.join(dir, 'sprites', 'sb-01.jpg'))
  return dir
}

test('changeShare: white then black is 1, identical is 0, under two tiles is null', () => {
  const t = (v) => Buffer.alloc(576, v)
  assert.equal(changeShare([t(255), t(0)], 0.12), 1)
  assert.equal(changeShare([t(7), t(7)], 0.12), 0)
  assert.equal(changeShare([t(7)], 0.12), null)
  assert.equal(changeShare([t(0), t(40), t(0)], 0.12), 1)
})

test('splitTiles cuts a raw sheet row by row', () => {
  const raw = Buffer.alloc(64 * 18 * 2)
  for (let y = 0; y < 36; y++) raw.fill(y < 18 ? 10 : 20, y * 64 + 32, y * 64 + 64)
  const tiles = splitTiles(raw, 2, 2)
  assert.deepEqual(tiles.map((t) => t[0]), [0, 10, 0, 20])
})

test('parseHistogram: top 3 by pixel count, upper case hex', () => {
  const text = '  10: (1,2,3) #0a0b0c srgb(1,1,1)\n  900: (1,2,3) #ffffff srgb(1,1,1)\n  50: (1,2,3) #47a842ff srgb(1,1,1)\n  5: (1,2,3) #000000 srgb\n'
  assert.deepEqual(parseHistogram(text), ['#FFFFFF', '#47A842', '#0A0B0C'])
})

test('thumb: a fake ocr gives 3 words, a fake face gives true', needMagick, async () => {
  const dir = study()
  const m = await imageMeasures(dir, { storyboard: SB, duration: 105 }, { ...fakes, only: ['thumb_words', 'thumb_face', 'thumb_colours', 'thumb_contrast'] })
  assert.deepEqual(m.thumb_words, { value: 3 })
  assert.deepEqual(m.thumb_face, { value: true })
  assert.equal(m.thumb_colours.value.length, 3)
  assert.match(m.thumb_colours.value[0], /^#[0-9A-F]{6}$/)
  assert.ok(m.thumb_contrast.value > 0.3 && m.thumb_contrast.value < 0.6)
  assert.equal(m.thumb_contrast.value, Math.round(m.thumb_contrast.value * 1000) / 1000)
  assert.equal(m.picture_colours, undefined)
})

test('picture: a cropped last sheet is read by its height, padding past the end is dropped', needMagick, async () => {
  const dir = study()
  // tiles 0..9 white, tile 10 black at 100 s: one change in 10 pairs
  assert.equal((await imageMeasures(dir, { storyboard: SB, duration: 105 }, { ...fakes, ocr: noOcr })).picture_change_share.value, 0.1)
  // the black tile starts at 100 s, past a 95 s video: no change left
  assert.equal((await imageMeasures(dir, { storyboard: SB, duration: 95 }, fakes)).picture_change_share.value, 0)
  assert.equal((await imageMeasures(dir, { storyboard: SB, duration: 105 }, fakes)).picture_colours.value.length >= 2, true)
})

test('picture: two identical tiles give 0, white then black gives 1', needMagick, async () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'sprites'))
  mk('-size', '640x180', 'xc:white', path.join(dir, 'sprites', 'sb-00.jpg'))
  const sb = { ...SB, rows: 1, cols: 2 }
  assert.equal((await imageMeasures(dir, { storyboard: sb, duration: 100 }, { ...fakes, only: ['picture_change_share'] })).picture_change_share.value, 0)
  mk('-size', '320x180', 'xc:white', '-size', '320x180', 'xc:black', '+append', path.join(dir, 'sprites', 'sb-00.jpg'))
  assert.equal((await imageMeasures(dir, { storyboard: sb, duration: 100 }, { ...fakes, only: ['picture_change_share'] })).picture_change_share.value, 1)
})

test('a missing tool gives null with a why', async () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'sprites'))
  fs.writeFileSync(path.join(dir, 'thumb.jpg'), 'x')
  fs.writeFileSync(path.join(dir, 'sprites', 'sb-00.jpg'), 'x')
  const gone = (tool) => async () => {
    throw new MissingTool(tool)
  }
  const m = await imageMeasures(dir, { storyboard: SB, duration: 50 }, { magick: gone('magick'), ocr: gone('swiftc'), face: gone('swiftc') })
  for (const id of ['thumb_colours', 'thumb_contrast', 'picture_colours', 'picture_change_share']) assert.deepEqual(m[id], { value: null, why: 'magick not installed' })
  assert.deepEqual(m.thumb_words, { value: null, why: 'swiftc not installed' })
  assert.deepEqual(m.thumb_face, { value: null, why: 'swiftc not installed' })
})

test('the real magick seam throws MissingTool when magick is not on the path', async () => {
  const old = process.env.PATH
  process.env.PATH = '/nonexistent'
  try {
    assert.throws(() => realTools.magick(['-version']), (e) => e instanceof MissingTool && e.message === 'magick not installed')
  } finally {
    process.env.PATH = old
  }
})

test('no thumb, no storyboard, a control: nulls with a why, picture fields left out for a control', async () => {
  const dir = tmp()
  const m = await imageMeasures(dir, { storyboard: null }, fakes)
  assert.deepEqual(m.thumb_words, { value: null, why: 'no thumb.jpg' })
  assert.deepEqual(m.picture_colours, { value: null, why: 'no storyboard' })
  const c = await imageMeasures(dir, { storyboard: null }, { ...fakes, lane: 'control' })
  assert.equal(c.picture_colours, undefined)
  assert.equal(c.picture_change_share, undefined)
  assert.ok(c.thumb_words)
})

test('makeMeasure writes image fields, skips done ones, and gives a control the thumb fields only', needMagick, async () => {
  let calls = 0
  const tools = { ...fakes, ocr: async (ps) => (calls++, fakes.ocr(ps)) }
  const dir = study()
  const snap = { title: 'T', duration: 105, view_count: 1, like_count: 1, comment_count: 1, followers: 1, published_at: '2026-01-01T00:00:00Z', chapters: [], heatmap: null, heatmap_reason: 'x', language: 'en', storyboard: SB }
  const set = { proven: [{ id: 'a', multiple: 4 }], controls: [{ id: 'c' }] }
  const measure = makeMeasure(set, { config: {}, tools })
  await measure('a', dir, snap)
  const f = JSON.parse(fs.readFileSync(path.join(dir, 'measures.json'))).fields
  assert.equal(f.thumb_words.value, 3)
  assert.equal(f.picture_change_share.value, 0.1)
  assert.equal(f.multiple.value, 4)
  await measure('a', dir, snap)
  assert.equal(calls, 1)
  await makeMeasure(set, { config: {}, tools, refresh: true })('a', dir, snap)
  assert.equal(calls, 2)
  const cdir = study()
  await measure('c', cdir, snap)
  const cf = JSON.parse(fs.readFileSync(path.join(cdir, 'measures.json'))).fields
  assert.equal(cf.thumb_face.value, true)
  assert.equal(cf.picture_colours, undefined)
  assert.equal(cf.picture_change_share, undefined)
})

// media() links a prop's file into public/_assets under one name. A source replaced by a new file (a re-render moves a new
// one into place) must be linked again, or the shot plays the old one and its key never changes.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { assetSignature } from '../lib/cache.mjs'
import { wholeFrameSec } from '../lib/hf-shot.mjs'
import { makeMedia } from '../render.mjs'

function setup() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-media-')))
  const pub = path.join(dir, 'public')
  fs.mkdirSync(path.join(pub, '_assets'), { recursive: true })
  return { dir, pub, media: makeMedia(p => path.resolve(dir, p), pub) }
}
// a new file moved over the old one, as a render does
const replace = (file, text) => {
  fs.writeFileSync(`${file}.new`, text)
  fs.renameSync(`${file}.new`, file)
}

test('a file that was replaced is linked again under the same name, and its signature changes', () => {
  const { dir, pub, media } = setup()
  const src = path.join(dir, 'clip.mp4')
  fs.writeFileSync(src, 'one')
  const name = media('file:clip.mp4')
  const before = assetSignature({ name }, pub)
  assert.equal(fs.readFileSync(path.join(pub, name), 'utf8'), 'one')
  replace(src, 'two, longer')
  assert.equal(media('file:clip.mp4'), name)
  assert.equal(fs.readFileSync(path.join(pub, name), 'utf8'), 'two, longer')
  assert.notDeepEqual(assetSignature({ name }, pub), before)
})

test('a file that did not change keeps its link and its signature', () => {
  const { dir, pub, media } = setup()
  fs.writeFileSync(path.join(dir, 'clip.mp4'), 'one')
  const name = media('file:clip.mp4')
  const before = assetSignature({ name }, pub)
  const ino = fs.statSync(path.join(pub, name)).ino
  media('file:clip.mp4')
  assert.equal(fs.statSync(path.join(pub, name)).ino, ino)
  assert.deepEqual(assetSignature({ name }, pub), before)
})

test('a folder gets its changed and new frames and loses the ones that are gone', () => {
  const { dir, pub, media } = setup()
  const src = path.join(dir, 'frames')
  fs.mkdirSync(src)
  for (const n of ['1.png', '2.png', '3.png']) fs.writeFileSync(path.join(src, n), n)
  const name = media('dir:frames')
  replace(path.join(src, '1.png'), 'new one')
  fs.rmSync(path.join(src, '3.png'))
  fs.writeFileSync(path.join(src, '4.png'), 'four')
  assert.equal(media('dir:frames'), name)
  assert.deepEqual(fs.readdirSync(path.join(pub, name)).sort(), ['1.png', '2.png', '4.png'])
  assert.equal(fs.readFileSync(path.join(pub, name, '1.png'), 'utf8'), 'new one')
})

test('a length just over a frame edge is cut to whole frames; other lengths are left alone', () => {
  assert.equal(wholeFrameSec(13.13 / 1.2504, 30), 10.5)
  assert.equal(wholeFrameSec(10.5, 30), 10.5)
  assert.equal(wholeFrameSec(31 / 30, 30), 31 / 30)
  assert.equal(wholeFrameSec(10.49, 30), 10.49)
  assert.equal(wholeFrameSec(0.001, 30), 0.001)
})

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { qaForFrame, readSize } from '../lib/qa-config.mjs'
import { edgeInk, rgbFrame } from '../lib/qa-designed.mjs'
import { ssimArgs } from '../lib/qa-pixels.mjs'

const has = (cmd) => spawnSync(cmd, ['-version']).status === 0
const qa = loadConfig(null).config.qa

test('a 16:9 cut reads every frame at exactly the configured size', () => {
  assert.deepEqual(qaForFrame(qa, { width: 3840, height: 2160 }), qa)
  assert.deepEqual(readSize({ w: 960, h: 540 }, { width: 1920, height: 1080 }), { w: 960, h: 540 })
})

test('a 9:16 cut reads at 9:16 with the same long side', () => {
  const p = qaForFrame(qa, { width: 1080, height: 1920 })
  assert.deepEqual([p.edgeText.w, p.edgeText.h], [270, 480])
  assert.deepEqual([p.emptyStart.w, p.emptyStart.h], [270, 480])
  assert.deepEqual([p.emptyEnd.w, p.emptyEnd.h], [270, 480])
  assert.deepEqual([p.height.w, p.height.h], [270, 480])
  assert.deepEqual([p.backdrop.w, p.backdrop.h], [270, 480])
  assert.deepEqual([p.underline.w, p.underline.h], [540, 960])
  assert.deepEqual([p.inBeat.grayW, p.inBeat.grayH], [90, 160])
  assert.deepEqual([p.marks.markW, p.marks.markH], [360, 640])
  assert.deepEqual([p.sound.w, p.sound.h], [136, 240])
  assert.deepEqual([p.look.refW, p.look.refH], [qa.look.refW, qa.look.refH])
  assert.deepEqual([qa.edgeText.w, qa.edgeText.h], [480, 270], 'the config itself is not changed')
})

test('ssim scales both images to the size it is given', () => {
  assert.match(ssimArgs('a.jpg', 'b.jpg', { w: 540, h: 960 }).join(' '), /scale=540:960.*scale=540:960/)
  assert.match(ssimArgs('a.jpg', 'b.jpg').join(' '), /scale=960:540.*scale=960:540/)
})

test('a 1080x1920 preview with text near the top edge is read upright, not squashed', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-qa-size-'))
  const jpg = path.join(dir, 'tall.jpg')
  // one white block across the top 2% of a dark 1080x1920 frame
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x202030:s=1080x1920:d=1', '-vf', 'drawbox=x=100:y=0:w=880:h=40:color=white:t=fill', '-frames:v', '1', '-y', jpg])
  assert.equal(r.status, 0, String(r.stderr))
  const E = qaForFrame(qa, { width: 1080, height: 1920 }).edgeText
  const rgb = await rgbFrame(jpg, { w: E.w, h: E.h })
  assert.equal(rgb.length, 270 * 480 * 3)
  const ink = edgeInk(rgb, E.w, E.h, E)
  assert.ok(ink.top > E.limit, `top ${ink.top}`)
  assert.ok(ink.left <= E.limit && ink.right <= E.limit, JSON.stringify(ink))
})

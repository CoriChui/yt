// yt motion scale-check: a card drawn at 2x and shrunk must match the card drawn at 1x. A position or size left in design
// units shows up as a frame that differs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseTimes, scaleCheck } from '../lib/scale-check.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'scale-card.mjs')
const has = b => spawnSync(b, ['-version']).status === 0
const opts = { run: [process.execPath, script], design: { width: 320, height: 180 }, times: [0.5, 1.5] }

test('times: a range or a list', () => {
  assert.deepEqual(parseTimes('0:1:0.5'), [0, 0.5, 1])
  assert.deepEqual(parseTimes('0.5,2'), [0.5, 2])
  assert.throws(() => parseTimes('a'), /times/)
})

test('a card that scales every position matches at 2x', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 60000 }, () => {
  assert.deepEqual(scaleCheck(opts), [])
})

test('a flash placed in design units differs at 2x, and the frames before it do not', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 60000 }, () => {
  const bad = scaleCheck({ ...opts, env: { CARD_BUG: 'flash' } })
  assert.deepEqual(bad.map(b => b.t), [1.5])
  assert.ok(bad[0].share > 0.002, String(bad[0].share))
})

test('the command: exit 0 and a summary when the frames match, exit 1 and the frame when not', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 60000 }, () => {
  const motion = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'motion.mjs')
  const go = env => spawnSync(process.execPath, [motion, 'scale-check', '0.5,1.5', '--design', '320x180', '--', process.execPath, script], { encoding: 'utf8', env: { ...process.env, ...env } })
  const ok = go({})
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /2 frames match at 1x and 2x/)
  const bad = go({ CARD_BUG: 'flash' })
  assert.equal(bad.status, 1)
  assert.match(bad.stdout, /scale-card\.mjs at 1\.5 s: the 4K draw differs/)
  assert.equal(spawnSync(process.execPath, [motion, 'scale-check', '0.5'], { encoding: 'utf8' }).status, 1)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { decideRead, imageSize, MAX_PIXELS } from '../lib/image-gate.mjs'

const guard = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs')

function dir(t) {
  const d = mkdtempSync(join(tmpdir(), 'yt-image-gate-'))
  t.after(() => spawnSync('rm', ['-rf', d]))
  return d
}
// a real picture from ffmpeg, so the header parse is checked against a real encoder
function picture(d, name, w, h) {
  const f = join(d, name)
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=red:s=${w}x${h}`, '-frames:v', '1', f])
  assert.equal(r.status, 0, r.stderr?.toString())
  return f
}

test('the size of a PNG, a JPEG and a WebP is read from the first bytes', (t) => {
  const d = dir(t)
  assert.deepEqual(imageSize(picture(d, 'a.png', 1920, 1080)), { width: 1920, height: 1080 })
  assert.deepEqual(imageSize(picture(d, 'a.jpg', 640, 360)), { width: 640, height: 360 })
  // this ffmpeg has no WebP encoder: an extended (VP8X) header written by hand, sizes stored minus one
  const webp = Buffer.alloc(40)
  webp.write('RIFF', 0); webp.writeUInt32LE(32, 4); webp.write('WEBPVP8X', 8); webp.writeUInt32LE(10, 16)
  webp.writeUIntLE(1279, 24, 3); webp.writeUIntLE(1999, 27, 3)
  writeFileSync(join(d, 'a.webp'), webp)
  assert.deepEqual(imageSize(join(d, 'a.webp')), { width: 1280, height: 2000 })
  writeFileSync(join(d, 'x.png'), 'not a picture')
  assert.equal(imageSize(join(d, 'x.png')), null)
})

test('a helper agent may not read a picture with more pixels than 1280x720; a small one, a wide strip, a main session and other files go through', (t) => {
  const d = dir(t)
  const big = picture(d, 'still.png', 1920, 1080)
  const tall = picture(d, 'tall.jpg', 720, 1290)
  const ok = picture(d, 'ok.png', 1280, 720)
  const strip = picture(d, 'strip.png', 1920, 360)
  assert.equal(1280 * 720, MAX_PIXELS)
  const agent = (file_path) => decideRead({ agent_id: 'a1', tool_input: { file_path } })
  const v = agent(big)
  assert.equal(v.decision, 'deny')
  assert.match(v.reason, /1920x1080 is more pixels than a 1280x720 frame.*sips -Z 1280 '.*still\.png' --out '.*still-small\.png'/)
  assert.equal(agent(tall).decision, 'deny')
  assert.equal(agent(ok).decision, 'allow')
  assert.equal(agent(strip).decision, 'allow')
  assert.equal(agent(join(d, 'notes.md')).decision, 'allow')
  assert.equal(agent(join(d, 'missing.png')).decision, 'allow')
  assert.equal(decideRead({ tool_input: { file_path: big } }).decision, 'allow')
})

test('the guard denies the big read through PreToolUse, in any folder', (t) => {
  const d = dir(t)
  const big = picture(d, 'still.png', 1920, 1080)
  const run = (input) => spawnSync(process.execPath, [guard, 'pre-read'], { input: JSON.stringify({ cwd: d, ...input }), encoding: 'utf8' })
  const j = JSON.parse(run({ agent_id: 'a1', tool_input: { file_path: big } }).stdout)
  assert.equal(j.hookSpecificOutput.permissionDecision, 'deny')
  assert.equal(run({ tool_input: { file_path: big } }).stdout, '')
})

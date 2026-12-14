// A designed shot over game footage carries that footage's sound (lib/hf-shot.mjs gameSound, muxSound, ensureGameSound).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { ensureGameSound, gameSound, hasSound, muxSound } from '../lib/hf-shot.mjs'

const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const skip = haveFfmpeg ? false : 'ffmpeg is not installed'
const made = []
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-gamesound-'))); made.push(d); return d }
process.on('exit', () => made.forEach(d => fs.rmSync(d, { recursive: true, force: true })))
const ff = args => assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', ...args]).status, 0)
const picture = f => ff(['-f', 'lavfi', '-i', 'color=c=gray:s=64x36:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', f])
const withSound = f => ff(['-f', 'lavfi', '-i', 'color=c=gray:s=64x36:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f])
const seconds = f => Number(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout)

test('gameSound: the footage in `video` is the sound, `sound` names a source window, false is silent', () => {
  assert.deepEqual(gameSound({ video: '_assets/a.mp4' }), { media: '_assets/a.mp4', from: 0, rate: 1 })
  assert.deepEqual(gameSound({ video: '_assets/a.mp4', rate: 2 }), { media: '_assets/a.mp4', from: 0, rate: 2 })
  assert.deepEqual(gameSound({ video: '_assets/clip.mp4', sound: { file: '_assets/src.mp4', from: 12.5 } }), { media: '_assets/src.mp4', from: 12.5, rate: 1 })
  assert.equal(gameSound({ video: '_assets/a.mp4', sound: false }), null)
  assert.equal(gameSound({ seconds: 3, marks: [] }), null)
})

test('muxSound starts at `from` in the source', { skip }, () => {
  const dir = tmp()
  const pic = path.join(dir, 'pic.mp4'); picture(pic)
  const src = path.join(dir, 'src.mp4'); withSound(src)
  const out = path.join(dir, 'out.mp4')
  assert.equal(muxSound({ video: pic, media: src, from: 1, seconds: 2, out }), true)
  assert.equal(hasSound(out), true)
  assert.ok(Math.abs(seconds(out) - 2) < 0.15, `sound runs ${seconds(out)} s`)
})

test('ensureGameSound adds the sound to a kept silent render once, and leaves other shots alone', { skip }, () => {
  const dir = tmp()
  const pub = path.join(dir, 'pub'); fs.mkdirSync(path.join(pub, '_assets'), { recursive: true })
  withSound(path.join(pub, '_assets', 'foot.mp4'))
  const file = path.join(dir, 'shot.mp4'); picture(file)
  assert.equal(hasSound(file), false)
  assert.equal(ensureGameSound({ file, props: { video: '_assets/foot.mp4' }, publicDir: pub, seconds: 2 }), true)
  assert.equal(hasSound(file), true)
  assert.equal(ensureGameSound({ file, props: { video: '_assets/foot.mp4' }, publicDir: pub, seconds: 2 }), false)
  const card = path.join(dir, 'card.mp4'); picture(card)
  assert.equal(ensureGameSound({ file: card, props: { seconds: 2 }, publicDir: pub, seconds: 2 }), false)
  assert.equal(hasSound(card), false)
  assert.deepEqual(fs.readdirSync(dir).filter(f => f.includes('.sound')), [])
})

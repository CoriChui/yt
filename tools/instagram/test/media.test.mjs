// The file check: a good Short passes, each Instagram limit has its own refusal, moov placement is read from the box headers.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { check, moovFirst, probe } from '../lib/media.mjs'

const GOOD = { container: 'mov,mp4,m4a,3gp,3g2,mj2', sec: 30, bytes: 20e6, video: { codec: 'h264', width: 1080, height: 1920, fps: 30, pixFmt: 'yuv420p', fieldOrder: 'progressive' }, audio: { codec: 'aac', hz: 48000, channels: 2 } }
const bad = (over, opts) => check({ ...GOOD, ...over, video: { ...GOOD.video, ...(over.video ?? {}) }, audio: over.audio === null ? null : { ...GOOD.audio, ...(over.audio ?? {}) } }, opts)

test('a 1080x1920 H.264/AAC Short passes', () => {
  assert.deepEqual(check(GOOD), { errors: [], warnings: [] })
})

test('each limit has a refusal that says the number', () => {
  const cases = [
    [{ video: { codec: 'vp9' } }, /vp9; Instagram takes H.264 or HEVC/],
    [{ video: { width: 1920, height: 1080 } }, /9:16/],
    [{ video: { width: 2160, height: 3840 } }, /2160px/],
    [{ video: { fps: 24 / 1.001 * 0.9 } }, /frame rate/],
    [{ video: { fps: 120 } }, /frame rate/],
    [{ video: { pixFmt: 'yuv444p' } }, /4:2:0/],
    [{ video: { fieldOrder: 'tt' } }, /interlaced/],
    [{ sec: 2 }, /3 s at least/],
    [{ sec: 16 * 60 }, /15 minutes at most/],
    [{ bytes: 301 * 1048576 }, /300 MB at most/],
    [{ audio: { codec: 'mp3' } }, /AAC/],
    [{ audio: { hz: 96000 } }, /96000 Hz/],
    [{ audio: { channels: 6 } }, /6 channels/],
    [{ container: 'matroska,webm' }, /MP4 or MOV/],
  ]
  for (const [over, re] of cases) assert.match(bad(over).errors.join('\n'), re, JSON.stringify(over))
})

test('no audio is a warning, not an error; a moov box at the end is an error with the fix', () => {
  const r = bad({ audio: null })
  assert.deepEqual(r.errors, [])
  assert.match(r.warnings[0], /no audio/)
  assert.match(bad({}, { moovAtFront: false }).errors[0], /faststart/)
})

test('moovFirst reads the top-level boxes', () => {
  const box = (type, size) => { const b = Buffer.alloc(size); b.writeUInt32BE(size, 0); b.write(type, 4, 'latin1'); return b }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'igm-'))
  const front = path.join(dir, 'f.mp4')
  const back = path.join(dir, 'b.mp4')
  fs.writeFileSync(front, Buffer.concat([box('ftyp', 24), box('moov', 100), box('mdat', 500)]))
  fs.writeFileSync(back, Buffer.concat([box('ftyp', 24), box('mdat', 500), box('moov', 100)]))
  assert.equal(moovFirst(front), true)
  assert.equal(moovFirst(back), false)
})

test('probe turns ffprobe JSON into the plain object', () => {
  const out = JSON.stringify({ format: { format_name: 'mov,mp4', duration: '12.5', size: '1000' }, streams: [{ codec_type: 'video', codec_name: 'h264', width: 1080, height: 1920, avg_frame_rate: '30000/1001', pix_fmt: 'yuv420p', field_order: 'progressive' }, { codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', channels: 2 }] })
  const p = probe('x.mp4', (cmd, args) => { assert.equal(cmd, 'ffprobe'); return { status: 0, stdout: out } })
  assert.equal(p.sec, 12.5)
  assert.equal(p.bytes, 1000)
  assert.ok(Math.abs(p.video.fps - 29.97) < 0.01)
  assert.deepEqual(p.audio, { codec: 'aac', hz: 48000, channels: 2 })
  assert.throws(() => probe('x.mp4', () => ({ error: new Error('ENOENT') })), /ffprobe not found/)
})

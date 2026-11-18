// The shared take recorder: a take streams to disk, lands as a new numbered WAV, is never written over, is locked through the
// given function, and a take left open is saved on recovery (once). No mic: the samples are generated.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { createTakeRecorder } from '../lib/take-recorder.mjs'

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg'
const tone = (sec) => {
  const x = new Float32Array(Math.round(48000 * sec))
  for (let i = 0; i < x.length; i++) x[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / 48000)
  return Buffer.from(x.buffer)
}
const dirs = () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-rec-')))
  return { takes: path.join(d, 'takes'), openDir: path.join(d, 'open') }
}

test('a take is saved as a new locked wav and never written over', { skip }, async () => {
  const d = dirs()
  const locked = []
  const saved = []
  const rec = createTakeRecorder({ ...d, lock: (f) => (locked.push(f), { ok: true }), onSaved: (i) => saved.push(i) })
  const a = rec.start(3.5)
  rec.append(a, tone(1))
  assert.equal(await rec.finish(a), 'seg-0001.wav')
  const b = rec.start(0)
  rec.append(b, tone(1))
  assert.equal(await rec.finish(b), 'seg-0002.wav')
  assert.deepEqual(fs.readdirSync(d.takes).sort(), ['seg-0001.wav', 'seg-0002.wav'])
  assert.equal(locked.length, 2)
  assert.equal(saved[0].offset, 3.5)
  assert.ok(Math.abs(saved[0].dur - 1) < 0.01)
  assert.deepEqual(fs.readdirSync(d.openDir), [], 'the raw stream is removed once the take is saved')
})

test('under half a second is not a take', { skip }, async () => {
  const d = dirs()
  const rec = createTakeRecorder({ ...d, lock: () => ({ ok: true }) })
  const a = rec.start(0)
  rec.append(a, tone(0.2))
  assert.equal(await rec.finish(a), null)
  assert.deepEqual(fs.readdirSync(d.takes), [])
})

test('a take left open is saved on recovery, once', { skip }, async () => {
  const d = dirs()
  const first = createTakeRecorder({ ...d, lock: () => ({ ok: true }) })
  const a = first.start(7)
  first.append(a, tone(1))
  await new Promise((r) => setTimeout(r, 50)) // the process "stops" here, the stream is left in openDir
  const saved = []
  const again = createTakeRecorder({ ...d, lock: () => ({ ok: true }), onSaved: (i) => saved.push(i) })
  again.recoverOpen()
  assert.equal(saved.length, 1)
  assert.equal(saved[0].offset, 7)
  assert.equal(fs.readdirSync(d.takes).length, 1)
  again.recoverOpen()
  assert.equal(fs.readdirSync(d.takes).length, 1)
})

test('append to a take that is not open says so', () => {
  const d = dirs()
  const rec = createTakeRecorder({ ...d, lock: () => ({ ok: true }) })
  assert.equal(rec.append(99, Buffer.alloc(4)), false)
})

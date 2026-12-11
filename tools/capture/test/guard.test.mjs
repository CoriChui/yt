// The guards of a replay capture: end detection, the end line, the encoder that dies, the file preload, the queue wait,
// and the check that a moment's subject is in the camera's frame.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { endLine, endWatch, openEncoder, parsePreload, waitForLine } from '../lib/guard.mjs'
import { parseEvents, summarize, verifyMoments } from '../lib/verify.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'))

test('end watch: N identical frames in a row end the capture, a changing frame resets it', () => {
  const w = endWatch({ frozenFrames: 3, stallReads: 100 })
  const A = Buffer.from('a')
  const B = Buffer.from('b')
  assert.equal(w.frame(A), null)
  assert.equal(w.frame(A), null)
  assert.equal(w.frame(B), null)
  assert.equal(w.frame(B), null)
  assert.equal(w.frame(B), 'frozen')
})

test('end watch: a clock that stops advancing ends it, one that moves does not', () => {
  const w = endWatch({ frozenFrames: 1000, stallReads: 3 })
  assert.equal(w.clock(10), null)
  assert.equal(w.clock(10), null)
  assert.equal(w.clock(11), null)
  assert.equal(w.clock(11), null)
  assert.equal(w.clock(11), null)
  assert.equal(w.clock(11), 'stalled')
  // a failed read (null) counts as no movement
  const x = endWatch({ frozenFrames: 1000, stallReads: 2 })
  x.clock(5)
  x.clock(null)
  assert.equal(x.clock(null), 'stalled')
})

test('the end line names the status, the game second, the frame and the reason', () => {
  assert.equal(endLine({ status: 'ok', reason: 'game-end', game: 838, frame: 4200 }), 'capture end: ok, ended at game 838 s (frame 4200) by game-end')
  assert.match(endLine({ status: 'failed', reason: 'encoder-died', game: 12, frame: 3, error: 'ffmpeg exited 1' }), /failed.*by encoder-died.*ffmpeg exited 1/)
})

test('an encoder that dies is noticed: writes after it stop, nothing throws EPIPE, and end() says why', async () => {
  // a "ffmpeg" that quits at once
  const enc = openEncoder(() => spawn('sh', ['-c', 'exit 3'], { stdio: ['pipe', 'inherit', 'inherit'] }), 'x.mp4')
  await new Promise((r) => setTimeout(r, 100))
  for (let i = 0; i < 50; i++) await enc.write(Buffer.alloc(65536, 1))
  assert.equal(enc.dead(), true)
  await assert.rejects(enc.end(), /exited 3/)
})

test('an encoder that works takes frames and ends clean', async () => {
  const enc = openEncoder(() => spawn('cat', [], { stdio: ['pipe', 'ignore', 'inherit'] }), 'x.mp4')
  await enc.write(Buffer.from('frame'))
  assert.equal(enc.dead(), false)
  await enc.end()
})

test('preload: file, file=name, remove', () => {
  assert.deepEqual(parsePreload('/a/b/rulescd.ini'), { file: '/a/b/rulescd.ini', name: 'rulescd.ini' })
  assert.deepEqual(parsePreload('/a/b/x.ini=rulescd.ini'), { file: '/a/b/x.ini', name: 'rulescd.ini' })
  assert.deepEqual(parsePreload('none=rulescd.ini'), { file: null, name: 'rulescd.ini' })
  assert.throws(() => parsePreload('none'), /name/)
  assert.throws(() => parsePreload(''), /preload/)
})

test('waitForLine: finds a new line, ignores lines before the start, gives up at the deadline', async () => {
  const d = tmp()
  const f = path.join(d, 'q.log')
  fs.writeFileSync(f, 'old: end\nmore\n')
  const sleeps = []
  const sleep = async (ms) => { sleeps.push(ms); if (sleeps.length === 2) fs.appendFileSync(f, '=== dogs end\n') }
  const got = await waitForLine(f, '=== dogs end', { fromEnd: true, pollMs: 10, sleep })
  assert.equal(got.line, '=== dogs end')
  assert.equal(got.at, 3)
  // from the start, an old line counts
  assert.equal((await waitForLine(f, 'old: end', { pollMs: 10, sleep })).at, 1)
  // a file that appears later is waited for
  await assert.rejects(waitForLine(path.join(d, 'none.log'), 'x', { pollMs: 10, sleep: async () => {}, maxPolls: 3 }), /gave up/)
})

test('verify: a moment is in frame when the aimed camera box holds the subject, by share of its window', () => {
  const log = { fps: 25, endGame: 100, aims: [{ estGame: 10, rx: 50, ry: 50 }, { estGame: 40, rx: 80, ry: 80 }] }
  const box = { halfU: 10, halfV: 8 }
  const res = verifyMoments(log, [
    { id: 'near', t0: 12, t1: 20, rx: 53, ry: 51 },
    { id: 'forest', t0: 12, t1: 20, rx: 90, ry: 20 },
    { id: 'half', t0: 30, t1: 50, rx: 50, ry: 50 },
    { id: 'after-end', t0: 120, t1: 130, rx: 50, ry: 50 },
    { id: 'walks', t0: 41, t1: 45, track: [{ t: 41, rx: 80, ry: 80 }, { t: 45, rx: 120, ry: 80 }] },
  ], box)
  const by = Object.fromEntries(res.map((r) => [r.id, r]))
  assert.equal(by.near.inFrame, 'yes')
  assert.equal(by.forest.inFrame, 'no')
  assert.equal(by.forest.share, 0)
  assert.equal(by.half.inFrame, 'partial')
  assert.ok(by.half.share > 0.4 && by.half.share < 0.6)
  assert.equal(by['after-end'].inFrame, 'no')
  assert.match(by['after-end'].note, /not filmed/)
  assert.equal(by.walks.inFrame, 'partial')
  assert.deepEqual(summarize(res), { yes: 1, partial: 2, no: 2 })
})

test('verify: events file lines, and a bad line names its number', () => {
  assert.equal(parseEvents('{"id":"a","t0":1,"t1":2,"rx":1,"ry":1}\n\n').length, 1)
  assert.throws(() => parseEvents('{"id":"a","t0":1}\n'), /line 1/)
  assert.throws(() => parseEvents('nope\n'), /line 1/)
})

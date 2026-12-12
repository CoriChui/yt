import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { rifeArgs, rifeSpeed, wantsRife } from '../lib/retime.mjs'
import { readCut } from '../lib/cut.mjs'

test('wantsRife: slowed footage only, and rife: false or the video setting turns it off', () => {
  assert.equal(wantsRife({ kind: 'clip', speed: 0.5 }), true)
  assert.equal(wantsRife({ kind: 'clip', speed: 1 }), false)
  assert.equal(wantsRife({ kind: 'clip', speed: 2 }), false)
  assert.equal(wantsRife({ kind: 'clip' }), false)
  assert.equal(wantsRife({ kind: 'placeholder', speed: 0.5 }), false)
  assert.equal(wantsRife({ kind: 'clip', speed: 0.5, rife: false }), false)
  assert.equal(wantsRife({ kind: 'clip', speed: 0.5 }, { enabled: false }), false)
})

test('rifeArgs passes the piece and the video tuning to yt rife retime --cache', () => {
  const a = rifeArgs({ src: '/r.mp4', inSec: 3, durSec: 2, speed: 0.5, dir: '/o/rife', settings: { model: 'rife-v4.6', workers: 2, jumpDiff: 7, repeatPx: 3 } })
  assert.match(a[0], /tools\/rife\/rife\.mjs$/)
  assert.deepEqual(a.slice(1), ['retime', '/r.mp4', '--cache', '/o/rife', '--in', '3', '--dur', '2', '--speed', '0.5', '--model', 'rife-v4.6', '--workers', '2', '--jump', '7'])
})

test('rifeSpeed returns the printed file, and null with a warning when the program fails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rife-hook-'))
  const made = path.join(dir, 'k.mp4')
  fs.writeFileSync(made, '')
  const ok = rifeSpeed({ src: '/r.mp4', inSec: 0, durSec: 1, speed: 0.5, dir, spawn: () => ({ status: 0, stdout: `made\n${made}\n`, stderr: '' }) })
  assert.equal(ok, made)
  const warns = []
  const bad = rifeSpeed({ src: '/r.mp4', inSec: 0, durSec: 1, speed: 0.5, dir, what: 'beat 3', spawn: () => ({ status: 1, stdout: '', stderr: 'yt rife: RIFE is not ready' }), warn: (m) => warns.push(m) })
  assert.equal(bad, null)
  assert.match(warns[0], /beat 3: no RIFE frames.*not ready.*yt rife install/)
})

test('readCut keeps rife: false and rejects a non-boolean', () => {
  const base = { media: { A: '/a.mp4' }, beats: [{ label: 'x', src: 'A', in: 0, dur: 1, speed: 0.5, rife: false }] }
  assert.equal(readCut(base).beats[0].rife, false)
  assert.throws(() => readCut({ ...base, beats: [{ ...base.beats[0], rife: 'no' }] }), /rife must be true or false/)
})

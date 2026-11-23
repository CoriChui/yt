// gta6, 2026-11-23, owner: "there are many outlier noise in the voice tracks, find all of them and remove". 15 short
// clicks sat alone in the silence between read lines and showed as spikes on the Resolve timeline.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { writeWav } from '../../voice/lib/assemble.mjs'
import { findClicks, muteClicks } from '../lib/clicks.mjs'

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs')

const SR = 48000
const tone = (sec, amp = 0.3) => Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => amp * Math.sin(i / 7))
const quiet = (sec) => new Float32Array(Math.round(sec * SR))
const cat = (...xs) => { const out = new Float32Array(xs.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of xs) { out.set(x, o); o += x.length } return out }
const word = (start, end) => ({ word: 'w', start, end })

test('a short burst alone in silence and under no word is a click', () => {
  const x = cat(tone(1), quiet(0.45), tone(0.03, 0.2), quiet(0.6), tone(1))
  const c = findClicks(x, SR, [word(0, 1), word(2.08, 3.08)])
  assert.equal(c.length, 1)
  assert.ok(Math.abs(c[0].start - 1.45) < 0.015, `at ${c[0].start}`)
  assert.ok(c[0].end - c[0].start <= 0.05)
})

test('a short word in silence is not a click: words.json covers it', () => {
  const x = cat(tone(1), quiet(0.45), tone(0.2), quiet(0.6), tone(1))
  assert.equal(findClicks(x, SR, [word(0, 1), word(1.45, 1.65), word(2.25, 3.25)]).length, 0)
})

test('without words.json a short sound is still reported, so the check works on any voice file', () => {
  const x = cat(tone(1), quiet(0.45), tone(0.03, 0.2), quiet(0.6), tone(1))
  assert.equal(findClicks(x, SR, null).length, 1)
})

test('a sound close to the speech is part of it: a t or a breath right after the word', () => {
  const x = cat(tone(1), quiet(0.1), tone(0.03, 0.2), quiet(0.6), tone(1))
  assert.equal(findClicks(x, SR, null).length, 0)
})

test('a 3 ms click is found by its peak even when its 10 ms RMS is under the floor', () => {
  const blip = quiet(0.01); blip[100] = 0.02; blip[101] = -0.02
  const x = cat(tone(1), quiet(0.45), blip, quiet(0.6), tone(1))
  assert.equal(findClicks(x, SR, null).length, 1)
})

test('the faint noise a line trails off in is not sound, so the lull before a click still counts', () => {
  const trail = Float32Array.from({ length: Math.round(0.15 * SR) }, (_, i) => (i % 480 === 0 ? 0.006 : 0)) // peaks near -44 dB
  const x = cat(tone(1), trail, quiet(0.2), tone(0.03, 0.2), quiet(0.6), tone(1))
  assert.equal(findClicks(x, SR, null).length, 1)
})

test('muting zeroes each click 30 ms either side, sample-exactly, and touches nothing else', () => {
  const x = cat(tone(1), quiet(0.45), tone(0.03, 0.2), quiet(0.6), tone(1))
  const c = findClicks(x, SR, null)
  const y = muteClicks(x, SR, c)
  assert.equal(findClicks(y, SR, null).length, 0)
  assert.deepEqual(y.subarray(0, SR), x.subarray(0, SR))
  assert.deepEqual(y.subarray(y.length - SR), x.subarray(x.length - SR))
  assert.notEqual(y, x, 'a copy, never the input')
})

test('yt audio clicks lists the clicks by recording time and fails; --fix writes <stem>.declick.wav with none left', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-clicks-'))
  const root = join(dir, 'video')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') } }))
  writeWav(join(root, 'voice.wav'), cat(tone(1), quiet(0.45), tone(0.03, 0.2), quiet(0.6), tone(1)))
  writeFileSync(join(root, 'voice.words.json'), JSON.stringify([word(0, 1), word(2.08, 3.08)]))
  const run = (...a) => spawnSync(process.execPath, [cli, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  const r = run('clicks', 'voice.wav')
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stdout, /1 click in voice\.wav:\n  at recording 1\.4\d s/)
  const f = run('clicks', 'voice.wav', '--fix')
  assert.equal(f.status, 0, f.stdout + f.stderr)
  const out = join(dir, 'out', 'audio', 'voice.declick.wav')
  assert.ok(existsSync(out))
  const again = run('clicks', out, join(root, 'voice.words.json'))
  assert.equal(again.status, 0, again.stdout + again.stderr)
  assert.match(again.stdout, /no clicks/)
})

// yt capture stepped and sound: the plan, the checks, and one real headless run when there is a headless Chrome.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { chromePath } from '../../motion/lib/hf.mjs'
import { cuesOf, frameProblem, localUrl, mixCues, shotsProblems, ticksPerFrame } from '../lib/stepped.mjs'

const CAPTURE = fileURLToPath(new URL('../capture.mjs', import.meta.url))

test('a shots file is checked before anything runs, and only pages of this Mac are filmed', () => {
  assert.equal(localUrl('http://127.0.0.1:5199/x/', 'a.html?q=1'), 'http://127.0.0.1:5199/x/a.html?q=1')
  assert.equal(localUrl(undefined, 'https://example.com/'), null)
  const bad = shotsProblems({ shots: [{ id: 'A b', url: 'https://example.com', seconds: 0, actions: [{ t: 1 }] }] })
  assert.equal(bad.length, 4)
  assert.deepEqual(shotsProblems({ shots: [{ id: 'a', url: 'file:///x.html', seconds: 2, actions: [{ t: 0, press: 'h' }] }] }), [])
  assert.equal(shotsProblems({}).length, 1)
})

test('ticks: whole ones, none lost, at any speed', () => {
  assert.deepEqual(ticksPerFrame(3, { fps: 30 }), [2, 2, 2])
  assert.equal(ticksPerFrame(100, { fps: 24 }).reduce((a, b) => a + b, 0), 250)
  assert.equal(ticksPerFrame(60, { fps: 60, speed: 0.5 }).reduce((a, b) => a + b, 0), 30)
})

test('a frozen page is named', () => {
  assert.match(frameProblem(Array(60).fill('x')), /only 1 of 60/)
  assert.equal(frameProblem(Array.from({ length: 60 }, (_, i) => `${i}`)), null)
})

test('cues land at their time, loud ones are held under the peak, and a cue with no sound is named', () => {
  const cues = cuesOf([null, 'hit', [{ name: 'hit', gainDb: 20 }, 'gone']], 10)
  assert.deepEqual(cues.map((c) => [c.t, c.name]), [[0.1, 'hit'], [0.2, 'hit'], [0.2, 'gone']])
  const { samples, missing } = mixCues(cues, new Map([['hit', new Float32Array([0.5])]]), { seconds: 1, rate: 100 })
  assert.deepEqual([samples.length, missing], [100, ['gone']])
  assert.ok(samples[10] > 0 && samples[20] > samples[10] && Math.max(...samples) <= 10 ** (-1 / 20) + 1e-6)
})

test('one real run: a moving page passes, the same page twice gives the same clip, a frozen one is named', { skip: (!chromePath() || spawnSync('ffmpeg', ['-version']).status !== 0) && 'no headless Chrome or ffmpeg' }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-stepped-')))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }))
  fs.writeFileSync(path.join(dir, 'p.html'), '<body style="margin:0;background:#248"><canvas id=c width=320 height=180></canvas><script>const x=c.getContext("2d");let n=0;window.frames_=0;function f(t){window.frames_++;x.fillStyle="#248";x.fillRect(0,0,320,180);x.fillStyle="#fff";x.fillRect(t/10,20,40,40+Math.random()*40);window.cue=n++%5===0?"hit":null;if(!location.search)requestAnimationFrame(f)}requestAnimationFrame(f)</script>')
  const url = `file://${path.join(dir, 'p.html')}`
  const shot = (id, q = '') => ({ id, url: url + q, seconds: 0.5, log: 'window.cue' })
  fs.writeFileSync(path.join(dir, 'shots.json'), JSON.stringify({ width: 320, height: 180, fps: 30, seed: 3, shots: [shot('a'), shot('b'), shot('still', '?x=1')] }))
  const run = (...args) => spawnSync(process.execPath, [CAPTURE, ...args], { cwd: dir, encoding: 'utf8', timeout: 90000, env: { ...process.env, YT_PROJECT: '' } })
  const ok = run('stepped', 'shots.json', '--only', 'a,b')
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
  const out = path.join(dir, 'Movies', 'v', 'stepped')
  const info = (id) => JSON.parse(fs.readFileSync(path.join(out, `${id}.json`), 'utf8'))
  assert.deepEqual([info('a').frames, info('a').different, info('a').problem], [15, 15, null])
  assert.ok(fs.readFileSync(path.join(out, 'a.mp4')).equals(fs.readFileSync(path.join(out, 'b.mp4'))))
  assert.match(run('stepped', 'shots.json', '--only', 'a').stderr, /already filmed/)
  const still = run('stepped', 'shots.json', '--only', 'still')
  assert.equal(still.status, 1)
  assert.match(still.stdout, /frozen or black/)
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=f=440:d=0.1', path.join(dir, 'hit.wav')])
  fs.writeFileSync(path.join(dir, 'cues.json'), JSON.stringify({ hit: 'hit.wav' }))
  assert.match(run('sound', path.join(out, 'a.json'), '--cues', 'cues.json').stdout, /[1-9]\d* cues/)
})

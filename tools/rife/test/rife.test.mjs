import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cacheKey, fillPlan, jumpsFrom, outFrames, repeatCount, repeatFlags, retimePlan, tally } from '../lib/plan.mjs'
import { pinProblems, retime, retimeCached, findCached, fill, countRepeats } from '../lib/run.mjs'
import { install } from '../rife.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rife-test-'))

// a stand-in for rife-ncnn-vulkan: copies the -0 frame to -o and logs the alpha
function stub(dir) {
  const bin = path.join(dir, 'rife-stub')
  fs.writeFileSync(bin, `#!/bin/sh\nwhile [ $# -gt 0 ]; do case "$1" in -0) A="$2";; -o) O="$2";; -s) S="$2";; esac; shift 2; done\ncp "$A" "$O"\necho "$S" >> "${dir}/calls.log"\n`)
  fs.chmodSync(bin, 0o755)
  fs.mkdirSync(path.join(dir, 'rife-v4.6'), { recursive: true })
  return { YT_RIFE_BIN: bin, PATH: process.env.PATH, HOME: process.env.HOME }
}

const gray = (v, n = 16) => new Uint8Array(n).fill(v)

test('retimePlan: half speed blends every other frame, quarter speed three of four', () => {
  const half = retimePlan({ durSec: 1, speed: 0.5, fps: 10 })
  assert.equal(half.length, 20)
  assert.deepEqual(half.slice(0, 3), [{ j: 0, op: 'copy', a: 0 }, { j: 1, op: 'rife', a: 0, b: 1, alpha: 0.5 }, { j: 2, op: 'copy', a: 1 }])
  const q = tally(retimePlan({ durSec: 1, speed: 0.25, fps: 10 }))
  assert.deepEqual(q, { frames: 40, copy: 10, rife: 30, hold: 0 })
  assert.equal(outFrames(2, 0.5, 60), 240)
})

test('retimePlan holds across a jump and never reads past the last frame', () => {
  const p = retimePlan({ durSec: 0.4, speed: 0.5, fps: 10, jumps: new Set([1]) })
  assert.deepEqual(p.find((x) => x.j === 3), { j: 3, op: 'hold', a: 1 })
  const end = retimePlan({ durSec: 1, speed: 0.5, fps: 10, last: 5 })
  assert.ok(end.every((x) => (x.b ?? x.a) <= 5))
})

test('jumps and repeats from gray frames', () => {
  const g = [gray(10), gray(30), gray(200), gray(200)]
  assert.deepEqual([...jumpsFrom(g, 5)], [0, 1])
  assert.deepEqual([...jumpsFrom(g, 50)], [1])
  assert.deepEqual(repeatFlags(g), [false, false, false, true])
  assert.equal(repeatCount(g).repeated, 1)
})

test('fillPlan blends a short stall, holds a long pause and a jump', () => {
  // 10 fps; frames 1,2 repeat frame 0 (a stall), frame 3 is new
  const times = [0, 0.1, 0.2, 0.3, 0.4]
  const p = fillPlan({ times, flags: [false, true, true, false, false], fps: 10 })
  assert.deepEqual(p.map((x) => x.op), ['copy', 'rife', 'rife', 'copy', 'copy'])
  assert.equal(p[1].alpha, 0.3333)
  const long = fillPlan({ times, flags: [false, true, true, false, false], fps: 10, maxGap: 2 })
  assert.deepEqual(long.map((x) => x.op), ['copy', 'hold', 'hold', 'copy', 'copy'])
  const jump = fillPlan({ times, flags: [false, true, true, false, false], fps: 10, jumps: new Set([0]) })
  assert.equal(jump[1].op, 'hold')
})

test('cacheKey changes with every input that changes the picture', () => {
  const base = { source: 's', inSec: 1, durSec: 2, speed: 0.5, fps: '60/1', model: 'rife-v4.6', binary: 'h' }
  const k = cacheKey(base)
  assert.equal(cacheKey({ ...base, durSec: 3 }), k, 'the beat length is not part of the key')
  for (const [key, v] of Object.entries({ source: 't', inSec: 1.5, speed: 0.25, fps: '30/1', model: 'x', binary: 'g' })) assert.notEqual(cacheKey({ ...base, [key]: v }), k, key)
})

test('the pin reports missing files when nothing is installed', () => {
  const env = { YT_RIFE_HOME: tmp() }
  const p = pinProblems(env)
  assert.equal(p.length, 3)
  assert.match(p[0], /yt rife install/)
})

function clip(file, { secs = 1, fps = 10, audio = true } = {}) {
  const args = ['-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=64x36:rate=${fps}`]
  if (audio) args.push('-f', 'lavfi', '-i', 'sine=frequency=440')
  args.push('-t', String(secs), '-pix_fmt', 'yuv420p', ...(audio ? ['-c:a', 'aac'] : []), '-y', file)
  const r = spawnSync('ffmpeg', args)
  assert.equal(r.status, 0)
}

const probeFrames = (f) => Number(spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout.trim())
const hasAudio = (f) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout.trim() !== ''

test('retime with a stub model: doubles the frames, keeps sound, and the cache is reused', async () => {
  const dir = tmp()
  const env = stub(dir)
  const src = path.join(dir, 'src.mp4')
  clip(src, { secs: 2 })
  const out = path.join(dir, 'out.mp4')
  const r = await retime({ src, out, inSec: 0.5, durSec: 1, speed: 0.5, env })
  assert.equal(r.frames, 20)
  assert.equal(r.rife, 10)
  assert.equal(probeFrames(out), 20)
  assert.ok(hasAudio(out))
  assert.equal(fs.readFileSync(path.join(dir, 'calls.log'), 'utf8').trim().split('\n').length, 10)
  const cache = path.join(dir, 'cache')
  const a = await retimeCached({ src, dir: cache, inSec: 0.5, durSec: 1, speed: 0.5, env })
  const b = await retimeCached({ src, dir: cache, inSec: 0.5, durSec: 1, speed: 0.5, env })
  assert.equal(a.cached, false)
  assert.equal(b.cached, true)
  assert.equal(a.out, b.out)
  assert.ok(!fs.readdirSync(dir).some((f) => f.startsWith('.rife-')), 'work folder removed')
})

test('fill with a stub model finds the stalled frames', async () => {
  const dir = tmp()
  const env = stub(dir)
  const src = path.join(dir, 'stall.mp4')
  // every frame shown twice: half the frames repeat
  const r0 = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x36:rate=5', '-vf', 'fps=10', '-t', '1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-qp', '0', '-y', src])
  assert.equal(r0.status, 0)
  const before = countRepeats(src)
  assert.ok(before.repeated >= 4, `repeated ${before.repeated}`)
  const r = await fill({ src, out: path.join(dir, 'filled.mp4'), env })
  // the last frame repeats too, with no new frame after it to blend towards: it stays a copy
  assert.equal(r.rife, before.repeated - 1)
  assert.equal(probeFrames(path.join(dir, 'filled.mp4')), 10)
})

test('install says installed when the pin matches, and rejects files that do not', () => {
  const home = tmp()
  const lines = []
  // a zip with the right layout but the wrong bytes
  const stage = path.join(home, 'stage', 'rife-ncnn-vulkan-20221029-macos')
  fs.mkdirSync(path.join(stage, 'rife-v4.6'), { recursive: true })
  for (const f of ['rife-ncnn-vulkan', 'rife-v4.6/flownet.bin', 'rife-v4.6/flownet.param']) fs.writeFileSync(path.join(stage, f), 'x')
  const zip = path.join(home, 'r.zip')
  assert.equal(spawnSync('zip', ['-qr', zip, 'rife-ncnn-vulkan-20221029-macos'], { cwd: path.dirname(stage) }).status, 0)
  assert.throws(() => install({ zip, env: { YT_RIFE_HOME: path.join(home, 'inst') }, log: (l) => lines.push(l) }), /do not match the pin/)
})

const calls = (dir) => (fs.existsSync(path.join(dir, 'calls.log')) ? fs.readFileSync(path.join(dir, 'calls.log'), 'utf8').trim().split('\n').length : 0)

test('a beat made shorter or the same length again reuses the cached piece and runs no model', async () => {
  const dir = tmp()
  const env = stub(dir)
  const src = path.join(dir, 'src.mp4')
  clip(src, { secs: 3 })
  const cache = path.join(dir, 'cache')
  const a = await retimeCached({ src, dir: cache, inSec: 0.5, durSec: 1, speed: 0.5, env })
  assert.equal(a.cached, false)
  const made = calls(dir)
  assert.ok(made >= 10)
  // 3 source frames shorter: 0.7 s of source at half speed = 14 frames
  const b = await retimeCached({ src, dir: cache, inSec: 0.5, durSec: 0.7, speed: 0.5, env })
  assert.equal(b.cached, true)
  assert.equal(calls(dir), made, 'no model call')
  assert.equal(probeFrames(b.out), 14)
  assert.ok(hasAudio(b.out))
  const c = await retimeCached({ src, dir: cache, inSec: 0.5, durSec: 1, speed: 0.5, env })
  assert.equal(c.cached, true)
  assert.equal(probeFrames(c.out), 20)
  assert.equal(calls(dir), made)
  assert.equal(findCached({ src, dir: cache, inSec: 0.5, durSec: 0.7, speed: 0.5, env }) !== null, true)
})

test('a beat that grows past the cached margin, or another in point or speed, makes a new piece', async () => {
  const dir = tmp()
  const env = stub(dir)
  const src = path.join(dir, 'src.mp4')
  clip(src, { secs: 6 })
  const cache = path.join(dir, 'cache')
  await retimeCached({ src, dir: cache, inSec: 0, durSec: 1, speed: 0.5, env })
  assert.equal(findCached({ src, dir: cache, inSec: 0, durSec: 4, speed: 0.5, env }), null)
  const grown = await retimeCached({ src, dir: cache, inSec: 0, durSec: 4, speed: 0.5, env })
  assert.equal(grown.cached, false)
  assert.equal(probeFrames(grown.out), 80)
  assert.equal((await retimeCached({ src, dir: cache, inSec: 0, durSec: 3, speed: 0.5, env })).cached, true)
  assert.equal((await retimeCached({ src, dir: cache, inSec: 1, durSec: 1, speed: 0.5, env })).cached, false)
  assert.equal((await retimeCached({ src, dir: cache, inSec: 0, durSec: 1, speed: 0.25, env })).cached, false)
})

test('retimeCached clears old work folders left by a killed run, and keeps young ones', async () => {
  const dir = tmp()
  const env = stub(dir)
  const src = path.join(dir, 'src.mp4')
  clip(src, { secs: 2 })
  const cache = path.join(dir, 'cache')
  fs.mkdirSync(path.join(cache, '.rife-old-abc'), { recursive: true })
  fs.mkdirSync(path.join(cache, '.rife-new-abc'), { recursive: true })
  const old = new Date(Date.now() - 48 * 3600e3)
  fs.utimesSync(path.join(cache, '.rife-old-abc'), old, old)
  await retimeCached({ src, dir: cache, inSec: 0, durSec: 1, speed: 0.5, env })
  assert.ok(!fs.existsSync(path.join(cache, '.rife-old-abc')))
  assert.ok(fs.existsSync(path.join(cache, '.rife-new-abc')))
})

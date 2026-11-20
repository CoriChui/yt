import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { ensureProxy, proxyArgs, proxyDir, proxyFile, proxyStill, stillArgs } from '../lib/proxy.mjs'
import { ffFixture } from '../../core/test/ff-fixture.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-proxy-')))
// the heavy slot is skipped in these runs (the lock has its own tests)
const env = (dir) => ({ YT_PROXY_DIR: dir, YT_HEAVY_LOCK_HELD: '1' })
const source = (dir, w = 640, h = 360, fps = 60) => {
  const f = path.join(dir, `src-${w}x${h}.mp4`)
  ffFixture(['-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=${fps}:duration=2`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-g', '120', f])
  return f
}
const probe = (f, entries, extra = []) => spawnSync('ffprobe', ['-v', 'error', ...extra, '-show_entries', entries, '-of', 'default=nw=1', f], { encoding: 'utf8' }).stdout

test('the proxy folder is YT_PROXY_DIR, else under the Movies cache', () => {
  assert.equal(proxyDir({ YT_PROXY_DIR: '/x/p' }, '/h'), '/x/p')
  assert.equal(proxyDir({}, '/h'), '/h/Movies/yt/_cache/proxies')
})

test('the proxy name follows path, size and change time', () => {
  const d = tmp()
  const f = path.join(d, 'a.mp4')
  fs.writeFileSync(f, 'one')
  const e = env(path.join(d, 'p'))
  const a = proxyFile(f, { env: e })
  assert.equal(proxyFile(f, { env: e }), a)
  fs.utimesSync(f, new Date(), new Date(Date.now() + 5000))
  assert.notEqual(proxyFile(f, { env: e }), a)
  const b = proxyFile(f, { env: e })
  fs.writeFileSync(f, 'longer content')
  assert.notEqual(proxyFile(f, { env: e }), b)
})

test('the proxy arguments: 360 short side, 30 fps, all-intra, no sound, small decoder cap', () => {
  const a = proxyArgs('in.mp4', 'out.mp4').join(' ')
  assert.match(a, /-g 1 -bf 0/)
  assert.match(a, /fps=30/)
  assert.match(a, /-an/)
  assert.match(a, /-threads 4 -i in\.mp4/)
})

test('a real proxy of a 60 fps source is 360 high, 30 fps, every frame a keyframe, and is reused after', () => {
  const d = tmp()
  const src = source(d, 1280, 720)
  const e = env(path.join(d, 'p'))
  const first = ensureProxy(src, { env: e })
  assert.equal(first.built, true)
  assert.match(probe(first.file, 'stream=width,height,r_frame_rate'), /width=640\nheight=360\nr_frame_rate=30\/1/)
  const keys = probe(first.file, 'frame=key_frame', ['-select_streams', 'v']).match(/key_frame=1/g)?.length
  const all = probe(first.file, 'frame=key_frame', ['-select_streams', 'v']).match(/key_frame=/g)?.length
  assert.equal(keys, all)
  assert.equal(all, 60)
  const mtime = fs.statSync(first.file).mtimeMs
  const second = ensureProxy(src, { env: e, run: () => assert.fail('built twice') })
  assert.equal(second.built, false)
  assert.equal(second.file, first.file)
  assert.equal(fs.statSync(second.file).mtimeMs, mtime)
})

test('a portrait source keeps its shape at a 360 short side', () => {
  const d = tmp()
  const src = source(d, 720, 1280, 30)
  const { file } = ensureProxy(src, { env: env(path.join(d, 'p')) })
  assert.match(probe(file, 'stream=width,height'), /width=360\nheight=640/)
})

test('a picture is its own proxy, and a missing source says so', () => {
  const d = tmp()
  const img = path.join(d, 'a.png')
  fs.writeFileSync(img, 'x')
  assert.deepEqual(ensureProxy(img, { env: env(d), run: () => assert.fail('no build') }), { file: img, built: false })
  assert.throws(() => ensureProxy(path.join(d, 'nope.mp4'), { env: env(d) }), /not there/)
})

test('a failed build leaves no proxy and no part file', () => {
  const d = tmp()
  const src = path.join(d, 'bad.mp4')
  fs.writeFileSync(src, 'not a video')
  const p = path.join(d, 'p')
  assert.throws(() => ensureProxy(src, { env: env(p) }), /failed/)
  assert.deepEqual(fs.readdirSync(p), [])
})

test('a still seeks before the input and reads one frame', () => {
  const a = stillArgs('p.mp4', 3.5, 'o.jpg', { width: 480 })
  assert.ok(a.indexOf('-ss') < a.indexOf('-i'))
  assert.deepEqual(a.slice(a.indexOf('-frames:v'), a.indexOf('-frames:v') + 2), ['-frames:v', '1'])
  assert.ok(!stillArgs('a.png', 1, 'o.jpg').includes('-ss'))
})

test('a real still comes from the proxy at the asked size', () => {
  const d = tmp()
  const src = source(d, 1280, 720)
  const out = proxyStill(src, 1.2, path.join(d, 's', 'one.jpg'), { env: env(path.join(d, 'p')), width: 320 })
  assert.match(probe(out, 'stream=width,height'), /width=320\nheight=180/)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cropOrigin, cropSize, fillMissing, findHero, parseKey, parseOffset, parseRect, smoothPath } from '../lib/track.mjs'
import { main } from '../zoom.mjs'

const W = 320
const H = 180
const FPS = 10
const N = 50
const KEY = 'r:200-255,g:60-170,b:0-90'

// a grey frame with a 14x14 orange square whose top-left is (x, y)
function frame(x, y) {
  const f = Buffer.alloc(W * H * 3, 90)
  for (let j = y; j < y + 14; j++) for (let i = x; i < x + 14; i++) f.set([255, 120, 20], (j * W + i) * 3)
  return f
}
const heroAt = (t) => ({ x: 60 + t * 4, y: 70 + t * 0.5 }) // top-left, moves right and a little down

async function makeVideo(file) {
  const enc = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv444p', file], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((r) => enc.on('close', r))
  for (let t = 0; t < N; t++) {
    const p = heroAt(t)
    enc.stdin.write(frame(Math.round(p.x), Math.round(p.y)))
  }
  enc.stdin.end()
  assert.equal(await done, 0)
}

function decode(file, w, h) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 })
  assert.equal(r.status, 0)
  const size = w * h * 3
  return Array.from({ length: r.stdout.length / size }, (_, i) => r.stdout.subarray(i * size, (i + 1) * size))
}

test('parseKey, parseRect and parseOffset read their text and refuse bad ones', () => {
  assert.deepEqual(parseKey('r:200-255,g:60-170,b:0-90'), { r: [200, 255], g: [60, 170], b: [0, 90] })
  assert.deepEqual(parseKey('r:10-20').g, [0, 255])
  assert.throws(() => parseKey('r:300-400'), /255/)
  assert.throws(() => parseKey('x:1-2'), /channel/)
  assert.deepEqual(parseRect('10,20,30,40'), { x: 10, y: 20, w: 30, h: 40 })
  assert.throws(() => parseRect('1,2,3'), /x,y,w,h/)
  assert.deepEqual(parseOffset('0,12'), [0, 12])
})

test('findHero returns the median of the matching pixels, skips the top rows and needs enough pixels', () => {
  const f = frame(100, 50)
  const hero = findHero(f, W, H, parseKey(KEY))
  assert.equal(hero.n, 196)
  assert.ok(Math.abs(hero.x - 107) < 1 && Math.abs(hero.y - 57) < 1)
  assert.equal(findHero(f, W, H, parseKey(KEY), { ignoreTop: 100 }), null)
  assert.equal(findHero(f, W, H, parseKey(KEY), { minPixels: 500 }), null)
})

test('fillMissing holds the last position, smoothPath averages a window and keeps a straight line straight', () => {
  const { path, missed } = fillMissing([null, { x: 1, y: 1 }, null, { x: 3, y: 3 }], { x: 0, y: 0 })
  assert.equal(missed, 2)
  assert.deepEqual(path.map((p) => p.x), [1, 1, 1, 3])
  const line = Array.from({ length: 21 }, (_, i) => ({ x: i * 2, y: 5 }))
  const s = smoothPath(line, 5)
  assert.equal(s[10].x, 20)
  assert.equal(s[10].y, 5)
  const jump = smoothPath([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }], 5)
  assert.equal(jump[2].x, 6)
})

test('cropOrigin centres the crop and clamps it to the frame; cropSize needs a zoom that divides the frame', () => {
  assert.deepEqual(cropOrigin(160, 90, 80, 45, W, H), { x: 120, y: 68 })
  assert.deepEqual(cropOrigin(2, 2, 80, 45, W, H), { x: 0, y: 0 })
  assert.deepEqual(cropOrigin(999, 999, 80, 45, W, H), { x: 240, y: 135 })
  assert.deepEqual(cropSize(1280, 720, 4), { cw: 320, ch: 180 })
  assert.throws(() => cropSize(1280, 720, 7), /divide/)
  assert.throws(() => cropSize(1280, 720, 2.5), /whole/)
})

test('yt zoom keeps a moving square centred, at the source size and fps, H.264 yuv420p tv range', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-zoom-'))
  const src = join(dir, 'src.mp4')
  const out = join(dir, 'out.mp4')
  await makeVideo(src)
  const log = console.log
  let line = ''
  console.log = (x) => { line = x }
  let code
  try { code = await main([src, out, '--key', KEY, '--zoom', '4', '--smooth', '0.5']) } finally { console.log = log }
  assert.equal(code, 0)
  assert.match(line, /frames 50, hero missed in 0/)
  const pr = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,pix_fmt,codec_name,color_range', '-of', 'json', out], { encoding: 'utf8' }).stdout).streams[0]
  assert.deepEqual([pr.width, pr.height, pr.r_frame_rate, pr.pix_fmt, pr.codec_name, pr.color_range], [W, H, `${FPS}/1`, 'yuv420p', 'h264', 'tv'])
  const fr = decode(out, W, H)
  assert.equal(fr.length, N)
  // away from the ends (where the clamp and the held path matter) the hero sits near the middle of the close-up,
  // and it is 4x bigger: 14 px became about 56
  for (const t of [15, 25, 35]) {
    const hero = findHero(fr[t], W, H, parseKey('r:200-255,g:60-190,b:0-110'))
    assert.ok(hero, `frame ${t} has the hero`)
    assert.ok(Math.abs(hero.x - W / 2) < 10 && Math.abs(hero.y - H / 2) < 10, `frame ${t} at ${hero.x},${hero.y}`)
    assert.ok(hero.n > 40 * 40 && hero.n < 70 * 70, `size ${hero.n}`)
  }
})

test('yt zoom with --rect and --offset follows a fixed spot, and bad input is refused with a message', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-zoom-'))
  const src = join(dir, 'src.mp4')
  await makeVideo(src)
  const [err, log] = [console.error, console.log]
  const msgs = []
  console.error = (x) => msgs.push(x)
  console.log = () => {}
  try {
    assert.equal(await main([src, join(dir, 'a.mp4'), '--zoom', '4']), 1)
    assert.match(msgs.pop(), /exactly one of --key and --rect/)
    assert.equal(await main([src, join(dir, 'a.mp4'), '--key', KEY, '--zoom', '7']), 1)
    assert.match(msgs.pop(), /divide/)
    assert.equal(await main([src, join(dir, 'a.mp4'), '--key', 'r:0-5,g:0-5,b:250-255']), 1)
    assert.match(msgs.pop(), /matched nothing/)
    assert.equal(await main([src, join(dir, 'a.mp4'), '--bogus', '1']), 2)
    assert.equal(await main([src, join(dir, 'b.mp4'), '--rect', '160,90,10,10', '--offset', '0,12']), 0)
  } finally {
    console.error = err
    console.log = log
  }
  const fr = decode(join(dir, 'b.mp4'), W, H)
  assert.equal(fr.length, N)
})

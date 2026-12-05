import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { causeOut, continuityOut, parseArgs, parseCrop } from '../shotcheck.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const YT = path.join(ROOT, 'bin/yt')
const BODY = '#F45B32'
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-shotcheck-'))

/** a 960x540 frame: a body ball (top y0, height h) at cx, two legs `leg` px long, an optional floor line */
function frame(file, { cx = 480, y0 = 80, h = 200, leg = 160, floor = false } = {}) {
  const code = `from PIL import Image, ImageDraw
im = Image.new('RGB', (960, 540), (247, 245, 239)); d = ImageDraw.Draw(im)
cx, y0, h, leg = ${cx}, ${y0}, ${h}, ${leg}
for dx in (-40, 40): d.line([(cx + dx, y0 + h - 10), (cx + dx * 1.2, y0 + h + leg)], fill=(37, 37, 37), width=6); d.ellipse((cx + dx * 1.2 - 14, y0 + h + leg - 6, cx + dx * 1.2 + 14, y0 + h + leg + 4), fill=(37, 37, 37))
d.ellipse((cx - 110, y0, cx + 110, y0 + h), fill='${BODY}', outline=(37, 37, 37), width=8)
if ${floor ? 'True' : 'False'}: d.line([(0, y0 + h + leg + 4), (960, y0 + h + leg + 4)], fill=(37, 37, 37), width=5)
im.save(${JSON.stringify(file)})`
  const r = spawnSync('python3', ['-B', '-c', code], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return file
}
const yt = (args, cwd) => spawnSync(YT, args, { cwd, encoding: 'utf8' })

test('parseArgs takes flags, --at lists and positionals; parseCrop wants four whole numbers', () => {
  assert.deepEqual(parseArgs(['a.mp4', '--at', '0.5', '1', '--json', '--color', '#112233']), { pos: ['a.mp4'], opt: { json: true, color: '#112233' }, at: [0.5, 1] })
  assert.deepEqual(parseCrop('1:2:30:40'), [1, 2, 30, 40])
  assert.throws(() => parseCrop('1:2:0:40'), /x:y:w:h/)
  assert.throws(() => parseArgs(['--from']), /needs a value/)
  assert.equal(path.basename(causeOut('/r/S1.mp4', 0.5, 1.2)), 'S1-cause-0.5-1.2.png')
  assert.equal(path.basename(continuityOut('/r/a.mp4', '/r/b.mp4')), 'a-to-b-continuity.png')
})

test('proportion: canon legs pass, stilts FLAG, a floor line is not a leg, legs off the bottom are cropped', () => {
  const dir = tmp()
  const ok = yt(['motion', 'proportion', frame(path.join(dir, 'ok.png'), { leg: 160, floor: true }), '--color', BODY, '--json'], dir)
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
  const r = JSON.parse(ok.stdout).frames[0]
  assert.equal(r.status, 'ok')
  assert.ok(Math.abs(r.ratio - 0.85) < 0.12, `ratio ${r.ratio}`)
  assert.equal(r.legs.length, 2)
  const tall = yt(['motion', 'proportion', frame(path.join(dir, 'stilts.png'), { y0: 20, h: 160, leg: 300 }), '--color', BODY], dir)
  assert.equal(tall.status, 1)
  assert.match(tall.stdout, /FLAG .*stilts/)
  const cut = yt(['motion', 'proportion', frame(path.join(dir, 'cut.png'), { y0: 200, h: 200, leg: 300 }), '--color', BODY, '--json'], dir)
  assert.equal(cut.status, 0)
  assert.equal(JSON.parse(cut.stdout).frames[0].status, 'cropped')
})

test('proportion --shot: the pose data FLAGs the S14-08 v1 stilts (story canon) and passes the approved S14-08', () => {
  const fx = (n) => path.join(ROOT, 'tools/trace/test/fixtures/legs', `${n}.mjs`)
  const bad = yt(['motion', 'proportion', '--shot', fx('s14-08-v1'), '--channel', 'story'], tmp())
  assert.equal(bad.status, 1, bad.stdout + bad.stderr)
  assert.match(bad.stdout, /canon 0\.78 .*a cut leg over 0\.6/)
  assert.equal(bad.stdout.match(/^FLAG .*frame's foot cuts it/gm).length, 2)
  const ok = yt(['motion', 'proportion', '--shot', fx('s14-08'), '--channel', 'story', '--json'], tmp())
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
  assert.deepEqual(JSON.parse(ok.stdout).flags, [])
})

test('proportion: no body colour set is a clear error', () => {
  const dir = tmp()
  const r = yt(['motion', 'proportion', frame(path.join(dir, 'a.png')), '--channel', 'agent-devlog'], dir)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /trace\.body\.color/)
})

test('continuity: the same frame passes; a jump and a resize FLAG, with a sheet written', () => {
  const dir = tmp()
  const a = frame(path.join(dir, 'a.png'))
  const same = yt(['motion', 'continuity', a, frame(path.join(dir, 'b.png')), '--color', BODY, '--json'], dir)
  assert.equal(same.status, 0, same.stdout + same.stderr)
  const s = JSON.parse(same.stdout)
  assert.equal(s.changed, 0)
  assert.deepEqual(s.flags, [])
  assert.ok(fs.existsSync(path.join(dir, 'a-to-b-continuity.png')))
  const moved = yt(['motion', 'continuity', a, frame(path.join(dir, 'c.png'), { cx: 560, h: 240 }), '--color', BODY], dir)
  assert.equal(moved.status, 1)
  assert.match(moved.stdout, /FLAG the body jumps/)
  assert.match(moved.stdout, /FLAG the body changes size/)
})

test('cause: a timed strip of the moment, cropped to what moves', () => {
  const dir = tmp(), mp4 = path.join(dir, 'move.mp4')
  const mk = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=640x360:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=black:s=40x40:r=30:d=1', '-filter_complex', "[0][1]overlay=x='100+200*t':y=150", '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', mp4])
  assert.equal(mk.status, 0, String(mk.stderr))
  const r = yt(['motion', 'cause', mp4, '--from', '0.2', '--to', '0.4'], dir)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /5 tiles, 0\.2 to 0\.4 s/)
  const crop = r.stdout.match(/crop (\d+):(\d+):(\d+):(\d+)/).slice(1).map(Number)
  assert.ok(crop[2] < 640 && crop[3] < 360, `crop ${crop}`)
  assert.ok(fs.existsSync(path.join(dir, 'move-cause-0.2-0.4.png')))
  const given = yt(['motion', 'cause', mp4, '--from', '0', '--to', '0.1', '--crop', '0:0:100:100', '--out', path.join(dir, 's.png')], dir)
  assert.equal(given.status, 0, given.stderr)
  assert.match(given.stdout, /crop 0:0:100:100\n/)
  assert.equal(yt(['motion', 'cause', mp4, '--from', '1'], dir).status, 2)
})

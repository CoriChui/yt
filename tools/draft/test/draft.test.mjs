import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildDraft, draftArgs, parseShots, planText, sheetArgs } from '../lib/draft.mjs'
import { ffFixture } from '../../core/test/ff-fixture.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-draft-')))
const env = (d) => ({ YT_PROXY_DIR: path.join(d, 'p'), YT_HEAVY_LOCK_HELD: '1' })
const probe = (f, e) => spawnSync('ffprobe', ['-v', 'error', '-show_entries', e, '-of', 'default=nw=1', f], { encoding: 'utf8' }).stdout
const video = (d, name, w, h, secs) => {
  const f = path.join(d, name)
  ffFixture(['-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=60:duration=${secs}`, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-g', '120', f])
  return f
}

test('parseShots: absolute paths, timeline times add up, out becomes dur, problems are all named', () => {
  const shots = parseShots({ shots: [{ src: 'a.mp4', in: 1, dur: 2, label: 'open!' }, { src: 'b.mp4', in: 2, out: 5 }, { src: 'c.png', dur: 1.5 }] }, { baseDir: '/v', home: '/h' })
  assert.equal(shots[0].src, '/v/a.mp4')
  assert.deepEqual(shots.map((s) => [s.start, s.end, s.dur]), [[0, 2, 2], [2, 5, 3], [5, 6.5, 1.5]])
  assert.equal(shots[0].label, 'open')
  assert.equal(parseShots([{ src: '~/x.mp4', dur: 1 }], { home: '/h' })[0].src, '/h/x.mp4')
  assert.throws(() => parseShots({ shots: [{ dur: 1 }, { src: 'a.mp4' }, { src: 'p.png', in: 2, dur: 1 }] }), (e) => /shot 1: "src"/.test(e.message) && /shot 2: needs "dur"/.test(e.message) && /shot 3: a picture has no "in"/.test(e.message))
  assert.throws(() => parseShots({ shots: [] }), /at least one shot/)
})

test('the draft arguments join every shot with seek before input, normalised to 640x360 at 30 fps, no sound', () => {
  const a = draftArgs([{ file: 'p1.mp4', in: 2, dur: 3, image: false }, { file: 'c.png', in: 0, dur: 1, image: true }], 'o.mp4')
  const s = a.join(' ')
  assert.match(s, /-ss 2 -t 3 -i p1\.mp4/)
  assert.match(s, /-loop 1 -framerate 30 -t 1 -i c\.png/)
  assert.match(s, /concat=n=2:v=1:a=0/)
  assert.match(s, /-an/)
  assert.match(s, /scale=640:360/)
})

test('the sheet arguments tile the cells, with labels only when there is a font', () => {
  const cells = [{ at: 1, text: '1 0.0s a' }, { at: 3, text: '2 2.0s b' }, { at: 5, text: '3 4.0s c' }]
  assert.match(sheetArgs('d.mp4', cells, 'c.jpg', '/f.ttc').join(' '), /drawtext=fontfile=\/f\.ttc:text='1 0\.0s a'/)
  assert.doesNotMatch(sheetArgs('d.mp4', cells, 'c.jpg', null).join(' '), /drawtext/)
  assert.match(sheetArgs('d.mp4', cells, 'c.jpg', null).join(' '), /tile=3x1/)
})

test('the plan gives timeline times for every shot', () => {
  const shots = parseShots([{ src: '/a.mp4', in: 1, dur: 2, label: 'open' }, { src: '/b.png', dur: 1 }])
  const t = planText(shots, { took: 4.2 })
  assert.match(t, /^draft: 2 shots, 3\.00 s, 640x360 30 fps, no sound, built in 4\.2 s/)
  assert.match(t, / 1\s+0\.00 to\s+2\.00 .*open .*source 1\.00 to 3\.00: a\.mp4/)
  assert.match(t, / 2\s+2\.00 to\s+3\.00 .*picture: b\.png/)
})

test('a real draft: proxies built once, a silent 640x360 draft of the planned length, a contact sheet and plan.txt', () => {
  const d = tmp()
  const big = video(d, 'big.mp4', 1280, 720, 3)
  const tall = video(d, 'tall.mp4', 360, 640, 2)
  const png = path.join(d, 'card.png')
  ffFixture(['-f', 'lavfi', '-i', 'color=c=red:size=320x180', '-frames:v', '1', png])
  const shots = parseShots({ shots: [{ src: big, in: 0.5, dur: 1 }, { src: png, dur: 0.5 }, { src: tall, dur: 1, label: 'tall one' }, { src: big, in: 1.5, dur: 1 }] }, { baseDir: d })
  const out = path.join(d, 'out')
  const r = buildDraft(shots, out, { env: env(d) })
  assert.equal(r.proxiesBuilt, 2)
  assert.match(probe(r.draft, 'stream=width,height,r_frame_rate,codec_type'), /width=640\nheight=360\nr_frame_rate=30\/1/)
  assert.doesNotMatch(probe(r.draft, 'stream=codec_type'), /audio/)
  assert.ok(Math.abs(Number(probe(r.draft, 'format=duration').match(/duration=([\d.]+)/)[1]) - 3.5) < 0.1)
  assert.match(probe(r.sheets[0], 'stream=width,height'), /width=1292\nheight=180/) // 4 cells of 320 and 3 gaps of 4, 1 row
  assert.match(fs.readFileSync(path.join(out, 'plan.txt'), 'utf8'), /4 shots, 3\.50 s/)
  const again = buildDraft(shots, out, { env: env(d) })
  assert.equal(again.proxiesBuilt, 0)
})

test('a shot past the end of its source is refused with the real length', () => {
  const d = tmp()
  const v = video(d, 'short.mp4', 640, 360, 2)
  assert.throws(() => buildDraft(parseShots([{ src: v, in: 1.5, dur: 2 }], { baseDir: d }), path.join(d, 'o'), { env: env(d) }), /shot 1: asks for 1\.50 to 3\.50 s but short\.mp4 is 2\.\d+ s long/)
})

test('yt draft runs from the command line and lists in yt help', () => {
  const d = tmp()
  const v = video(d, 'v.mp4', 640, 360, 2)
  const list = path.join(d, 'shots.json')
  fs.writeFileSync(list, JSON.stringify({ shots: [{ src: 'v.mp4', dur: 1 }, { src: 'v.mp4', in: 1, dur: 1 }] }))
  const yt = fileURLToPath(new URL('../../yt/yt.mjs', import.meta.url))
  const r = spawnSync(process.execPath, [yt, 'draft', list], { encoding: 'utf8', env: { ...process.env, ...env(d) } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /draft: 2 shots, 2\.00 s/)
  assert.ok(fs.existsSync(path.join(d, 'draft', 'draft.mp4')))
  assert.ok(fs.existsSync(path.join(d, 'draft', 'contact.jpg')))
  assert.match(spawnSync(process.execPath, [yt], { encoding: 'utf8' }).stdout, /^ {2}draft$/m)
  assert.equal(spawnSync(process.execPath, [yt, 'draft'], { encoding: 'utf8' }).status, 2)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { readFx } from '../lib/focus.mjs'
import { reframePlan, windowStillArgs } from '../focus.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const fake = join(here, 'fixtures', 'fake-ocr.mjs')
const cfg = loadConfig(null).config
const has = bin => spawnSync(bin, ['-version']).status === 0
const FRAME = { width: 1080, height: 1920 }
const SRC = { w: 3840, h: 2160 }
// a target box whose centre is at recording y 866.25: on the full-height window (k 0.889) that is frame y 770, the safe box centre
const samplesAt = (box, n = 3) => Array.from({ length: n }, (_, k) => ({ t: k * 0.5, lines: [{ text: 'TIMER 10', box }] }))

test('reframePlan follow: pan cameras only, the target at the safe box centre, window in recording pixels', () => {
  const r = reframePlan({ fx: readFx({ target: 'TIMER' }), samples: samplesAt([0.45, 0.3935, 0.05, 0.015]), src: SRC, frame: FRAME, beatFrame: { mode: 'follow' }, shorts: cfg.shorts })
  assert.ok(r.samples.every(s => s.cam.s === 1 && s.cam.tx === 0 && s.cam.ty === 0))
  const t = r.samples[0].target
  assert.ok(Math.abs(t.x + t.w / 2 - 476.5) < 2, `x ${t.x + t.w / 2}`)
  assert.ok(Math.abs(t.y + t.h / 2 - 770) < 2, `y ${t.y + t.h / 2}`)
  assert.equal(r.reframe.mode, 'follow')
  assert.equal(r.reframe.found, true)
  assert.equal(r.reframe.windows.length, 1)
  assert.equal(Math.round(r.reframe.windows[0].w), 1215)
  assert.equal(+r.reframe.upscale.toFixed(3), 0.889)
  assert.equal(Math.round(r.fit.w), 3413)
})

test('reframePlan follow: a target that moves away re-anchors with a pan, never a scale', () => {
  const samples = [{ t: 0, lines: [{ text: 'TIMER 10', box: [0.45, 0.39, 0.05, 0.015] }] }, { t: 0.5, lines: [{ text: 'TIMER 10', box: [0.45, 0.39, 0.05, 0.015] }] }, { t: 1, lines: [{ text: 'TIMER 10', box: [0.7, 0.39, 0.05, 0.015] }] }]
  const r = reframePlan({ fx: readFx({ target: 'TIMER' }), samples, src: SRC, frame: FRAME, beatFrame: { mode: 'follow' }, shorts: cfg.shorts })
  assert.deepEqual(r.samples.map(s => s.cam.s), [1, 1, 1])
  assert.equal(r.samples[0].cam.tx, r.samples[1].cam.tx)
  assert.ok(r.samples[2].cam.tx < -500)
  assert.deepEqual(r.reframe.windows.map(w => w.move), [false, true])
  assert.equal(r.reframe.windows[1].t, 1)
})

test('reframePlan crop: one window, its upscale, no moves', () => {
  const r = reframePlan({ fx: readFx({}), samples: samplesAt([0.45, 0.39, 0.05, 0.015]), src: SRC, frame: FRAME, beatFrame: { mode: 'crop', crop: [1300, 0, 1216, 2160] }, shorts: cfg.shorts })
  assert.equal(r.reframe.windows.length, 1)
  assert.deepEqual([r.reframe.windows[0].x, r.reframe.windows[0].w], [1300, 1216])
  assert.equal(+r.reframe.upscale.toFixed(3), 0.889)
  assert.ok(r.samples.every(s => s.cam.s === 1 && s.cam.tx === 0))
  // a window a hair off 9:16 covers the frame: the fit runs past both edges, never short of one
  assert.ok(r.fit.x + 1300 * 1920 / 2160 <= 0 && r.fit.y <= 0 && r.fit.y + r.fit.h >= 1920)
  assert.ok(r.fit.x + (1300 + 1216) * (1920 / 2160) >= 1080)
})

test('reframePlan crop under a screens crop: the rect is in recording pixels, the fit in clip pixels', () => {
  const r = reframePlan({ fx: readFx({}), samples: samplesAt([0.45, 0.39, 0.05, 0.015]), src: { w: 1000, h: 1000 }, frame: FRAME, beatFrame: { mode: 'crop', crop: [500, 200, 450, 800] }, shorts: cfg.shorts, screenCrop: [400, 100, 1000, 1000] })
  assert.equal(r.reframe.windows[0].x, 500)
  assert.equal(Math.round(r.fit.x), -Math.round(100 * 1920 / 800))
})

test('a follow target never found keeps a centred window and says TARGET NOT FOUND', () => {
  const r = reframePlan({ fx: readFx({ target: 'NOWHERE' }), samples: samplesAt([0.45, 0.39, 0.05, 0.015]), src: SRC, frame: FRAME, beatFrame: { mode: 'follow' }, shorts: cfg.shorts })
  assert.equal(r.reframe.found, false)
  assert.equal(r.reframe.windows[0].x, (3840 - 1215) / 2)
  assert.match(reframeLine(r.reframe), /TARGET NOT FOUND/)
})

test('a crop outside the recording names the rect and the size', () => {
  assert.throws(() => reframePlan({ fx: readFx({}), samples: samplesAt([0.1, 0.1, 0.1, 0.1]), src: SRC, frame: FRAME, beatFrame: { mode: 'crop', crop: [3000, 0, 1216, 2160] }, shorts: cfg.shorts }), /crop \[3000, 0, 1216, 2160\] runs outside the recording \(3840x2160\)/)
})

test('the report line and the window still', () => {
  assert.equal(reframeLine({ mode: 'crop', windows: [{ t: 0, x: 400, y: 0, w: 1216, h: 2160, move: false }], upscale: 0.888, found: true }), 'window crop 1216x2160 at 400,0, x0.89')
  assert.equal(reframeLine({ mode: 'follow', windows: [{ t: 0, x: 0, y: 0, w: 1215, h: 2160, move: false }, { t: 3.5, x: 9, y: 0, w: 1215, h: 2160, move: true }, { t: 6, x: 99, y: 0, w: 1215, h: 2160, move: true }], upscale: 0.889, found: true }), 'window follow 1215x2160, 2 moves (3.5 s, 6.0 s), x0.89')
  const a = windowStillArgs('/f.jpg', [{ x: 1, y: 2, w: 30, h: 40 }, { x: 5, y: 2, w: 30, h: 40 }], '/o.png')
  assert.match(a.join(' '), /drawbox=x=1:y=2:w=30:h=40:color=0x3ad6ff:t=6,drawbox=x=5:y=2:w=30:h=40:color=0x3ad6ff:t=3/)
  assert.equal(a.at(-1), '/o.png')
  assert.equal(a[a.indexOf('-threads') + 1], '8', 'the window still caps ffmpeg at 8 threads')
})

// the landscape fixture of focus-plan.test.mjs; its shots.json must be what it was before reframes existed
function landscapeShots() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'yt-focus-land-')))
  const clip = join(dir, 'clip.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=4', '-pix_fmt', 'yuv420p', clip]).status, 0)
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'f', title: 'F', pitch: { id: 'p' }, paths: { outputBase: join(dir, 'Movies') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ fps: 30, width: 1920, height: 1080, media: { A: clip }, beats: [
    { scene: 'S01', label: 'Hook', placeholder: 2 },
    { scene: 'S02', label: 'Timer', src: 'A', in: 0, dur: 2, fx: { zoom: true, isolate: 'match', target: 'TIMER' } },
    { scene: 'S03', label: 'Wide', src: 'A', in: 2, dur: 2, fx: { target: 'TIMER' } },
  ] }))
  const r = spawnSync(process.execPath, [yt, 'cut', 'focus', '--plan'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_OCR_BIN: fake } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  return readFileSync(join(dir, 'Movies', 'f', 'focus', 'shots.json'), 'utf8').split(dir).join('<dir>')
}

const SAVED = join(here, 'fixtures', 'landscape-focus-shots.json')
test('a landscape cut writes the same shots.json as before', { skip: !has('ffmpeg') && 'no ffmpeg' }, () => {
  if (process.env.YT_SAVE_LANDSCAPE_SHOTS) writeFileSync(SAVED, landscapeShots())
  assert.ok(existsSync(SAVED))
  assert.equal(landscapeShots(), readFileSync(SAVED, 'utf8'))
})

import { reframeLine } from '../focus.mjs'

test('a stack beat plans both panels and gives one Stack shot: the beat on top, its bottom muted', { skip: !has('ffmpeg') && 'no ffmpeg' }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'yt-focus-stack-')))
  const a = join(dir, 'a.mp4')
  const b = join(dir, 'b.mp4')
  for (const [f, src] of [[a, 'testsrc2'], [b, 'smptebars']]) assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${src}=size=640x360:rate=30:duration=4`, '-pix_fmt', 'yuv420p', f]).status, 0)
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'f', title: 'F', pitch: { id: 'p' }, paths: { outputBase: join(dir, 'Movies') } }))
  writeFileSync(join(dir, 'tall.json'), JSON.stringify({ fps: 30, width: 1080, height: 1920, media: { A: a, B: b }, beats: [
    { scene: 'S01', label: 'Both', src: 'A', in: 0, dur: 2, frame: { mode: 'stack', top: { crop: [0, 0, 406, 360] }, bottom: { src: 'B', in: 1, follow: { target: 'TIMER' } } } },
  ] }))
  const r = spawnSync(process.execPath, [yt, 'cut', 'focus', 'tall.json', '--plan'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_OCR_BIN: fake } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /top window crop 406x360 at 0,0, x2\.66/)
  assert.match(r.stdout, /bottom window follow \d+x\d+, 0 moves, x\d\.\d\d/)
  const list = JSON.parse(readFileSync(join(dir, 'Movies', 'f', 'focus', 'shots.json'), 'utf8'))
  assert.equal(list.shots.length, 1)
  const s = list.shots[0]
  assert.equal(s.composition, 'Stack')
  assert.deepEqual(s.props.rule, { y: 958, h: 4 })
  assert.equal(s.props.seconds, 2, 'the Stack shot carries its length, as a Focus shot does')
  const { top, bottom } = s.props
  assert.ok(top.fit.x <= 0 && top.fit.y <= 0 && top.fit.x + top.fit.w >= 1080 && top.fit.y + top.fit.h >= 958 - 0.01, JSON.stringify(top.fit))
  assert.ok(bottom.fit.y <= 962 && bottom.fit.y + bottom.fit.h >= 1920 - 0.01, JSON.stringify(bottom.fit))
  assert.equal(bottom.mute, true)
  assert.notEqual(top.video, bottom.video)
  assert.equal(top.mute, undefined)
})

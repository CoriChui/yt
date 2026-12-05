import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { armCurves, elbowApex, solveElbow, wristDir } from '../lib/limb.mjs'
import { traceSettings } from '../lib/config.mjs'
import { flatGloves, writeIfChanged } from '../lib/gloves-json.mjs'
import { handsModule, mergeHands } from '../lib/hands-write.mjs'
import { frameAt, inside, legLint, legProblems, limbNames, limbProblems, loadShot, propLint, traceLint } from '../lib/lint.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../../..')
const PY = path.join(ROOT, 'tools/trace/py')
const YT = path.join(ROOT, 'bin/yt')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-trace-'))
const py = (code, env = {}) => spawnSync('python3', ['-B', '-c', code], { encoding: 'utf8', cwd: PY, env: { ...process.env, ...env } })

test('limb maths: the python twin gives the same arm, apex and wrist direction', () => {
  const cases = [[[0, 0], [40, 30], [90, 10], 0.4, 0.05, -0.03], [[10, 5], [60, 80], [20, 130], 0, 0, 0], [[0, 0], [50, 0], [100, 0], 0.9, 0.1, 0.1]]
  for (const c of cases) {
    const r = py(`import json, geom; c = ${JSON.stringify(c)}; print(json.dumps([geom.elbow_apex(*c), geom.wrist_dir(*c), geom.arm_curves(*c)[2][1]]))`)
    assert.equal(r.status, 0, r.stderr)
    const [apex, dir, ctrl] = JSON.parse(r.stdout)
    const js = [elbowApex(...c), wristDir(...c), armCurves(...c)[2][1]]
    for (let i = 0; i < 2; i++) assert.ok(Math.abs(apex[i] - js[0][i]) < 1e-6)
    assert.ok(Math.abs(dir - js[1]) < 1e-9)
    for (let i = 0; i < 2; i++) assert.ok(Math.abs(ctrl[i] - js[2][i]) < 1e-6)
  }
})

test('solveElbow keeps both bone lengths and reports a target out of reach', () => {
  const { E, short } = solveElbow([0, 0], [80, 0], 50, 50, 1)
  assert.ok(Math.abs(Math.hypot(E[0], E[1]) - 50) < 1e-6)
  assert.equal(short, 0)
  assert.ok(solveElbow([0, 0], [150, 0], 50, 50, 1).short > 49)
})

test('the body classifier agrees with the hand-tuned rule it replaced on a real sheet crop', () => {
  const fx = path.join(HERE, 'fixtures/sheet-panel.png')
  const r = py(`import numpy as np, colour
from PIL import Image
a = np.asarray(Image.open(${JSON.stringify(fx)}).convert('RGB')).astype(np.float32)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
old = (r > 150) & (r - b > 90) & (g < 175) & (g > 40)
ink, body, paper = colour.classes(a)
print(old.sum(), (old & body).sum() / (old | body).sum(), (ink & body).sum())`, { YT_TRACE_SETTINGS: JSON.stringify({ body: { color: '#F45B32' } }) })
  assert.equal(r.status, 0, r.stderr)
  const [n, iou, overlap] = r.stdout.trim().split(' ').map(Number)
  assert.ok(n > 1000, 'the crop holds the body')
  assert.ok(iou > 0.985, `IoU ${iou}`)
  assert.equal(overlap, 0)
})

test('the classifier refuses to guess a body colour', () => {
  const r = py('import numpy as np, colour; colour.classes(np.zeros((2, 2, 3), np.float32))', { YT_TRACE_SETTINGS: '{}' })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /trace\.body\.color/)
})

test('traceSettings: video paths made absolute, flags win, one cache per glove library', () => {
  const s = traceSettings({ trace: { body: { color: '#112233', hueTol: 10 }, gloves: 'kit/g.mjs', hands: 'kit/h.mjs', prompt: { attach: ['a.png'] } } }, { root: '/v', over: { body: { color: '#445566' } }, home: '/h' })
  assert.equal(s.body.color, '#445566')
  assert.equal(s.body.hueTol, 10)
  assert.equal(s.gloves, '/v/kit/g.mjs')
  assert.equal(s.hands, '/v/kit/h.mjs')
  assert.deepEqual(s.prompt.attach, ['/v/a.png'])
  assert.ok(s.cache.startsWith('/h/Library/Caches/yt/trace/'))
  assert.notEqual(s.cache, traceSettings({ trace: { gloves: 'other.mjs' } }, { root: '/v', home: '/h' }).cache)
})

test('gloves-json flattens sides, and rewrites the file only when it changes', () => {
  const flat = flatGloves({ fist: { r: { d: 'M0 0', at: [1, 2] }, l: { d: 'M1 1', at: [1, -2], crease: 'M2 2', ownBean: true } } })
  assert.deepEqual(Object.keys(flat), ['fist.r', 'fist.l'])
  assert.equal(flat['fist.r'].crease, '')
  assert.equal(flat['fist.l'].ownBean, true)
  const f = path.join(tmp(), 'g.json')
  assert.equal(writeIfChanged(f, 'x'), true)
  assert.equal(writeIfChanged(f, 'x'), false)
})

test('hands-write merges new hands into the module and keeps the old ones and a backup', async () => {
  const dir = tmp(), f = path.join(dir, 'keys.mjs')
  fs.writeFileSync(f, handsModule({ 'old.r': { d: 'M0 0' }, 'old.l': { d: 'M0 0' } }, { old: 'first' }))
  assert.equal(await mergeHands(f, { neu: { r: { d: 'M1 1' }, l: { d: 'M1 1' }, note: 'second' } }), 2)
  const m = await import(`${f}?x=1`)
  assert.deepEqual(Object.keys(m.KEY_TRACED).sort(), ['neu.l', 'neu.r', 'old.l', 'old.r'])
  assert.equal(m.KEY_NOTES.neu, 'second')
  assert.ok(fs.existsSync(`${f}.bak`))
  assert.equal(await mergeHands(path.join(dir, 'new.mjs'), { a: { r: {}, l: {}, note: 'n' } }), 1)
})

test('lint: reach, locked straight and wrist bend, a hidden wrist excused', () => {
  const k = { at: 0, U: 50, F: 50 }
  assert.match(limbProblems('arm', 0, { S: [0, 0], E: [50, 0], W: [110, 0], r: 0, th: 0 }, k, k).join(), /10 px past the arm's reach/)
  assert.match(limbProblems('arm', 0, { S: [0, 0], E: [50, 1], W: [99.5, 0], r: 0, th: 0 }, k, k).join(), /locked straight/)
  const bent = { S: [0, 0], E: [50, 20], W: [90, 0], r: 0, th: 60 }
  assert.match(limbProblems('arm', 0, bent, k, k).join(), /deg off the forearm/)
  assert.deepEqual(limbProblems('arm', 0, bent, k, k, [[80, -10], [100, -10], [100, 10], [80, 10]]), [])
  assert.ok(inside([1, 1], [[0, 0], [2, 0], [2, 2], [0, 2]]))
})

test('lint: limb tracks found by their bone lengths; props, a throwing draw and propLint reported', () => {
  const track = [{ at: 0, U: 50, F: 50 }, { at: 1, U: 50, F: 50 }]
  const shot = { seconds: 0.25, spec: { step: 4, data: { arm: track, other: [1, 2] } }, props: (t) => (t === 0.25 ? ['cup floats'] : []), propLint: { anim: [{ id: 'cup', keys: [{ at: 0, x: 0, y: 0 }] }], contacts: { cup: [] }, fps: 4 } }
  assert.deepEqual(limbNames(shot.spec), ['arm'])
  const page = { limbAt: () => ({ S: [0, 0], E: [40, 30], W: [80, 0], r: 0.3, th: (Math.atan2(-30, 40) * 180) / Math.PI }), draw: (t) => { if (t === 0.5) throw new Error('x'); if (t === 0) throw new Error('no cup') } }
  const out = traceLint(shot, page)
  assert.ok(out.includes('t 0.250 cup floats'))
  assert.ok(out.some((l) => /t 0.000 draw throws: no cup/.test(l)))
  assert.ok(out.some((l) => /cup: held by nothing/.test(l)))
  assert.ok(!out.some((l) => /arm/.test(l)), out.join('\n'))
})

test('propLint: a prop on its surface is clean, off it is floating, a long fall is named', () => {
  const anim = [{ id: 'cup', keys: [{ at: 0, x: 10, y: 100 }] }]
  assert.deepEqual(propLint(anim, { cup: [{ from: 0, until: 1, on: { y: 100, x0: 0, x1: 50 } }] }, { seconds: 1 }), [])
  assert.match(propLint(anim, { cup: [{ from: 0, until: 1, on: { y: 80, x0: 0, x1: 50 } }] }, { seconds: 1 }).join(), /not touching its surface/)
  assert.match(propLint(anim, { cup: [{ from: 0, until: 1, fall: true }] }, { seconds: 1 }).join(), /longer than a drop/)
})

// the story channel's canon (channels/story/config.json, measured on the turnaround sheet)
const CANON = { canonLegRatio: 0.78, tolerance: 0.08, cutLegRatio: 0.6 }
const legsOf = async (name) => {
  const { shot, page } = await loadShot(path.join(HERE, 'fixtures', 'legs', `${name}.mjs`))
  return legLint(shot, page, CANON)
}

test('legs: S14-08 v1, the render rejected for stilt legs, FLAGs from the pose data (pixels read it as cropped)', async () => {
  const r = await legsOf('s14-08-v1')
  assert.equal(r.flags.length, 2)
  for (const f of r.flags) assert.match(f, /frame's foot cuts it 0\.8\d body heights .*over 0\.6 with no foot.*49 drawings/)
})

test('legs: the approved S14-08 crops the same legs short of canon and passes; S14-06 lying legs are not measured', async () => {
  const ok = await legsOf('s14-08')
  assert.deepEqual(ok.flags, [])
  assert.ok(ok.info.cut > 0.2 && ok.info.cut < 0.25)
  const lying = await legsOf('s14-06')
  assert.deepEqual(lying.flags, [])
  assert.equal(lying.info.full, undefined)
  assert.ok(lying.info.sideways > 0)
})

test('legs: a leg in frame over canon is stilts, at canon passes; the frame follows the camera', () => {
  const outline = [[0, 0], [100, 0], [100, 100], [0, 100]], frame = { x0: 0, y0: 0, x1: 1920, y1: 1080 }
  const fig = (sole) => ({ outline, legs: [{ name: 'l', hip: [50, 90], sole: [50, sole] }] })
  assert.deepEqual(legProblems(0, fig(178), frame, CANON), [])
  assert.match(legProblems(0, fig(195), frame, CANON)[0], /0\.95 body heights from the body to the sole, over canon 0\.78 \(stilts\)/)
  // a cut leg: 0.55 body heights in frame passes, 0.65 FLAGs (cutLegRatio 0.6, under canon 0.78)
  const cutAt = (y1) => legProblems(0, fig(300), { ...frame, y1 }, CANON)
  assert.deepEqual(cutAt(155), [])
  assert.match(cutAt(165)[0], /cuts it 0\.65 body heights below the body, over 0\.6 with no foot/)
  assert.deepEqual(frameAt({ camera: [{ at: 0, scale: 2, x: 1120, y: 516 }] }, 1), { x0: 560, y0: 258, x1: 1520, y1: 798 })
})

test('yt trace run: a synthetic two-pose sheet is split, registered, fitted, polished, hand-traced and scored', { timeout: 240000 }, () => {
  const dir = tmp()
  const sheet = path.join(dir, 'sheet.png')
  const mk = spawnSync('python3', ['-B', path.join(HERE, 'fixtures/make_sheet.py'), sheet, '#F45B32'], { encoding: 'utf8' })
  assert.equal(mk.status, 0, mk.stderr)
  const hints = JSON.parse(mk.stdout)
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 't', title: 't', pitch: { id: 'x' }, channel: 'story', trace: { gloves: 'gloves.mjs', hands: 'hands.mjs' } }))
  fs.writeFileSync(path.join(dir, 'gloves.mjs'), "const ball = { d: 'M0 0A10 10 0 1 1 20 0A10 10 0 1 1 0 0Z', at: [10, 0] }\nexport const GLOVES = { ball: { r: ball, l: ball } }\n")
  const cfg = { shot: 'T-01', sheet, out: 'out/t', grid: [1, 2], register: { key: '1', scale: 1, sheet: [160, 200], design: [960, 540] }, lw_arm: 10, lw_outline: 10, keys: {} }
  for (const [k, h] of Object.entries(hints)) cfg.keys[k] = { limbs: { arm: { ...h, gloves: ['ball.r'] } } }
  fs.writeFileSync(path.join(dir, 't.trace.json'), JSON.stringify(cfg))
  const split = spawnSync(YT, ['trace', 'split', 't.trace.json'], { cwd: dir, encoding: 'utf8' })
  assert.equal(split.status, 0, split.stderr)
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'out/t/poses.json'), 'utf8'))), ['1', '2'])
  const r = spawnSync(YT, ['trace', 'run', 't.trace.json'], { cwd: dir, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const score = JSON.parse(fs.readFileSync(path.join(dir, 'out/t/score.json'), 'utf8'))
  for (const k of ['1', '2']) {
    assert.ok(score[k].arm.iou >= 0.8, `key ${k} IoU ${score[k].arm.iou}`)
    for (const [q, e] of Object.entries(score[k].arm.px1080)) if (typeof e === 'number') assert.ok(e < 10, `key ${k} ${q} ${e} px`)
  }
  for (const f of ['reg-1.png', 'reg-2.png', 'body.json', 'fit.json', 'fit2.json', 'overlay.png']) assert.ok(fs.existsSync(path.join(dir, 'out/t', f)), f)
  assert.match(r.stdout, /limbs meet IoU >= 0.8/)
  const bad = spawnSync(YT, ['trace', 'run', 't.trace.json', 'nope'], { cwd: dir, encoding: 'utf8' })
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /unknown step "nope"/)
})

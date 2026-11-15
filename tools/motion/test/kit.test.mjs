// The pure parts of the motion kit: tokens, easing, durations, the sequencer, crowds, voice timing, reading holds, drift, transitions.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { EASE, clamp01, lerp, mv, ramp } from '../lib/kit/ease.mjs'
import { TOKENS, driftRate, durFor, mergeTokens, tokenProblems } from '../lib/kit/tokens.mjs'
import { bump, chain, creep, crowd, holdFor, onVoice, speedOf, driftScale } from '../lib/kit/timing.mjs'
import { cameraAt, carryAt, irisAt, pushAt, transitionProblems } from '../lib/kit/transition-math.mjs'
import { readingSec } from '../../core/lib/reading.mjs'

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`)

// ---- easing

test('ramp and mv are clamped 0 to 1 and every curve starts at 0 and ends at 1', () => {
  assert.equal(ramp(-1, 0, 2), 0)
  assert.equal(ramp(3, 0, 2), 1)
  near(ramp(1, 0, 2), 0.5)
  for (const [name, f] of Object.entries(EASE)) {
    near(f(0), 0, 1e-4)
    near(f(1), 1, 1e-4)
    assert.ok(f(0.5) > 0 && f(0.5) < 1, name)
  }
  assert.equal(mv(0, 1, 1, 'out'), 0)
  assert.equal(mv(9, 1, 1, 'out'), 1)
})

test('the wipe curve is ease-in (slow start) and the out curve is ease-out (fast start)', () => {
  assert.ok(EASE.wipe(0.5) < 0.25, 'wipe: p(0.5) is about 0.21')
  assert.ok(EASE.out(0.5) > 0.8, 'out: most of the move is done by half time')
  assert.ok(EASE.slide(0.1) > 0.12, 'slide starts at speed')
  assert.ok(EASE.fan(0.5) > 0.6 && EASE.fan(0.5) < 0.8, 'fan: p(0.5) about 0.62 to 0.7')
})

test('lerp clamps and clamp01 is a clamp', () => {
  assert.equal(lerp(5, 0, 1, 10, 20), 20)
  assert.equal(lerp(-5, 0, 1, 10, 20), 10)
  assert.equal(clamp01(2), 1)
})

// ---- tokens

test('durFor grows with the share of the frame moved: about 200 ms small, 450 ms for 30 percent, 900 ms for a layout', () => {
  near(durFor(0.05), 0.2 + 0.85 * 0.05)
  assert.ok(durFor(0.05) >= 0.2 && durFor(0.05) < 0.26)
  assert.ok(durFor(0.3) > 0.4 && durFor(0.3) < 0.5)
  assert.ok(durFor(0.8) > 0.85 && durFor(0.8) < 0.95)
  assert.equal(durFor(5), durFor(1), 'frac is clamped')
  assert.ok(durFor(0.1) < durFor(0.2), 'longer move, longer time')
})

test('tokens: the default table holds the measured numbers and no episode colour', () => {
  assert.equal(TOKENS.dur.tile, 0.2)
  assert.equal(TOKENS.dur.layout, 0.88)
  assert.equal(TOKENS.spring.tile.damping, 22)
  assert.equal(TOKENS.spring.tile.stiffness, 300)
  assert.ok(TOKENS.spring.calm.damping >= 2 * Math.sqrt(TOKENS.spring.calm.stiffness * TOKENS.spring.calm.mass) * 0.99, 'calm spring is critically damped or over')
  assert.ok(TOKENS.dim >= 0.25 && TOKENS.dim <= 0.3)
  assert.doesNotMatch(JSON.stringify(TOKENS), /#[0-9a-f]{3,8}/i, 'no colour literal in the number table')
  assert.deepEqual(tokenProblems(TOKENS), [])
})

test('mergeTokens: a channel overrides one number and keeps the rest, and does not touch the default', () => {
  const t = mergeTokens({ dur: { tile: 0.25 }, dim: 0.28 })
  assert.equal(t.dur.tile, 0.25)
  assert.equal(t.dur.layout, TOKENS.dur.layout)
  assert.equal(t.dim, 0.28)
  assert.equal(TOKENS.dur.tile, 0.2)
  assert.equal(mergeTokens(undefined).dim, TOKENS.dim)
})

test('tokenProblems names a number that breaks the spec', () => {
  assert.match(tokenProblems(mergeTokens({ dim: 0.6 })).join(' '), /dim/)
  assert.match(tokenProblems(mergeTokens({ drift: { rate: 0.05 } })).join(' '), /drift/)
  assert.match(tokenProblems(mergeTokens({ dur: { tile: 2 } })).join(' '), /dur/)
})

test('drift is off by default: a hold and a story peak stay still until a channel sets a rate in config', () => {
  assert.equal(TOKENS.drift.rate, 0)
  assert.equal(TOKENS.drift.peak, 0)
  assert.equal(driftRate(TOKENS), 0)
  assert.equal(driftRate(TOKENS, { rate: 0.5 }), 0, 'asking for drift does not beat the config cap')
  assert.equal(driftRate(TOKENS, { peak: true, rate: 0.5 }), 0)
})

test('driftRate: with a channel cap, a hold drifts at the config rate, a story peak at the peak rate, and neither goes past the cap', () => {
  const T = mergeTokens({ drift: { rate: 0.005, peak: 0.02 } })
  assert.equal(driftRate(T), 0.005)
  assert.equal(driftRate(T, { peak: true }), 0.02)
  assert.equal(driftRate(T, { rate: 0.5 }), 0.005, 'a scene asking for more is held to the cap')
  assert.equal(driftRate(T, { rate: 0.5, peak: true }), 0.02)
  assert.equal(driftRate(T, { rate: 0 }), 0, 'a scene may ask for none')
  assert.equal(driftRate(T, { rate: -1 }), 0)
})

test('driftScale grows slowly with time and starts at 1', () => {
  assert.equal(driftScale(0, 0.005), 1)
  near(driftScale(4, 0.005), 1.02)
})

// ---- sequencer, crowd, voice

test('chain: the next move starts when the previous is `overlap` done, each at its own pace', () => {
  const s = chain([0.6, 0.5, 0.5], 0.65, 0.28)
  near(s[0], 0.28)
  near(s[1], 0.28 + 0.6 * 0.65)
  near(s[2], 0.28 + 0.6 * 0.65 + 0.5 * 0.65)
  assert.deepEqual(chain([], 0.5), [])
  const gaps = s.slice(1).map((v, i) => v - s[i])
  assert.notEqual(gaps[0], gaps[1], 'uneven durations give an uneven rhythm')
})

test('crowd: 87 items finish in one second, not 90 ms each', () => {
  const n = 87
  const last = crowd(n - 1, n, 1)
  assert.ok(last < 1)
  assert.ok(crowd(1, n, 1) < 0.012, 'about 11 ms a tile')
  assert.equal(crowd(0, n), 0)
  assert.ok(crowd(10, 20, 2) > crowd(5, 20, 2))
  assert.equal(crowd(0, 0), 0,'an empty crowd does not divide by zero')
})

test('onVoice: the picture leads the spoken word by 150 ms and never goes below 0', () => {
  near(onVoice(2.0), 1.85)
  near(onVoice(2.0, 0.1), 1.9)
  assert.equal(onVoice(0.05), 0)
})

test('holdFor reads the one reading-time rule, not the measured reel formula', () => {
  assert.equal(holdFor(0), 0)
  near(holdFor(6), readingSec(6))
  near(holdFor(6), 2 + 6 / 3)
  near(holdFor(6, { readBaseSec: 3, readWordsPerSec: 2 }), 3 + 3, 1e-9)
  assert.ok(holdFor(6) > 0.4 + 0.33 * 6, 'longer than the reel formula')
})

test('bump rises and falls once, and is 0 outside its window', () => {
  assert.equal(bump(0.9, 1), 0)
  assert.equal(bump(1.6, 1, 0.5), 0)
  near(bump(1.25, 1, 0.5), 1)
  assert.ok(bump(1.1, 1, 0.5) > 0 && bump(1.1, 1, 0.5) < 1)
})

test('creep moves a held thing a little over its time and stops', () => {
  assert.equal(creep(0, 1, 2, 30), 0)
  near(creep(2, 1, 2, 30), 15)
  assert.equal(creep(9, 1, 2, 30), 30)
})

test('speedOf is the speed of a path in px a second at fps', () => {
  const pos = t => [t * 120, 0]
  near(speedOf(pos, 1, 60)[0], 120, 1e-6)
  assert.deepEqual(speedOf(() => [5, 5], 1, 60), [0, 0])
})

// ---- transitions

test('push: before it starts only the old scene, after it only the new, mid-way both with matched speed and a hidden overlap', () => {
  const p0 = pushAt(0.5, 1, 0.5)
  assert.equal(p0.state, 'before')
  assert.equal(pushAt(2, 1, 0.5).state, 'after')
  const mid = pushAt(1.15, 1, 0.5, { dist: 653 })
  assert.equal(mid.state, 'during')
  assert.ok(mid.fromX < 0 && mid.toX > 0, 'old leaves left, new arrives from the right')
  assert.ok(mid.fromOpacity < 1 && mid.toOpacity < 1 || mid.fromOpacity + mid.toOpacity >= 0.9)
  assert.ok(mid.k > 0.3, 'starts at speed: a third of the way after 30 percent of the time')
  const back = pushAt(1.15, 1, 0.5, { dir: 1, dist: 653 })
  assert.ok(back.fromX > 0, 'back goes the other way')
})

test('iris: a 3 px seed, ease-in growth to cover the frame, then only the new scene', () => {
  const W = 1920, H = 1080
  assert.equal(irisAt(0.9, 1, 0.34, 960, 540, W, H).state, 'before')
  const a = irisAt(1.0, 1, 0.34, 960, 540, W, H)
  assert.equal(a.state, 'during')
  near(a.r, 3, 1e-6)
  const half = irisAt(1.17, 1, 0.34, 960, 540, W, H)
  const full = irisAt(1.34, 1, 0.34, 960, 540, W, H)
  assert.equal(full.state, 'after')
  assert.ok(half.r < 0.4 * (a.maxR + 3), 'ease-in: half time, under 40 percent of the reach')
  const corner = irisAt(1.1, 1, 0.34, 0, 0, W, H)
  assert.ok(corner.maxR >= Math.hypot(W, H), 'a corner seed has to reach the far corner')
})

test('carry: the shell morphs between two rects, old content fades out first, new fades in, swap hidden at peak speed', () => {
  const a = { x: 100, y: 100, w: 400, h: 200 }
  const b = { x: 900, y: 500, w: 800, h: 400 }
  const s = carryAt(0, 1, a, b, 0.57)
  assert.deepEqual(s.rect, a)
  assert.equal(s.outA, 1)
  assert.equal(s.inB, 0)
  const e = carryAt(5, 1, a, b, 0.57)
  assert.deepEqual(e.rect, b)
  assert.equal(e.outA, 0)
  assert.equal(e.inB, 1)
  const m = carryAt(1.3, 1, a, b, 0.57)
  assert.ok(m.rect.x > a.x && m.rect.x < b.x)
  assert.ok(m.outA + m.inB < 1.9)
})

test('carry: the old and the new words are never on screen together (they would garble where they overlap)', () => {
  const a = { x: 100, y: 100, w: 400, h: 200 }
  const b = { x: 900, y: 500, w: 800, h: 400 }
  for (let i = 0; i <= 120; i++) {
    const c = carryAt(1 + (0.57 * i) / 120, 1, a, b, 0.57)
    assert.equal(Math.min(c.outA, c.inB), 0, `at step ${i}: out ${c.outA}, in ${c.inB}`)
  }
})

test('camera: holds at each stop and glides between them', () => {
  const keys = [{ t: 0, x: 960, y: 540, z: 1 }, { t: 3, x: 1400, y: 700, z: 1.5 }, { t: 6, x: 400, y: 300, z: 1 }]
  assert.deepEqual({ x: cameraAt(keys, 0).x, z: cameraAt(keys, 0).z }, { x: 960, z: 1 })
  assert.equal(cameraAt(keys, 1.0).x, 960, 'still holding before the move')
  const mid = cameraAt(keys, 2.7, 0.6)
  assert.ok(mid.x > 960 && mid.x < 1400)
  assert.equal(cameraAt(keys, 3, 0.6).x, 1400)
  assert.equal(cameraAt(keys, 4.5, 0.6).x, 1400, 'holds at the second stop')
  assert.equal(cameraAt(keys, 99, 0.6).x, 400)
})

test('transition budget: a video may use at most `budget` transitions and each needs a cause; a hard cut is free', () => {
  const shots = [
    { name: 'a', transition: { type: 'push', cause: 'next step' } },
    { name: 'b' },
    { name: 'c', transition: { type: 'cut' } },
    { name: 'd', transition: { type: 'iris', cause: 'the click' } },
  ]
  assert.deepEqual(transitionProblems(shots, 3), [])
  assert.match(transitionProblems(shots, 1).join(' '), /budget/)
  const noCause = [{ name: 'x', transition: { type: 'push' } }]
  assert.match(transitionProblems(noCause, 3).join(' '), /cause/)
  assert.match(transitionProblems([{ name: 'y', transition: { type: 'spin', cause: 'x' } }], 3).join(' '), /type/)
  assert.deepEqual(transitionProblems([], 3), [])
  assert.deepEqual(transitionProblems(undefined, 3), [])
})

// ---- colours, dim, grain

import { alpha, rgb, shade } from '../lib/kit/colors.mjs'
import { dimLevel, grainStep } from '../lib/kit/timing.mjs'

test('colours: shade moves toward white or black and alpha writes rgba; a bad colour is grey, not a crash', () => {
  assert.deepEqual(rgb('#102030'), [16, 32, 48])
  assert.deepEqual(rgb('#fff'), [255, 255, 255])
  assert.deepEqual(rgb('nope'), [128, 128, 128])
  assert.equal(shade('#000000', 0.5), '#808080')
  assert.equal(shade('#ffffff', -0.5), '#808080')
  assert.equal(shade('#336699', 0), '#336699')
  assert.equal(alpha('#ff0000', 0.5), 'rgba(255, 0, 0, 0.500)')
  assert.equal(alpha('#ff0000', 4), 'rgba(255, 0, 0, 1.000)')
})

test('dimLevel: full at 0, the dim level at 1, a straight line between, clamped', () => {
  assert.equal(dimLevel(0, 0.3), 1)
  near(dimLevel(1, 0.3), 0.3)
  near(dimLevel(0.5, 0.3), 0.65)
  near(dimLevel(7, 0.3), 0.3)
})

test('grain: the same frame always gives the same offset, it steps every 2 frames, and stays inside the tile', () => {
  assert.deepEqual(grainStep(10), grainStep(10))
  assert.deepEqual(grainStep(10), grainStep(11))
  assert.notDeepEqual(grainStep(10), grainStep(12))
  for (let f = 0; f < 500; f += 7) for (const v of grainStep(f)) assert.ok(v >= 0 && v < 256)
})

import { markK } from '../lib/kit/timing.mjs'

test('markK: a line lights over the dim time from its start and falls away from its end', () => {
  assert.equal(markK(0, 1, 3), 0)
  near(markK(1.15, 1, 3, 0.3), 0.5)
  assert.equal(markK(2, 1, 3, 0.3), 1)
  near(markK(3.15, 1, 3, 0.3), 0.5)
  assert.equal(markK(9, 1, 3, 0.3), 0)
  assert.equal(markK(9, 1, undefined, 0.3), 1, 'no end: it stays marked')
})

import { tokensFromConfig } from '../lib/kit/tokens.mjs'

test('tokensFromConfig: the flat motion keys and motion.tokens land in the table, tokens win, a missing block gives the default', () => {
  assert.deepEqual(tokensFromConfig(undefined), TOKENS)
  const t = tokensFromConfig({ drift: 0.004, peakDrift: 0.015, grain: 0.03, deadSec: 3, transitions: { budget: 2 }, tokens: { dim: 0.28, dur: { tile: 0.25 } } })
  assert.equal(t.drift.rate, 0.004)
  assert.equal(t.drift.peak, 0.015)
  assert.equal(t.grain, 0.03)
  assert.equal(t.deadSec, undefined, 'an old deadSec is ignored: the 4 s hold rule is gone')
  assert.equal(TOKENS.deadSec, undefined)
  assert.equal(t.transitions.budget, 2)
  assert.equal(t.dim, 0.28)
  assert.equal(t.dur.tile, 0.25)
  assert.equal(t.dur.layout, TOKENS.dur.layout)
  assert.equal(tokensFromConfig({ drift: 0.004, tokens: { drift: { rate: 0.003 } } }).drift.rate, 0.003, 'motion.tokens overrides the flat key')
  assert.deepEqual(tokenProblems(t), [])
  assert.equal(TOKENS.drift.rate, 0, 'the default table is untouched')
})

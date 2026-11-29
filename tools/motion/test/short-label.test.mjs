// Panel labels of a Short's stack frame (frame.top.label, frame.bottom.label): where they sit, what the Short shot gets,
// what the scene draws, what the lint refuses.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { build } from '../hf/Short/scene.mjs'
import { labelProblems, labelsOf } from '../lib/short-label.mjs'
import { shortProps, shortTiming } from '../lib/short-props.mjs'
import { frameOf } from '../lib/short-time.mjs'
import { framed, stateAt } from './helpers/frames.mjs'
import { plainStyle } from './helpers/styles.mjs'

const defaults = JSON.parse(fs.readFileSync(new URL('../../../config/defaults.json', import.meta.url), 'utf8'))
const plate = { opacity: 0.85, padX: 22, padY: 6, radius: 8 }
const style = { ...plainStyle(), typePlate: plate }
const cfg = (st = style) => ({ ...defaults, paths: { output: '/m' }, shorts: { ...defaults.shorts, style: st } })
const stack = (top = {}, bottom = {}) => ({ mode: 'stack', top: { crop: [0, 0, 1920, 1080], ...top }, bottom: { src: 'A', in: 0, crop: [1920, 0, 1920, 1080], ...bottom } })
const opts = { style, safe: defaults.shorts.safeBox, look: defaults.shorts.look }

test('labelsOf: a label sits in its panel, in the safe box, a margin from the corner; the top-left default', () => {
  const [a, b] = labelsOf(stack({ label: { text: 'Real Miami' } }, { label: { text: 'Our city' } }), opts)
  assert.deepEqual([a.panel, a.text, a.pos], ['top', 'REAL MIAMI', 'top-left'])
  assert.deepEqual([b.panel, b.text, b.pos], ['bottom', 'OUR CITY', 'top-left'])
  const s = defaults.shorts.safeBox
  // the top panel is 958 px tall and runs from 0, but a label never goes above the safe box: its first row is the top
  assert.equal(a.x, s.x0)
  assert.equal(a.y, s.y0 + 24)
  // the bottom panel starts at 962 (958 and the 4 px rule); both labels share the larger offset, 314
  assert.equal(b.y, 962 + 314)
  for (const l of [a, b]) {
    assert.ok(l.x >= s.x0 && l.x + l.w <= s.x1, JSON.stringify(l))
    assert.equal(l.h, 36 + 2 * plate.padY)
    assert.ok(l.w > 2 * plate.padX)
  }
  assert.ok(a.y >= s.y0 && a.y + a.h <= s.y1)
})

test('labelsOf: bottom and right positions, kept inside the panel and the safe box', () => {
  const [a, b] = labelsOf(stack({ label: { text: 'A', pos: 'bottom-left' } }, { label: { text: 'B', pos: 'bottom-right' } }), opts)
  assert.equal(a.y + a.h, 958 - 24)
  const s = defaults.shorts.safeBox
  assert.equal(b.x + b.w, s.x1)
  // the bottom panel runs to 1920, past the safe box: the label stops at the safe box's bottom edge
  assert.equal(b.y + b.h, s.y1 - 24)
})

test('labelsOf: two labels on the same side sit at the same offset in their panels, the larger one', () => {
  const [a, b] = labelsOf(stack({ label: { text: 'Real Miami', pos: 'top-right' } }, { label: { text: 'Our city', pos: 'top-right' } }), opts)
  assert.equal(a.y, 314)
  assert.equal(b.y, 962 + 314)
  assert.equal(a.y - 0, b.y - 962)
  // the bottom panel label passes the safe box (y 1250) but stays in its panel and above y 1500
  assert.ok(b.y + b.h > defaults.shorts.safeBox.y1 && b.y + b.h < 1500)
  assert.equal(a.x + a.w, defaults.shorts.safeBox.x1)
  assert.equal(b.x + b.w, defaults.shorts.safeBox.x1)
})

test('labelsOf: a single label, or labels on different sides, keep their own offset', () => {
  const [one] = labelsOf(stack({}, { label: { text: 'Our city', pos: 'top-right' } }), opts)
  assert.equal(one.y, 962 + 24)
  const [t, bt] = labelsOf(stack({ label: { text: 'A', pos: 'top-left' } }, { label: { text: 'B', pos: 'bottom-left' } }), opts)
  assert.equal(t.y, 314)
  assert.equal(bt.y + bt.h, 1250 - 24)
})

test('labelsOf: no label, no box; a frame that is not a stack has none', () => {
  assert.deepEqual(labelsOf(stack(), opts), [])
  assert.deepEqual(labelsOf({ mode: 'crop', crop: [0, 0, 1216, 2160] }, opts), [])
  assert.deepEqual(labelsOf(undefined, opts), [])
})

test('labelProblems: text, position and the frame it sits in', () => {
  assert.deepEqual(labelProblems(stack({ label: { text: 'REAL', pos: 'top-right' } })), [])
  assert.match(labelProblems(stack({ label: { text: '' } })).join('|'), /top label: text is 1 to 24 characters/)
  assert.match(labelProblems(stack({}, { label: { text: 'X', pos: 'middle' } })).join('|'), /bottom label: pos is one of top-left, top-right, bottom-left, bottom-right/)
  assert.match(labelProblems({ mode: 'crop', crop: [0, 0, 2, 2], label: { text: 'X' } }).join('|'), /a label is for a stack panel/)
})

const raw = { name: 'S', fps: 30, width: 1080, height: 1920, media: { A: '/m/a.mp4' }, beats: [
  { label: 'One', src: 'A', in: 0, dur: 2, frame: { mode: 'crop', crop: [0, 0, 1216, 2160] } },
  { label: 'Two', src: 'A', in: 2, dur: 3, frame: stack({ label: { text: 'Real Miami' } }, { label: { text: 'Our city' } }) },
] }
const shot = { name: 'short', composition: 'Short', props: { beats: { 1: { type: [{ text: 'HI', at: 0 }] } } } }

test('shortProps gives each stack beat its labels, by beat number', () => {
  const p = shortProps({ raw, config: cfg(), shot, heroFile: (i) => `/m/focus/beat-${i}.mp4` })
  assert.deepEqual(Object.keys(p.labels), ['2'])
  assert.deepEqual(p.labels[2].map((l) => l.text), ['REAL MIAMI', 'OUR CITY'])
})

test('the scene draws a label on its beat only, in the plate style and the ink role', async () => {
  const ctx = { width: 540, height: 960, fps: 30, media: { 'file:/m/focus/beat-0.mp4': '/nope', 'file:/m/focus/beat-1.mp4': '/nope' }, scratch: fs.mkdtempSync(path.join(os.tmpdir(), 'yt-short-label-')) }
  const p = shortProps({ raw, config: cfg(), shot, heroFile: (i) => `/m/focus/beat-${i}.mp4` })
  // no real frames: the scene gets no heroes, so each beat draws its type
  const html = (await build({ ...p, heroes: {}, beats: { 1: { type: [{ text: 'HI', at: 0 }] }, 2: { type: [{ text: 'HO', at: 0 }] } } }, ctx)).files['index.html']
  const label = framed(html).find((e) => e.text === 'REAL MIAMI')
  assert.ok(label, 'the REAL MIAMI label is drawn')
  assert.match(label.style, /color:var\(--s-ink\)/)
  assert.match(label.style, /background:rgba\(16, 20, 24, 0\.85\)/)
  assert.match(label.style, /border-radius:8px/)
  assert.ok(framed(html).find((e) => e.text === 'OUR CITY'))
  const [from, to] = [frameOf(shortTiming(raw)[1].start), frameOf(shortTiming(raw)[1].start + 3)]
  assert.equal(stateAt(label.frames, from - 1).display, 'none')
  assert.equal(stateAt(label.frames, from).display, 'block')
  assert.equal(stateAt(label.frames, to).display, 'none')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { motionStyleProblems, tweenStyleWarnings, tweensOf } from '../lib/tween-style.mjs'
import { validate } from '../../core/lib/validate.mjs'

const base = { slug: 's', title: 't', pitch: { id: 'x' } }
const validateVideo = (extra) => validate('video', { ...base, ...extra })

const attr = (v) => JSON.stringify(v).replace(/"/g, '&quot;')
const page = (...lists) => lists.map((l, i) => `<div id="e${i}" data-tween="${attr(l)}"></div>`).join('\n')
const style = { ease: 'out', durations: [0.25, 0.5, 0.9] }

test('tweens are read from data-tween, moves only: sets, hits and pops are left out', () => {
  const html = page([{ at: 0, dur: 0.5, ease: 'out', from: { y: 30 }, to: { y: 0 } }, { at: 1, set: { opacity: 1 } }, { at: 1, dur: 0.05, ease: 'wipe', from: { x: 0 }, to: { x: 1 } }])
  assert.deepEqual(tweensOf(html).map((t) => [t.ease, t.dur]), [['out', 0.5]])
  assert.deepEqual(tweensOf('<div data-tween="not json"></div>'), [])
})

test('a page that holds to the ease and the durations has no warnings', () => {
  const html = page([{ at: 0, dur: 0.5, ease: 'out', from: { y: 30 }, to: { y: 0 } }, { at: 0, dur: 0.3, ease: 'linear', from: { opacity: 0 }, to: { opacity: 1 } }, { at: 1, dur: 0.9, ease: 'out', from: { x: 5 }, to: { x: 0 } }])
  assert.deepEqual(tweenStyleWarnings(html, style, 'intro'), [])
})

test('another ease and a duration outside the set are each warned about once per shot', () => {
  const html = page([{ at: 0, dur: 0.5, ease: 'inOut', from: { y: 30 }, to: { y: 0 } }, { at: 0, dur: 0.7, ease: 'out', from: { x: 9 }, to: { x: 0 } }, { at: 0, dur: 0.52, ease: 'out', from: { x: 9 }, to: { x: 0 } }])
  const w = tweenStyleWarnings(html, style, 'intro')
  assert.equal(w.length, 2)
  assert.match(w[0], /^intro: 1 of 3 tweens ease with inOut; this video's ease is out/)
  assert.match(w[1], /^intro: 1 of 3 tweens last 0.7 s; this video's durations are 0.25, 0.5, 0.9 s, within 0.04/)
})

test('a linear opacity fade is allowed to stay linear and its time is not held to the set', () => {
  const html = page([{ at: 0, dur: 0.27, ease: 'linear', from: { opacity: 0 }, to: { opacity: 1 } }, { at: 0, dur: 0.6, ease: 'linear', from: { x: 0 }, to: { x: 4 } }])
  const w = tweenStyleWarnings(html, style, 's')
  assert.equal(w.length, 2)
  assert.match(w[0], /1 of 2 tweens ease with linear/)
})

test('no style, or a broken style, gives no warnings; the style itself is checked', () => {
  const html = page([{ at: 0, dur: 0.7, ease: 'inOut', from: { y: 3 }, to: { y: 0 } }])
  assert.deepEqual(tweenStyleWarnings(html, undefined), [])
  assert.deepEqual(tweenStyleWarnings(html, { ease: 'nope', durations: [1] }), [])
  assert.match(motionStyleProblems({ ease: 'nope', durations: [] }).join('\n'), /not an ease the kit has[\s\S]*durations must be a list/)
  assert.deepEqual(motionStyleProblems(style), [])
  assert.deepEqual(motionStyleProblems(undefined), [])
})

test('video.schema.json accepts a motionStyle and refuses a wrong one', () => {
  assert.deepEqual(validateVideo({ motionStyle: { ease: 'out', durations: [0.25, 0.5], tolerance: 0.05, why: 'owner, 2026-11-20: one feel' } }), [])
  assert.ok(validateVideo({ motionStyle: { ease: 'out' } }).length > 0)
  assert.ok(validateVideo({ motionStyle: { ease: 'out', durations: [-1] } }).length > 0)
  assert.ok(validateVideo({ motionStyle: { ease: 'out', durations: [1], extra: 1 } }).length > 0)
})

test('the shot props carry the video motionStyle, and nothing when it has none', async () => {
  const { shotProps } = await import('../lib/shots.mjs')
  const { loadConfig } = await import('../../core/lib/project.mjs')
  const { config } = loadConfig(null)
  const l = { shots: [{ name: 'a', composition: 'Card', props: { seconds: 1 } }] }
  assert.equal(shotProps(l, l.shots[0], { config, cut: null }).motionStyle, undefined)
  assert.deepEqual(shotProps(l, l.shots[0], { config: { ...config, motionStyle: style }, cut: null }).motionStyle, style)
})

test('a motionStyle with the expo ease and its durations has no problems', () => {
  assert.deepEqual(motionStyleProblems({ ease: 'expo', durations: [0.65, 1.7] }), [])
  const html = page([{ at: 0, dur: 0.65, ease: 'expo', from: { y: 30 }, to: { y: 0 } }, { at: 1, dur: 1.7, ease: 'expo', from: { x: 5 }, to: { x: 0 } }])
  assert.deepEqual(tweenStyleWarnings(html, { ease: 'expo', durations: [0.65, 1.7] }), [])
})

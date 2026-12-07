import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { build } from '../hf/Short/scene.mjs'
import { shortProps, shortTiming } from '../lib/short-props.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { NO_STYLE } from '../lib/short-style.mjs'
import { frameOf } from '../lib/short-time.mjs'
import { framed, stateAt } from './helpers/frames.mjs'
import { plainStyle, steppedStyle } from './helpers/styles.mjs'

const defaults = JSON.parse(fs.readFileSync(new URL('../../../config/defaults.json', import.meta.url), 'utf8'))
const config = (style) => ({ ...defaults, paths: { output: '/m' }, shorts: { ...defaults.shorts, ...(style ? { style } : {}) } })

// a Short of three beats: 2 s of footage, a 3 s designed beat, 1.5 s of footage
const raw = { name: 'S', fps: 30, width: 1080, height: 1920, media: { A: '/m/a.mp4' }, beats: [
  { label: 'Hook', src: 'A', in: 10, dur: 2, hookEnd: true, voice: 'It saved.' },
  { label: 'Count', placeholder: 3 },
  { label: 'End', src: 'A', in: 20, dur: 1.5 },
] }
const ctx = { width: 540, height: 960, fps: 30, media: {}, scratch: fs.mkdtempSync(path.join(os.tmpdir(), 'yt-short-scene-')) }

test('shortTiming gives each beat its start and length on the Short timeline, in frames of the cut', () => {
  assert.deepEqual(shortTiming(raw), [{ beat: 1, start: 0, dur: 2 }, { beat: 2, start: 2, dur: 3 }, { beat: 3, start: 5, dur: 1.5 }])
})

test('shortProps fills timing, the footage beats\' vertical renders, the style and the kit; no style is refused', () => {
  const shot = { name: 'short', composition: 'Short', props: { beats: { 2: { type: [{ text: 'SAVED', at: 0 }] } } } }
  const p = shortProps({ raw, config: config(plainStyle()), shot, heroFile: (i) => `/m/focus/beat-${i}.mp4` })
  assert.equal(p.seconds, 6.5)
  assert.deepEqual(p.heroes, { 1: { file: 'file:/m/focus/beat-0.mp4', sharp: false }, 3: { file: 'file:/m/focus/beat-2.mp4', sharp: false } })
  assert.equal(p.style.name, plainStyle().name)
  assert.deepEqual(p.kit, defaults.shorts.kit)
  assert.throws(() => shortProps({ raw, config: config(null), shot, heroFile: () => '/x.mp4' }), { message: NO_STYLE })
  assert.throws(() => shortProps({ raw, config: config(plainStyle()), shot, heroFile: () => null }), /beat 1 "Hook" has no vertical render yet; run yt cut focus/)
})

test('a fit frame makes the hero a centred band, and the scene refuses an under hero for it', async () => {
  const fitRaw = { ...raw, beats: [{ ...raw.beats[0], frame: { mode: 'fit', crop: [0, 0, 3840, 2160] } }, raw.beats[1], raw.beats[2]] }
  const shot = { name: 'short', composition: 'Short', props: { beats: {} } }
  const p = shortProps({ raw: fitRaw, config: config(plainStyle()), shot, heroFile: (i) => `/m/focus/beat-${i}.mp4` })
  assert.deepEqual(p.heroes[1].band, { x: 0, y: 656, w: 1080, h: 608 })
  assert.equal(p.heroes[3].band, undefined)
  await assert.rejects(() => build({ ...p, beats: { 1: { hero: 'under' }, 2: { counter: { to: 3, at: 0, fill: 'bar' } } }, format: { width: 1080, height: 1920, fps: 30 } }, { ...ctx, seconds: 6.5, media: { 'file:/m/focus/beat-0.mp4': '/nope.mp4' } }), /fit frame draws a band/)
})

const props = (style, beats, more = {}) => ({
  beats,
  timing: shortTiming(raw),
  heroes: {},
  style,
  kit: defaults.shorts.kit,
  safe: defaults.shorts.safeBox,
  seconds: 6.5,
  format: { width: 1080, height: 1920, fps: 30 },
  ...more,
})

test('one page for the whole Short: type on beat 1, a counter on beat 2 starting at beat 2\'s start', async () => {
  const st = steppedStyle()
  const p = props(st, { 1: { type: [{ text: 'IT SAVED', at: 0 }] }, 2: { counter: { to: 42, at: 0.5, fill: 'bar' } }, 3: { type: [{ text: 'DONE', at: 0 }] } })
  const { files } = await build(p, { ...ctx, seconds: 6.5 })
  const html = files['index.html']
  assert.match(html, /data-duration="6.5"/)
  assert.match(html, /--s-ink:/)
  assert.ok(files['vendor/yt-kit.js'] && files['vendor/gsap.min.js'])
  const values = framed(html).filter((e) => /^\d+$/.test(e.text))
  const zero = values.find((e) => e.text === '0')
  const shownFrom = (e) => e.frames.find(([, q]) => q.display === 'block')[0]
  assert.equal(shownFrom(zero), frameOf(2.5))
  assert.equal(shownFrom(values.find((e) => e.text === '42')), frameOf(2.5 + st.motion.counterSec))
  // each beat's layer shows from its start to its end only
  const layers = [...html.matchAll(/data-beat="(\d+)"[^>]*data-frames="([^"]*)"/g)].map((m) => [Number(m[1]), JSON.parse(m[2].replace(/&quot;/g, '"'))])
  assert.deepEqual(layers.map(([b]) => b), [1, 2, 3])
  assert.equal(stateAt(layers[1][1], frameOf(2) - 1).display, 'none')
  assert.equal(stateAt(layers[1][1], frameOf(2)).display, 'block')
  assert.equal(stateAt(layers[1][1], frameOf(5)).display, 'none')
  assert.doesNotMatch(html, /Martian Mono|#ffd60a|#3ad6ff/i)
})

test('a beat with no piece and no footage is refused; a footage beat with no piece is a full hero', async () => {
  const p = props(plainStyle(), { 1: { type: [{ text: 'IT SAVED', at: 0 }] } })
  await assert.rejects(build(p, { ...ctx, seconds: 6.5 }), /beat 2 has nothing to draw/)
  await assert.rejects(build({ ...p, style: undefined }, { ...ctx, seconds: 6.5 }), { message: NO_STYLE })
})

test('the Short shot\'s props are checked: known pieces, beats of the cut, one depth cause each', () => {
  const p = props(plainStyle(), { 1: { type: [{ text: 'A', at: 0 }] }, 2: { wobble: {} }, 9: { type: [{ text: 'B', at: 0 }] }, 3: { depth: {} } })
  const bad = sceneProblems('Short', p).join('\n')
  assert.match(bad, /Short: beat 2: "wobble" is not a kit piece \(type, counter, standIn, hero, depth, block\)/)
  assert.match(bad, /Short: beat 9 is not a beat of the Short \(it has 3\)/)
  assert.match(bad, /Short: beat 3: a depth move needs a cause/)
  assert.match(sceneProblems('Short', props(plainStyle(), {}, { spine: { steps: [1, 1] } })).join('\n'), /Short: spine steps end on beats in order, each once/)
})

test('a portrait draft renders at half size (540x960); a landscape draft keeps its third', async () => {
  const { hfFrame } = await import('../lib/hf-shot.mjs')
  const { PROFILES } = await import('../lib/cache.mjs')
  assert.deepEqual(hfFrame({ width: 1080, height: 1920, fps: 30 }, PROFILES.draft), { width: 540, height: 960, fps: 30 })
  assert.deepEqual(hfFrame({ width: 1080, height: 1920, fps: 30 }, PROFILES.final), { width: 1080, height: 1920, fps: 30 })
  assert.deepEqual(hfFrame({ width: 3840, height: 2160, fps: 30 }, PROFILES.draft), { width: 1280, height: 720, fps: 30 })
})

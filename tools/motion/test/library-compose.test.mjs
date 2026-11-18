import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compose, clashesOf, suggest, SECTION_ORDER } from '../lib/library/compose.mjs'

const c = (id, cat, extra = {}) => ({ id, cat, name: extra.name ?? id, piece: extra.piece ?? `${id} piece`, numbers: [], goes: [], clashes: {}, ...extra })

test('compose.mjs has no imports, so the browser can load it', () => {
  const src = readFileSync(new URL('../lib/library/compose.mjs', import.meta.url), 'utf8')
  assert.equal(/^\s*import\s/m.test(src), false)
  assert.equal(/\brequire\(|node:/.test(src), false)
})

test('sections come in the fixed order, whatever the strip order', () => {
  const strip = [c('snd', 'sound'), c('cam', 'camera'), c('sty', 'style'), c('typ', 'type'), c('grd', 'light-grade'), c('lns', 'lens'), c('trn', 'transition'), c('ani', 'animation')]
  const out = compose({ components: strip, target: 'video', lengthSec: 6 })
  assert.deepEqual(out.sections.map((s) => s.cat), SECTION_ORDER)
  assert.match(out.text, /^Look: /)
  assert.match(out.text, /Target: video model shot, 6 s\./)
})

test('the same strip gives the same text', () => {
  const strip = [c('a', 'style', { name: 'Pixel art' }), c('b', 'camera', { name: 'Slow dolly in' })]
  assert.equal(compose({ components: strip }).text, compose({ components: [...strip] }).text)
})

test('the summary names the style first and the strongest pieces', () => {
  const out = compose({ components: [c('a', 'style', { name: 'Pixel art' }), c('b', 'camera', { name: 'Slow dolly in' }), c('d', 'light-grade', { name: 'Bleach bypass' })] })
  assert.equal(out.summary, 'Pixel art look with bleach bypass and slow dolly in.')
})

test('a still leaves out camera, transition, animation and sound, and says so', () => {
  const strip = [c('s', 'style'), c('k', 'camera'), c('t', 'transition'), c('a', 'animation'), c('n', 'sound'), c('g', 'light-grade')]
  const out = compose({ components: strip, target: 'still' })
  assert.deepEqual(out.dropped.map((d) => d.id), ['k', 't', 'a', 'n'])
  assert.deepEqual(out.sections.map((s) => s.cat), ['style', 'light-grade'])
  assert.match(out.text, /Target: still picture\. Camera, transition, animation and sound pieces are left out\./)
  assert.match(out.text, /Left out: /)
})

test('a still of only camera pieces refuses', () => {
  assert.throws(() => compose({ components: [c('k', 'camera')], target: 'still' }), /nothing is left/)
})

test('numbers keep their values, and an unverified number keeps the word about', () => {
  const comp = c('x', 'camera', { piece: 'Push in.', numbers: [{ v: '4 to 7 frames', src: 'r', tag: 'UNVERIFIED' }, { v: '1/48 s', src: 'r', tag: 'MEASURED' }, { v: 'about 1 s pull', src: 'r', tag: 'UNVERIFIED' }] })
  const t = compose({ components: [comp] }).sections[0].text
  assert.match(t, /Numbers: about 4 to 7 frames; 1\/48 s; about 1 s pull\./)
})

test('a number the piece already says is not repeated, unless it is unverified', () => {
  const comp = c('x', 'camera', { piece: 'Cut in 12 frames.', numbers: [{ v: '12 frames', src: 'r', tag: 'CONVENTION' }, { v: '3 s', src: 'r', tag: 'UNVERIFIED' }] })
  assert.equal(compose({ components: [comp] }).sections[0].text, 'Cut in 12 frames. Numbers: about 3 s.')
})

test('clashesOf follows the data from either side, and two camera moves clash by default', () => {
  const a = c('pix', 'style', { clashes: { blur: 'smears the grid' } })
  const b = c('blur', 'light-grade')
  assert.deepEqual(clashesOf([a, b]), [{ a: 'pix', b: 'blur', why: 'smears the grid' }])
  assert.deepEqual(clashesOf([b, a]).map((x) => x.why), ['smears the grid'])
  const m1 = c('m1', 'camera'), m2 = c('m2', 'camera'), m3 = c('m3', 'camera', { goes: ['m1'] })
  assert.equal(clashesOf([m1, m2]).length, 1)
  assert.match(clashesOf([m1, m2])[0].why, /Two camera moves/)
  assert.equal(clashesOf([m1, m3]).length, 0)
})

test('compose reports the clashes and lists them in the text', () => {
  const out = compose({ components: [c('m1', 'camera', { name: 'Whip pan' }), c('m2', 'camera', { name: 'Crash zoom' })] })
  assert.equal(out.clashes.length, 1)
  assert.match(out.text, /Watch for: Whip pan with Crash zoom, two camera moves/)
})

test('duplicates count once and bad input throws plain messages', () => {
  const a = c('a', 'style')
  assert.equal(compose({ components: [a, a] }).sections.length, 1)
  assert.throws(() => compose({ components: [] }), /empty/)
  assert.throws(() => compose({ components: [a], target: 'film' }), /target must be/)
  assert.throws(() => compose({ components: [a], lengthSec: 0 }), /lengthSec/)
})

test('suggest ranks by links, skips clashes and a second camera move', () => {
  const strip = [c('pix', 'style', { goes: ['steps', 'chip'], clashes: { blur: 'no' } }), c('dolly', 'camera', { goes: ['rack'] })]
  const catalog = [
    ...strip,
    c('blur', 'light-grade', { goes: ['pix'] }),
    c('steps', 'animation'),
    c('chip', 'sound', { goes: ['pix'] }),
    c('rack', 'lens'),
    c('whip', 'camera', { goes: ['dolly'] }),
    c('lonely', 'type'),
  ]
  const got = suggest(strip, catalog)
  assert.deepEqual(got.map((x) => x.id), ['steps', 'chip', 'rack'])
  assert.deepEqual(got[1].because, ['pix'])
})

test('suggest on an empty strip offers the channel defaults', () => {
  const cat = [c('a', 'style'), c('h', 'style', { house: true }), c('hc', 'transition', { house: true })]
  assert.deepEqual(suggest([], cat).map((x) => x.id), ['h', 'hc'])
})

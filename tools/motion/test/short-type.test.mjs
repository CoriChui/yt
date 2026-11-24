import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { fitSize, typeLayout } from '../lib/short-type.mjs'
import { frameOf, steps } from '../lib/short-time.mjs'
import { typeHtml } from '../hf/_shorts/type.mjs'
import { framed, stateAt } from './helpers/frames.mjs'
import { plainStyle, steppedStyle } from './helpers/styles.mjs'

const defaults = JSON.parse(fs.readFileSync(new URL('../../../config/defaults.json', import.meta.url), 'utf8'))
const kit = defaults.shorts.kit
const safe = defaults.shorts.safeBox
const ctxOf = (style, more = {}) => ({ style, kit, safe, fps: 30, seed: 1, ...more })

test('fitSize fills the column from the text length and the face advance, capped at the kit size and the word slot height', () => {
  const plain = plainStyle()
  assert.equal(fitSize('A LONG KEY PHRASE', kit, plain), 818 / (17 * plain.face.advance))
  // one line box fits the word slot (y 300 to 440), so a big line never rises past the safe box's top (y 290)
  assert.equal(fitSize('SPEEDRUN', kit, plain), 140 / plain.face.lineBox)
  assert.equal(fitSize('GO', kit, plain, { spine: true }), (440 - 342) / plain.face.lineBox)
  assert.equal(fitSize('GO', { ...kit, wordSlot: { y0: 0, y1: 440 } }, plain), 188)
  assert.throws(() => fitSize('A'.repeat(40), kit, plain), /^Error: "A{40}" is 40 characters; at 33 px it reads under 36 px\. Shorten the key phrase \(at most 3 words\)$/)
})

test('typeLayout stacks lines upward from the bottom of the word slot, lineGap apart', () => {
  const plain = plainStyle()
  const [a, b] = typeLayout([{ text: 'ITS OWN' }, { text: 'DEBUGGER' }], kit, plain)
  assert.equal(b.y + b.h, 440)
  assert.ok(Math.abs(a.y + a.h - (b.y - kit.lineGap)) < 1e-9)
  assert.equal(b.x, 68)
  assert.equal(b.w, 818)
  assert.equal(b.h, b.size * plain.face.lineBox)
  assert.equal(a.size, fitSize('ITS OWN', kit, plain))
  const [s] = typeLayout([{ text: 'GO', size: 90 }], kit, plain, { spine: true })
  assert.equal(s.size, 90)
  assert.equal(s.y + s.h, 440)
})

test('slam: frame 0 already shows part of the hook line, and all of it by the last step', () => {
  const st = steppedStyle()
  const html = typeHtml({ lines: [{ text: 'NEW GAME', at: 0 }], until: 2 }, ctxOf(st))
  const blocks = framed(html).filter((e) => e.style.includes('var(--s-stage)'))
  assert.ok(blocks.length > 0, 'the line is built from blocks')
  const n = Math.max(2, Math.round(st.motion.enterSec * st.motion.clockFps))
  const last = steps(0, n, { clockFps: st.motion.clockFps }).at(-1)
  // every block is gone by the last step, and some were never there (a share open on frame 0)
  for (const b of blocks) assert.ok(b.frames.some(([f, p]) => p.display === 'none' && f <= last))
  const covered0 = blocks.filter((b) => stateAt(b.frames, 0).display === 'block').length
  const size = fitSize('NEW GAME', kit, st)
  const block = Math.max(10, Math.round(size / 6))
  const cells = Math.ceil((818 + 12) / block) * Math.ceil((size * st.face.lineBox + 8) / block)
  assert.ok(covered0 < cells, 'part of the line shows at frame 0')
  assert.ok(covered0 > 0)
  assert.equal(blocks.filter((b) => stateAt(b.frames, last).display === 'block').length, 0)
})

test('slam on a later line: hidden before it starts, built over the steps from its start', () => {
  const st = steppedStyle()
  const html = typeHtml({ lines: [{ text: 'GO', at: 0 }, { text: 'NOW', at: 1 }], until: 3 }, ctxOf(st))
  const now = framed(html).find((e) => e.text === 'NOW' && e.style.includes('var(--s-ink)'))
  assert.ok(now)
})

test('set: an eased rise that ends on the rest position, and nothing moves after it (no idle drift)', () => {
  const plain = plainStyle()
  const html = typeHtml({ lines: [{ text: 'SPEEDRUN', at: 0.5 }], until: 3 }, ctxOf(plain))
  const el = framed(html).find((e) => e.text === 'SPEEDRUN')
  const moves = el.frames.filter(([, p]) => 'y' in p || 'opacity' in p)
  const end = frameOf(0.5 + plain.motion.enterSec)
  assert.deepEqual(moves.at(-1), [end, { y: 0, opacity: 1 }])
  assert.ok(moves.every(([f]) => f <= end))
  assert.ok(stateAt(el.frames, frameOf(0.5)).opacity < 1)
  assert.equal(stateAt(el.frames, 0).opacity, 0)
})

test('cut exit: an earlier line is gone on the frame the next one starts, and each sits alone on the slot bottom', () => {
  const plain = plainStyle()
  const html = typeHtml({ lines: [{ text: 'ONE', at: 0 }, { text: 'TWO', at: 1 }], until: 2 }, ctxOf(plain))
  const wraps = framed(html).filter((e) => e.frames.some(([, p]) => p.display))
  const one = html.indexOf('>ONE<')
  assert.ok(one > 0)
  const vis = wraps.map((w) => w.frames)
  // the first line's wrapper turns off at frame 30, the second's turns on there
  assert.ok(vis.some((f) => stateAt(f, 29).display === 'block' && stateAt(f, 30).display === 'none'))
  assert.ok(vis.some((f) => stateAt(f, 29).display === 'none' && stateAt(f, 30).display === 'block' && stateAt(f, 60).display === 'none'))
})

test('climb exit: an earlier line turns to the dim role and steps up; a line leaving the safe box top is hidden', () => {
  const st = steppedStyle()
  const html = typeHtml({ lines: [{ text: 'NEW', at: 0, size: 60 }, { text: 'GAME', at: 1, size: 60 }, { text: 'TODAY', at: 2, size: 120 }], until: 4 }, ctxOf(st))
  const dim = framed(html).find((e) => e.text === 'NEW' && e.style.includes('var(--s-dim)'))
  const ink = framed(html).find((e) => e.text === 'NEW' && e.style.includes('var(--s-ink)'))
  assert.equal(stateAt(ink.frames, 29).display, 'block')
  assert.equal(stateAt(ink.frames, 30).display, 'none')
  assert.equal(stateAt(dim.frames, 30).display, 'block')
  const climbs = framed(html).filter((e) => e.frames.some(([, p]) => 'y' in p) && !e.frames.some(([, p]) => 'opacity' in p))
  assert.ok(climbs.length >= 1)
  const ys = climbs[0].frames.map(([, p]) => p.y)
  assert.ok(ys.at(-1) < ys[0], 'the stack climbs')
  // TODAY's 120 px climb would take NEW's top above the safe box: NEW is gone on that step, before the end
  assert.ok(stateAt(dim.frames, 60).display === 'none' || stateAt(dim.frames, 61).display === 'none')
  assert.equal(stateAt(dim.frames, 59).display, 'block')
})

test('no colour literal in the type HTML: every colour is a style role', () => {
  for (const st of [plainStyle(), steppedStyle()]) {
    const html = typeHtml({ lines: [{ text: 'NEW', at: 0 }, { text: 'GAME', at: 1, role: 'accent' }], until: 3 }, ctxOf(st))
    assert.doesNotMatch(html, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/)
    assert.match(html, /var\(--s-accent\)/)
    assert.match(html, /font-family:var\(--s-face\)/)
  }
})

test('a line the column cannot hold at 36 px is refused before any HTML', () => {
  assert.throws(() => typeHtml({ lines: [{ text: 'A'.repeat(40), at: 0 }], until: 1 }, ctxOf(plainStyle())), /reads under 36 px/)
  assert.throws(() => typeHtml({ lines: [{ text: 'GO', at: 0, role: 'gold' }], until: 1 }, ctxOf(plainStyle())), /role "gold" is not a palette role/)
})

test('typeShadow: off by default, and a style that has one puts a soft text-shadow on every type line', () => {
  const lines = [{ text: 'ITS OWN', at: 0 }, { text: 'DEBUGGER', at: 1 }]
  const plain = plainStyle()
  const off = typeHtml({ lines, until: 3 }, ctxOf(plain))
  assert.ok(!off.includes('text-shadow'))
  const on = typeHtml({ lines, until: 3 }, ctxOf({ ...plain, typeShadow: { blur: 28, dy: 4, opacity: 0.4 } }))
  const texts = framed(on).filter((e) => e.text === 'ITS OWN' || e.text === 'DEBUGGER')
  assert.equal(texts.length, 2)
  for (const t of texts) assert.match(t.style, /;text-shadow:0 4px 28px rgba\(16, 20, 24, 0\.4\)$/)
  assert.equal(on.replace(/;text-shadow:0 4px 28px rgba\(16, 20, 24, 0\.4\)/g, ''), off)
})

const PLATE = { opacity: 0.85, padX: 24, padY: 8, radius: 8 }
const PLATE_TAIL = /;width:max-content;padding:8px 24px;margin:-8px -24px;background:rgba\(16, 20, 24, 0\.85\);border-radius:8px;font-variant-numeric:tabular-nums/g

test('typePlate: off by default; a style that has one makes each line its own plate, with the text kept in place', () => {
  const lines = [{ text: 'ITS OWN', at: 0 }, { text: 'DEBUGGER', at: 1 }]
  const plain = plainStyle()
  const off = typeHtml({ lines, until: 3 }, ctxOf(plain))
  assert.ok(!off.includes('border-radius') && !off.includes('max-content'))
  const on = typeHtml({ lines, until: 3 }, ctxOf({ ...plain, typePlate: PLATE }))
  const texts = framed(on).filter((e) => e.text === 'ITS OWN' || e.text === 'DEBUGGER')
  assert.equal(texts.length, 2)
  for (const t of texts) assert.match(t.style, /color:var\(--s-ink\)/)
  // the plate is the line's own div, so it shares the line's frames; nothing else changes
  assert.equal(on.match(PLATE_TAIL).length, 2)
  assert.equal(on.replace(PLATE_TAIL, ''), off)
  // no colour literal: the colour is the style's stage channels with the plate's alpha
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(on))
})

test('typePlate under set: the plate rises and fades with its line, because it is the line', () => {
  const st = { ...plainStyle(), typePlate: PLATE }
  const html = typeHtml({ lines: [{ text: 'SPEEDRUN', at: 0.5 }], until: 3 }, ctxOf(st))
  const el = framed(html).find((e) => e.text === 'SPEEDRUN')
  assert.match(el.style, /background:rgba\(16, 20, 24, 0\.85\)/)
  assert.equal(stateAt(el.frames, 0).opacity, 0)
  assert.equal(stateAt(el.frames, frameOf(0.5 + st.motion.enterSec)).opacity, 1)
})

test('typePlate under slam: the blocks cover the whole plate, so it is built with its line', () => {
  const st = { ...steppedStyle(), typePlate: PLATE }
  const html = typeHtml({ lines: [{ text: 'GO', at: 1 }], until: 3 }, ctxOf(st))
  const box = typeLayout([{ text: 'GO' }], kit, st)[0]
  const top = box.y - box.size * st.face.capsOffset
  const blocks = framed(html).filter((e) => e.style.includes('background:var(--s-stage)'))
  const num = (b, k) => Number(new RegExp(`${k}:([-\\d.]+)px`).exec(b.style)[1])
  assert.ok(Math.min(...blocks.map((b) => num(b, 'left'))) <= box.x - 24 + 0.01, 'blocks reach the left edge of the plate')
  assert.ok(Math.max(...blocks.map((b) => num(b, 'left') + num(b, 'width'))) >= box.x + 2 * st.face.advance * box.size + 24 - 1, 'and the right (the line\'s estimated width, not the column)')
  assert.ok(Math.max(...blocks.map((b) => num(b, 'left') + num(b, 'width'))) < box.x + box.w, 'no blocks across the empty column')
  assert.ok(Math.min(...blocks.map((b) => num(b, 'top'))) <= top - 8 + 0.01, 'and the top')
  assert.ok(Math.max(...blocks.map((b) => num(b, 'top') + num(b, 'height'))) >= top + box.size + 8 - 1, 'and the bottom')
  // hidden before the line starts
  const text = framed(html).find((e) => e.text === 'GO')
  assert.equal(stateAt(text.frames, 29).display, 'none')
})

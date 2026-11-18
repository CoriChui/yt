// The play and pause rules behind the contact sheet: previews in view play on their own, the ones scrolled away pause,
// one loop draws them all, the small ones at GRID_FPS and the loupe every frame (createPlayer in previews.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GRID_FPS, createPlayer } from '../library/ui/previews.js'

const card = (name, extra = {}) => ({ name, isConnected: true, ...extra })
const names = (out) => out.map(([c]) => c.name).sort()
// frames of a 60 Hz display, from t ms
const vsync = (from, n, hz = 60) => Array.from({ length: n }, (_, i) => from + (i * 1000) / hz)

test('only previews that were shown play, and a hidden one stops', () => {
  const p = createPlayer()
  const a = card('a'), b = card('b'), c = card('c')
  p.show(a, 0)
  p.show(b, 0)
  assert.equal(p.size, 2)
  assert.deepEqual(names(p.frame(0)), ['a', 'b'])
  assert.equal(p.hide(b), true)
  assert.equal(p.hide(c), false, 'a preview that never played reports false')
  assert.deepEqual(names(p.frame(100)), ['a'])
  assert.equal(p.has(b), false)
})

test('a preview plays from its own start each time it scrolls in', () => {
  const p = createPlayer()
  const a = card('a')
  p.show(a, 1000)
  p.show(a, 1500) // shown again while playing keeps its clock
  assert.equal(p.frame(2000)[0][1], 1)
  p.hide(a)
  p.show(a, 5000)
  assert.equal(p.frame(5250)[0][1], 0.25)
})

test(`small previews draw at ${GRID_FPS} fps on 60 Hz and 120 Hz displays, the loupe on every frame`, () => {
  for (const hz of [60, 120]) {
    const lens = card('lens', { lens: true })
    const p = createPlayer({ fullRate: (c) => c.lens === true })
    const grid = Array.from({ length: 20 }, (_, i) => card(`g${i}`))
    grid.forEach((c) => p.show(c, 0))
    p.show(lens, 0)
    let gridDraws = 0, lensDraws = 0
    const frames = vsync(0, hz, hz) // one second
    for (const t of frames) {
      const out = p.frame(t)
      if (out.some(([c]) => c.name === 'g0')) {
        gridDraws++
        assert.equal(out.length, 21, 'a grid frame draws every playing preview')
      }
      if (out.some(([c]) => c === lens)) lensDraws++
    }
    assert.equal(lensDraws, frames.length, `loupe draws every frame at ${hz} Hz`)
    assert.equal(gridDraws, GRID_FPS, `${hz} Hz display gives ${gridDraws} grid frames a second`)
  }
})

test('previews that left the page are dropped, so nothing keeps the loop alive', () => {
  const p = createPlayer()
  const a = card('a'), b = card('b')
  p.show(a, 0)
  p.show(b, 0)
  b.isConnected = false
  assert.deepEqual(names(p.frame(0)), ['a'])
  assert.equal(p.size, 1)
  p.clear()
  assert.equal(p.size, 0)
  assert.deepEqual(p.frame(1000), [])
})

test('the page no longer waits for hover or focus, and the runner uses one observer and one loop', async () => {
  const { readFileSync } = await import('node:fs')
  const app = readFileSync(new URL('../library/ui/app.js', import.meta.url), 'utf8')
  const pv = readFileSync(new URL('../library/ui/previews.js', import.meta.url), 'utf8')
  assert.doesNotMatch(app, /previews\.(play|stop)\(/)
  assert.equal(pv.match(/new IntersectionObserver\(/g)?.length, 1)
  assert.equal(pv.match(/requestAnimationFrame\(/g)?.length, 2, 'one tick re-arms itself, one wake starts it')
  assert.match(pv, /prefers-reduced-motion: reduce/)
  assert.match(pv, /if \(reduced\.matches\) return/)
})

test('a kind that reports a frame key draws the same picture whenever the key repeats, so skipping the draw is safe', async () => {
  const { readFileSync, readdirSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { libraryDir } = await import('../lib/library/catalog.mjs')
  const { kindOf } = await import('../library/ui/previews.js')
  const { env, fakeCtx } = await import('./helpers/fake-canvas.mjs')
  const dir = join(libraryDir({}), 'components')
  const comps = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
  let keyed = 0, skips = 0
  for (const c of comps) {
    const kind = kindOf(c.preview)
    if (!kind?.key) continue
    keyed++
    const p = c.preview.params, e = env(), seen = new Map()
    const per = kind.period(p)
    for (let i = 0; i < 48; i++) {
      const t = (per * i) / 48
      const ctx = fakeCtx(160, 90)
      kind.draw(ctx, 160, 90, p, t, false, e)
      const pic = JSON.stringify(ctx.grid), key = kind.key(p, t)
      if (seen.has(key)) {
        skips++
        assert.equal(pic, seen.get(key), `${c.id}: key ${key} repeats at ${t.toFixed(2)} s with a different picture`)
      } else seen.set(key, pic)
    }
  }
  assert.ok(keyed >= 100, `only ${keyed} components have a frame key`)
  assert.ok(skips > keyed * 20, 'keys should let the runner skip most frames of grades and focus holds')
})

// Dot rig: mood marks (owner 2026-11-26), ink strokes a scene lays around Dot: steam, sweat, a grumpy scribble, content
// sparkles, motion arcs, a sweep blur, an alarm burst. Each returns timed strokes; deterministic, anchored, animated.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { alarmBurst, motionArcs, scribbleStrokes, steamStrokes, sparkleStrokes, sweatStrokes, sweepBlur } from '../hf/Dot/marks.js'

const A = { x: 958, y: 600 }
const marks = {
  steamStrokes: (a, at, until, s) => steamStrokes(a, at, until, s),
  sweatStrokes: (a, at, until, s) => sweatStrokes(a, at, until, s),
  scribbleStrokes: (a, at, until, s) => scribbleStrokes(a, at, until, s),
  sparkleStrokes: (a, at, until, s) => sparkleStrokes(a, at, until, s),
  motionArcs: (a, at, until, s) => motionArcs(a, at, until, s, { dir: 0 }),
  sweepBlur: (a, at, until, s) => sweepBlur(a, at, until, s, { dir: 180 }),
  alarmBurst: (a, at, until, s) => alarmBurst(a, at, until, s),
}
const nums = d => d.replace(/[Aa][^A-Za-z]*/g, '').match(/-?\d+(\.\d+)?/g).map(Number)

for (const [name, fn] of Object.entries(marks)) {
  test(`${name}: strokes live inside [at, until], are valid paths, ink-weight`, () => {
    const out = fn(A, 2, 5, 1)
    assert.ok(out.length > 0)
    for (const s of out) {
      assert.ok(s.at >= 2 - 1e-9 && s.until <= 5 + 1e-9 && s.until > s.at, `${s.at}..${s.until}`)
      assert.match(s.d, /^M/)
      assert.ok(!s.d.includes('NaN'), s.d)
      if (s.color !== 'none') assert.ok(s.width >= 3 && s.width <= 7, `width ${s.width}`)
    }
    assert.ok(Math.min(...out.map(s => s.at)) < 2.2, 'starts at once')
    assert.ok(Math.max(...out.map(s => s.until)) > 4.8, 'lasts to the end')
  })
  test(`${name}: deterministic`, () => {
    assert.deepEqual(fn(A, 2, 5, 1), fn(A, 2, 5, 1))
  })
  test(`${name}: moving the anchor moves the paths`, () => {
    const a = fn(A, 2, 5, 1), b = fn({ x: A.x + 100, y: A.y + 50 }, 2, 5, 1)
    assert.equal(a.length, b.length)
    a.forEach((s, i) => {
      const p = nums(s.d), q = nums(b[i].d)
      assert.ok(Math.abs(q[0] - p[0] - 100) < 0.3 && Math.abs(q[1] - p[1] - 50) < 0.3, `${p.slice(0, 2)} -> ${q.slice(0, 2)}`)
    })
  })
  test(`${name}: scale changes the size`, () => {
    const ext = o => { const n = o.flatMap(s => nums(s.d).filter((_, i) => i % 2 === 0)); return Math.max(...n) - Math.min(...n) }
    assert.ok(ext(fn(A, 2, 5, 2)) > ext(fn(A, 2, 5, 1)) * 1.3)
  })
  test(`${name}: animated, the picture changes over time`, () => {
    const at = t => fn(A, 0, 6, 1).filter(s => s.at <= t && s.until > t).map(s => s.d).join('|')
    const seen = new Set([0.5, 1.1, 1.7, 2.3, 3.1, 4.0].map(at))
    assert.ok(seen.size >= 3, `${seen.size} different frames`)
  })
}

test('steamStrokes: 3 wisps at a time by default, rising (the top is above the anchor)', () => {
  const t = 1.3, live = steamStrokes(A, 0, 4, 1).filter(s => s.at <= t && s.until > t)
  assert.ok(live.length >= 2 && live.length <= 3)
  for (const s of live) assert.ok(Math.min(...nums(s.d).filter((_, i) => i % 2)) < A.y)
})
test('sweatStrokes: a drop slides down over its life', () => {
  const ys = t => { const s = sweatStrokes(A, 0, 4, 1).filter(s => s.at <= t && s.until > t)[0]; const n = nums(s.d); return n[1] }
  assert.ok(ys(0.9) > ys(0.3) + 10)
})
test('motionArcs and sweepBlur: trail behind the motion (dir 0 = moving right, marks to the left)', () => {
  const xs = o => o.flatMap(s => nums(s.d).filter((_, i) => i % 2 === 0))
  assert.ok(Math.max(...xs(motionArcs(A, 0, 2, 1, { dir: 0 }))) <= A.x + 12)
  assert.ok(Math.min(...xs(motionArcs(A, 0, 2, 1, { dir: 180 }))) >= A.x - 12)
  assert.ok(Math.max(...xs(sweepBlur(A, 0, 2, 1, { dir: 0 }))) <= A.x + 12)
})

// owner note 2026-11-26: the wisps right above the mug, at different heights, not spread wide
test('steam with spread 0 keeps every wisp close above the anchor, at different heights', async () => {
  const { steamStrokes } = await import('../hf/Dot/marks.js')
  const at1 = steamStrokes({ x: 500, y: 500 }, 0, 3, 1, { wisps: 3, spread: 0, sway: 0.6, height: 120 }).filter(s => s.at <= 1.5 && s.until > 1.5)
  const xs = at1.flatMap(s => [...s.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m => Number(m[1])))
  for (const x of xs) assert.ok(Math.abs(x - 500) <= 40, `x ${x} near the mug`)
  const lows = at1.map(s => Math.max(...[...s.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m => Number(m[2]))))
  assert.ok(new Set(lows.map(Math.round)).size === lows.length, 'each wisp at its own height')
})

// owner note 2026-11-26: the tick and the lone "m" read as artifacts; the references draw two little birds over his head
test('birdStrokes: two gull marks above the anchor, flapping, drifting slowly', async () => {
  const { birdStrokes } = await import('../hf/Dot/marks.js')
  const s = birdStrokes({ x: 500, y: 300 }, 1, 3, 1)
  const at = t => s.filter(x => x.at <= t && x.until > t)
  assert.equal(at(2).length, 2, 'two birds')
  for (const b of s) { assert.match(b.d, /^M/); assert.ok(b.at >= 1 && b.until <= 3) }
  assert.notEqual(at(1.5)[0].d, at(1.6)[0].d, 'flapping')
  assert.deepEqual(birdStrokes({ x: 500, y: 300 }, 1, 3, 1), s, 'deterministic')
})

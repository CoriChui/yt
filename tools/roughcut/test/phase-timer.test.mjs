import assert from 'node:assert/strict'
import { test } from 'node:test'
import { phaseTimer, phasesLine } from '../lib/phase-timer.mjs'
import { detailLines } from '../build.mjs'

test('laps add up per name and the total is the span', () => {
  let t = 0
  const timer = phaseTimer(() => t)
  t = 2000; timer.lap('probe')
  t = 5000; timer.lap('rife')
  t = 6000; timer.lap('probe')
  assert.deepEqual(timer.result(), { phases: { probe: 3, rife: 3 }, sec: 6 })
})

test('the phases line lists the slowest first and is null when empty', () => {
  assert.equal(phasesLine({ phases: { a: 1, b: 9 }, sec: 10 }), 'timeline phases: b 9.0 s, a 1.0 s (total 10.0 s)')
  assert.equal(phasesLine({ phases: {}, sec: 0 }), null)
})

test('the build summary shows the timeline phases', () => {
  const l = detailLines({ name: 'timeline', detail: { timeline: { phases: { rife: 4 }, sec: 4 } } })
  assert.ok(l.some(x => x.includes('timeline: phases rife 4.0 s')), l.join('|'))
})

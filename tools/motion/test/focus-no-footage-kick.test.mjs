// Owner, 2026-12-14: footage never pushes, kicks or bounces on a reveal or a clip change; only the revealed element moves.
// A Focus shot with no camera move and no drift keeps the footage at scale 1 through every reveal (ring, underline, pop).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { focusDraw } from '../lib/focus-move.mjs'
import { sample, target } from './helpers/focus-cases.mjs'

const still = (o = {}) => ({
  seconds: 3, spot: 'match', kind: 'pass', kindAt: 0.5,
  samples: [sample(0, { cam: null }), sample(1.5, { cam: null, target: target(700, 420) })],
  ...o,
})

test('footage layer stays at scale 1 and at rest through every reveal', () => {
  for (const props of [still(), still({ kind: undefined }), still({ spotAt: 1.2, kindAt: 1.2 })]) {
    let revealed = false
    for (let t = 0; t <= 3; t += 1 / 30) {
      const d = focusDraw(props, t)
      assert.equal(d.dz, 1, `drift scale at ${t.toFixed(2)}`)
      assert.deepEqual(d.cam, { s: 1, tx: 0, ty: 0 }, `camera at ${t.toFixed(2)}`)
      if (d.lines.length || d.rings.some(r => r.opacity > 0)) revealed = true
    }
    assert.ok(revealed, 'the reveal really happened in the sampled shot')
  }
})

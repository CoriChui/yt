import assert from 'node:assert/strict'
import { test } from 'node:test'

import { snapshotFrames } from '../lib/hf.mjs'
import { revealStart } from '../lib/reveal-timing.mjs'
import { loopMetrics } from '../loop-check.mjs'
import { changedShare } from '../seek-check.mjs'

test('ordered snapshots retain reversed and repeated timestamps in one engine call', () => {
  function run(_cmd, args) {
    assert.deepEqual(args.slice(0, 5), ['snapshot', '/project', '--at', '2,0,2,1', '--no-end'])
    return { status: 0, stdout: JSON.stringify({ frames: [0, 1, 2, 3].map(i => ({ path: `/stills/${i}.png` })) }) }
  }
  assert.deepEqual(snapshotFrames('/project', [2, 0, 2, 1], '/stills', run), ['/stills/0.png', '/stills/1.png', '/stills/2.png', '/stills/3.png'])
  assert.throws(() => snapshotFrames('/project', [0], '/stills', () => ({
    status: 0, stdout: JSON.stringify({ frames: [{ path: '/stills/0.png' }], warnings: ['media frame missing'] }),
  })), /media frame missing/)
})

test('seek comparison ignores minor raster noise and detects a stale opaque layer', () => {
  const a = Buffer.from([20, 20, 20, 255, 50, 50, 50, 255, 0, 0, 0, 0])
  const b = Buffer.from([25, 20, 19, 255, 200, 50, 50, 255, 255, 255, 255, 0])
  assert.equal(changedShare(a, b), 1 / 3)
})

test('loop metrics accept one normal step at the seam and flag a hard jump', () => {
  const frame = value => Buffer.from([value, value, value])
  assert.equal(loopMetrics(frame(40), frame(50), frame(20), frame(30)).ok, true)
  assert.equal(loopMetrics(frame(40), frame(50), frame(190), frame(200)).ok, false)
})

test('a reveal can land on a beat at the chosen elapsed fraction', () => {
  assert.equal(revealStart(2, 0.5, 0.5), 1.75)
  assert.equal(revealStart(2, 0.5, 0), 2)
  assert.equal(revealStart(2, 0.5, 1), 1.5)
  assert.throws(() => revealStart(2, 0, 0.5), /positive seconds/)
})

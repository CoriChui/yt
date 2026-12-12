import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan } from '../qa.mjs'
import { resolveTool } from '../../yt/lib/dispatch.mjs'

const config = { timeline: { fps: 30, width: 1920, height: 1080 } }
const raw = { fps: 30, width: 1920, height: 1080, beats: [{ label: 'First', placeholder: 3, part: 'intro' }, { label: 'Second', placeholder: 3 }] }
test('registered command and timeline samples stay in the selected range', () => {
  assert.equal(resolveTool('qa').entry, 'qa/qa.mjs')
  const p = plan(raw, config, null, { from: 1, to: 2 })
  assert.deepEqual(p.times, [1, 1.25, 1.5, 1.75, 1.967])
  assert.equal(plan(raw, config, null, { part: 'intro' }).to, 3)
  assert.throws(() => plan(raw, config, null, { part: 'missing' }))
})

test('samples marks and camera moves and reports a cap', () => {
  const cut = { ...raw, beats: [{ label: 'One', placeholder: 3, shot: 'one', events: [{ k: 'ring', t: 0.1, end: 0.7 }] }] }
  const motion = { shots: [{ name: 'one', props: { brackets: [{ at: 1.1, seconds: 0.4 }], cam: [{ t: 2.1, s: 2, dur: 0.4 }] } }] }
  const p = plan(cut, config, motion, { from: 0, to: 3 })
  for (const t of [0.1, 0.4, 0.667, 1.1, 1.3, 1.467, 2.1, 2.3, 2.467]) assert.ok(p.times.includes(t), String(t))
  const long = plan({ ...raw, beats: [{ label: 'Long', placeholder: 100 }] }, config, null, {})
  assert.equal(long.times.length, 120)
  assert.ok(long.sampling.omitted > 0)
})


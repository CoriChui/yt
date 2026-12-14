import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkFullWidth, checkMarkRepeats } from '../lib/qa-shotreq.mjs'

const frame = { width: 3840, height: 2160 }
const clip = (n, src) => ({ n, kind: 'clip', footage: true, src, start: n * 3 })

test('footage-full-width: a source with no crop, or a crop that is not the frame shape, is flagged', () => {
  const screens = { A: { crop: [0, 93, 3330, 1874] }, B: { crop: [585, 422, 1200, 1216] } }
  const f = checkFullWidth([clip(1, 'A'), clip(2, 'B'), clip(3, 'C'), { n: 4, kind: 'clip', footage: false, src: 'C' }], screens, frame)
  assert.deepEqual(f.map((x) => x.beat), [2, 3])
  assert.ok(f.every((x) => x.rule === 'footage-full-width' && x.severity === 'warn'))
})

const shot = (marks) => ({ props: { marks } })

test('repeat-mark: the same kind of mark on the same spot or label in the next beat', () => {
  const f = checkMarkRepeats([
    { beat: 1, shot: shot([{ kind: 'bracket', box: [100, 100, 40, 40] }, { kind: 'ring', label: 'BASE' }]) },
    { beat: 2, shot: shot([{ kind: 'bracket', box: [110, 105, 40, 40] }, { kind: 'ring', label: 'BASE' }, { kind: 'ping', box: [900, 900, 40, 40] }]) },
  ])
  assert.equal(f.filter((x) => x.rule === 'repeat-mark').length, 2)
  assert.ok(!f.some((x) => /ping/.test(x.evidence)))
})

test('label-repeat: a label already shown within two beats', () => {
  const f = checkMarkRepeats([
    { beat: 1, shot: shot([{ kind: 'tag', label: 'CLAUDE' }]) },
    { beat: 3, shot: shot([{ kind: 'bracket', label: 'CLAUDE', box: [1, 1, 2, 2] }]) },
    { beat: 6, shot: shot([{ kind: 'tag', label: 'CLAUDE' }]) },
  ])
  assert.deepEqual(f.filter((x) => x.rule === 'label-repeat').map((x) => x.beat), [3])
})

test('repeat-mark: a keyed mark on the same subject two beats later, and a colour that differs is not a repeat', () => {
  const ring = (box, color) => ({ kind: 'ring', color, keys: [{ t: 0.1, box }, { t: 0.9, box: [box[0] + 15, box[1] + 10, box[2], box[3]] }] })
  const f = checkMarkRepeats([
    { beat: 108, shot: shot([ring([945, 385, 320, 195], 'red')]) },
    { beat: 109, shot: shot([]) },
    { beat: 110, shot: shot([ring([1030, 350, 200, 160], 'red')]) },
    { beat: 111, shot: shot([ring([1030, 350, 200, 160], 'yellow')]) },
  ])
  assert.deepEqual(f.filter((x) => x.rule === 'repeat-mark').map((x) => x.beat), [110])
})

test('repeat-mark: one subject marked 4 times in a stretch is flagged on each later mark', () => {
  const spot = { kind: 'spot', color: 'yellow', target: [1222, 335], r: 110 }
  const f = checkMarkRepeats([108, 110, 112, 113].map((beat) => ({ beat, shot: shot([spot]) })))
  assert.deepEqual(f.filter((x) => x.rule === 'repeat-mark').map((x) => x.beat), [110, 112, 113])
})

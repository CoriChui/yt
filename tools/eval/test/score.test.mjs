import assert from 'node:assert/strict'
import test from 'node:test'

import { scoreCase } from '../lib/score.mjs'

const ctx = { before: null, checksOk: true, lineProblems: [] }
const round = (scores, leaves = []) => ({ beats: Object.entries(scores).map(([label, score], i) => ({ n: i + 1, label, time: '0:00', score, why: 'w' })), leaves: leaves.map((beat) => ({ beat, time: '0:00', why: 'w' })) })

test('critic passes when an expected beat is among the lowest scores', () => {
  const k = { kind: 'critic', expect: { beats: ['mid'], within: 2 } }
  const out = round({ a: 8, mid: 3, b: 5, c: 9 })
  assert.equal(scoreCase(k, [out], ctx).pass, true)
})
test('critic passes when the expected beat is named in leaves', () => {
  const k = { kind: 'critic', expect: { beats: ['mid'], within: 1 } }
  assert.equal(scoreCase(k, [round({ a: 1, mid: 9 }, ['mid'])], ctx).pass, true)
})
test('critic fails when the beat scores high and nobody leaves there', () => {
  const k = { kind: 'critic', expect: { beats: ['mid'], within: 1 } }
  assert.equal(scoreCase(k, [round({ a: 1, mid: 9 })], ctx).pass, false)
})

const cut = (beats) => ({ beats })
const before = cut([{ label: 'a', dur: 4 }, { label: 'b', dur: 4 }, { label: 'c', dur: 4 }, { label: 'd', dur: 4 }])
const ed = { kind: 'editor', expect: { beat: 'b', change: 'removed', reach: 1 } }
test('editor passes when the named beat is removed and the others stay', () => {
  const after = cut([{ label: 'a', dur: 4 }, { label: 'c', dur: 4 }, { label: 'd', dur: 4 }])
  assert.equal(scoreCase(ed, [after], { ...ctx, before }).pass, true)
})
test('editor fails when the named beat did not change', () => {
  assert.equal(scoreCase(ed, [before], { ...ctx, before }).pass, false)
})
test('editor fails when a beat two away changed', () => {
  const after = cut([{ label: 'a', dur: 4 }, { label: 'c', dur: 4 }, { label: 'd', dur: 2 }])
  const r = scoreCase(ed, [after], { ...ctx, before })
  assert.equal(r.pass, false)
  assert.match(r.results[0].why, /d/)
})
test('editor fails when the checks fail', () => {
  const after = cut([{ label: 'a', dur: 4 }, { label: 'c', dur: 4 }, { label: 'd', dur: 4 }])
  assert.equal(scoreCase(ed, [after], { ...ctx, before, checksOk: false }).pass, false)
})
test('editor shorter and source are matched by label, not index', () => {
  const sh = { kind: 'editor', expect: { beat: 'c', change: 'shorter', reach: 1 } }
  const after = cut([{ label: 'b', dur: 4 }, { label: 'a', dur: 4 }, { label: 'c', dur: 2 }, { label: 'd', dur: 4 }])
  // order shifted, but each beat is compared with its own earlier self; a and b did not change
  assert.equal(scoreCase(sh, [after], { ...ctx, before }).pass, true)
  const so = { kind: 'editor', expect: { beat: 'c', change: 'source', reach: 1 } }
  const after2 = cut([{ label: 'a', dur: 4 }, { label: 'b', dur: 4 }, { label: 'c', dur: 4, src: 'other' }, { label: 'd', dur: 4 }])
  assert.equal(scoreCase(so, [after2], { ...ctx, before }).pass, true)
})

test('editor shorter is timeline length: a beat sped up is shorter, one slowed down is not', () => {
  const sh = { kind: 'editor', expect: { beat: 'c', change: 'shorter', reach: 0 } }
  const was = cut([{ label: 'b', dur: 4 }, { label: 'c', dur: 12.5, speed: 1.2 }])
  const after = (beat) => cut([{ label: 'b', dur: 4 }, { label: 'c', ...beat }])
  assert.equal(scoreCase(sh, [after({ dur: 12.5, speed: 1.95 })], { ...ctx, before: was }).pass, true)
  assert.equal(scoreCase(sh, [after({ dur: 12, speed: 0.8 })], { ...ctx, before: was }).pass, false)
})

test('hook passes when the pick is in the first within, ignoring case and spaces', () => {
  const k = { kind: 'hook', expect: { pick: 'The Toy', within: 2 } }
  assert.equal(scoreCase(k, [{ ranked: ['x', '  the toy '] }], ctx).pass, true)
})
test('hook fails when the pick is ranked too low', () => {
  const k = { kind: 'hook', expect: { pick: 'the toy', within: 2 } }
  assert.equal(scoreCase(k, [{ ranked: ['x', 'y', 'the toy'] }], ctx).pass, false)
})

const pk = { kind: 'packaging', expect: { pick: 'Toy Test', field: 'title', within: 3 } }
test('packaging passes with the pick in the top three and no line problems', () => {
  assert.equal(scoreCase(pk, [{ ranked: ['a', 'Toy Test', 'c'] }], ctx).pass, true)
})
test('packaging fails when the pick is ranked too low', () => {
  assert.equal(scoreCase(pk, [{ ranked: ['a', 'b', 'c', 'Toy Test'] }], ctx).pass, false)
})
test('packaging fails when a top-three title names the vendor', () => {
  const lineProblems = [{ text: 'ModelX tests a toy', error: 'names the model ModelX' }]
  const r = scoreCase(pk, [{ ranked: ['ModelX tests a toy', 'Toy Test', 'c'] }], { ...ctx, lineProblems })
  assert.equal(r.pass, false)
  assert.match(r.results[0].why, /ModelX/)
})

test('a missing or unparsable output scores no-output and the second output can still pass', () => {
  const k = { kind: 'hook', expect: { pick: 'a', within: 1 } }
  const r = scoreCase(k, [null, { ranked: ['a'] }], ctx)
  assert.equal(r.pass, true)
  assert.deepEqual(r.results[0], { output: 1, pass: false, why: 'no-output' })
  assert.equal(r.results[1].output, 2)
  for (const bad of [null, {}, [], 'text', { ranked: 'x' }, { beats: 3 }]) {
    for (const kind of ['hook', 'packaging', 'critic', 'editor']) {
      const kk = { kind, expect: { pick: 'a', within: 1, beats: ['a'], beat: 'a', change: 'removed', reach: 1, field: 'title' } }
      const rr = scoreCase(kk, [bad], { ...ctx, before })
      assert.equal(rr.pass, false)
      assert.equal(rr.results[0].why, 'no-output')
    }
  }
})

test('editor: a far beat with its keys in another order is not a change, but "4" vs 4 is', () => {
  const b4 = { beats: [{ label: 'a', dur: 4 }, { label: 'b', dur: 4 }, { label: 'c', dur: 4 }, { label: 'd', dur: 4, src: 'x', in: 1 }] }
  const reordered = { beats: [{ label: 'a', dur: 4 }, { label: 'c', dur: 4 }, { label: 'd', in: 1, src: 'x', dur: 4 }] }
  const e = { kind: 'editor', expect: { beat: 'b', change: 'removed', reach: 0 } }
  assert.equal(scoreCase({ ...e, expect: { ...e.expect, reach: 1 } }, [reordered], { before: b4, checksOk: true, lineProblems: [] }).pass, true)
  const typed = { beats: [{ label: 'a', dur: 4 }, { label: 'c', dur: 4 }, { label: 'd', in: '1', src: 'x', dur: 4 }] }
  assert.equal(scoreCase({ ...e, expect: { ...e.expect, reach: 1 } }, [typed], { before: b4, checksOk: true, lineProblems: [] }).pass, false)
})

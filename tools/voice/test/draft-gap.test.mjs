// When yt storyboard asks for a voice draft, and when it stays quiet.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { draftGap } from '../lib/draft.mjs'

const cut = (...beats) => ({ beats: beats.map((b, i) => ({ label: 'abcdef'[i], placeholder: 5, ...b })) })
const lines = { voice: { mode: 'lines' } }

test('three bare beats in lines mode', () => assert.equal(draftGap(cut({}, {}, {}), lines, null, true), '3 beats have no voice draft: run /yt:script'))

test('no mode means lines', () => assert.match(draftGap(cut({}), {}, null, true), /^1 beat has no voice draft/))

test('free mode says nothing', () => assert.equal(draftGap(cut({}, {}), { voice: { mode: 'free' } }, null, true), null))

test('a channel with no bank says nothing', () => assert.equal(draftGap(cut({}, {}), lines, null, false), null))

test('a cut that is already voiced says nothing', () => assert.equal(draftGap(cut({ voice: 'x' }, { voice: 'y' }, {}), lines, null, true), null))

test('a voiced first beat only (the hook) still asks for the rest', () => assert.match(draftGap(cut({ voice: 'x' }, {}, {}), lines, null, true), /^2 beats/))

test('own-sound beats and drafted beats are not counted, silent ones included', () => {
  const draft = { beats: [{ label: 'b', versions: [{}, {}] }, { label: 'c', versions: [] }] }
  assert.match(draftGap(cut({ ownSound: true }, {}, {}, {}), lines, draft, true), /^1 beat has/)
})

test('beats a line runs over are not counted', () => assert.match(draftGap(cut({ voice: 'x', voiceSpan: 2 }, {}, {}, {}), lines, null, true), /^1 beat has/))

test('a full draft says nothing, and a broken one counts as none', () => {
  assert.equal(draftGap(cut({}), lines, { beats: [{ label: 'a', versions: [{}, {}] }] }, true), null)
  assert.match(draftGap(cut({}), lines, { beats: 'x' }, true), /^1 beat/)
})

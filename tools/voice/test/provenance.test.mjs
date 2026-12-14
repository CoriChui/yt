// Where a voice version came from and whether it is in the video's style (lib/provenance.mjs), and the parts of lib/live.mjs that
// yt voice live --restyle and --redo use: planSlots with redo, restyleItems and redoBeats.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { archiveFileOf, draftOffStyle, methodOf, offStyle, redoCommand, staleLines, styleRuleOf, withArchived } from '../lib/provenance.mjs'
import { planSlots, redoBeats, restyleItems } from '../lib/live.mjs'

const rule = { style: 'building-games', method: 'live' }
const live = (id, text = 't', extra = {}) => ({ id, text, template: 'live', bank: 'live', facts: [], ...extra })
const bank = (id, text = 't', extra = {}) => ({ id, text, template: 't', bank: 'b001', facts: [], ...extra })

test('method: a stamp wins, an unstamped live version is live, owner words are the owner, the rest is bank', () => {
  assert.equal(methodOf(live('1a')), 'live')
  assert.equal(methodOf(bank('1a')), 'bank')
  assert.equal(methodOf(bank('1a', 't', { bank: 'owner' })), 'owner')
  assert.equal(methodOf(bank('1a', 't', { method: 'live' })), 'live')
  assert.deepEqual(styleRuleOf({ voice: { style: 's', method: 'bank' } }), { style: 's', method: 'bank' })
  assert.deepEqual(styleRuleOf({}), { style: null, method: 'live' })
})

test('off style: only a live version stamped with the video style passes; owner words and a video with no style pass', () => {
  assert.equal(offStyle(live('1a', 't', { method: 'live', style: 'building-games' }), rule), null)
  assert.match(offStyle(live('1a'), rule), /before styles were stamped/)
  assert.match(offStyle(live('1a', 't', { method: 'live', style: 'other' }), rule), /style "other", not "building-games"/)
  assert.match(offStyle(bank('1a'), rule), /bank method, not by yt voice live/)
  assert.equal(offStyle(bank('1a', 't', { bank: 'owner' }), rule), null)
  assert.equal(offStyle(bank('1a'), { style: null, method: 'live' }), null)
  // the bank method passes bank versions that carry the style
  const bankRule = { style: 'building-games', method: 'bank' }
  assert.equal(offStyle(bank('1a', 't', { style: 'building-games' }), bankRule), null)
  assert.match(offStyle(bank('1a'), bankRule), /bank version with no style/)
})

test('draft off style lists every version out of style, picked or not', () => {
  const draft = { beats: [{ label: 'a', picked: '1a', versions: [live('1a'), live('1b', 't', { method: 'live', style: 'building-games' })] }, { label: 'b', versions: [bank('2a')] }] }
  assert.deepEqual(draftOffStyle(draft, rule).map((x) => [x.label, x.id, x.picked]), [['a', '1a', true], ['b', '2a', false]])
})

test('stale lines: an off-style pick, a cut line from an off-style version or from nowhere; owner lines, edited picks and covered beats are left out', () => {
  const draft = {
    beats: [
      { label: 'a', picked: '1a', versions: [live('1a', 'Old pick.')] },
      { label: 'b', versions: [bank('2a', 'Bank line here.')] },
      { label: 'c', versions: [] },
      { label: 'd', picked: '4a', edited: 'Owner fixed it.', versions: [live('4a')] },
      { label: 'e', versions: [] },
      { label: 'f', picked: '6a', versions: [live('6a', 'Fine.', { method: 'live', style: 'building-games' })] },
    ],
  }
  const beats = [
    { label: 'a', voice: 'Old pick.' },
    { label: 'b', voice: 'Bank line here.' },
    { label: 'c', voice: 'From nowhere.' },
    { label: 'd', voice: 'Owner fixed it.' },
    { label: 'e', voice: 'Honestly I tried it.' },
    { label: 'f', voice: 'Fine.' },
    { label: 'g', voice: 'Covered.', covered: true },
  ]
  const out = staleLines({ draft, beats, rule, owner: ['Honestly I tried it.'] })
  assert.deepEqual(out.map((x) => x.label), ['a', 'b', 'c'])
  assert.match(out[0].why, /the pick 1a is/)
  assert.match(out[1].why, /the cut's line \(2a\)/)
  assert.match(out[2].why, /no version in voice-draft\.json holds/)
  assert.deepEqual(staleLines({ draft, beats, rule: { style: null } }), [])
})

test('the redo command, the archive file and archived versions added by beat', () => {
  assert.equal(redoCommand(['a', 'big fight']), 'yt voice live --redo --beats a,"big fight"')
  assert.equal(archiveFileOf('/v/voice-draft.json', '2026-12-14'), '/v/voice-draft.archive-redo-2026-12-14.json')
  const one = withArchived(null, [{ label: 'a', versions: [bank('1b')] }], 'note')
  const two = withArchived(one, [{ label: 'a', versions: [bank('1c')] }, { label: 'b', versions: [bank('2a')] }], 'other')
  assert.equal(two.note, 'note')
  assert.deepEqual(two.beats.map((b) => [b.label, b.versions.map((v) => v.id)]), [['a', ['1b', '1c']], ['b', ['2a']]])
  assert.deepEqual(one.beats[0].versions.map((v) => v.id), ['1b'], 'the archive given is not changed')
})

test('planSlots on a redo beat: the pick stays, off-style unpicked versions go to the archive, then the oldest to make room', () => {
  const moments = [{ label: 'a', span: ['a'] }, { label: 'b', span: ['b'] }]
  const draft = {
    beats: [
      { label: 'a', picked: '1a', versions: [live('1a'), bank('1b'), live('1c', 't', { method: 'live', style: 'building-games' })] },
      { label: 'b', picked: '2b', versions: [live('2a', 't', { method: 'live', style: 'building-games' }), live('2b', 't', { method: 'live', style: 'building-games' }), live('2c', 't', { method: 'live', style: 'building-games' })] },
    ],
  }
  const without = planSlots(draft, moments, { rule })
  assert.equal(without.slots.length, 0)
  assert.match(without.problems[0], /--redo --beats gives it a new live version/)
  const plan = planSlots(draft, moments, { redo: new Set(['a', 'b']), rule })
  assert.deepEqual(plan.problems, [])
  assert.deepEqual(plan.archive, [{ label: 'a', ids: ['1b'] }, { label: 'b', ids: ['2a'] }])
  assert.ok(plan.slots.every((s) => !['1a', '2b'].includes(s.id)), 'a picked id is never a slot')
  assert.deepEqual(plan.slots.map((s) => s.label), ['a', 'b'])
  // the owner's exact line is never redone
  const owner = { beats: [{ label: 'a', none: { exact: true, comment: 'Mine.' }, versions: [] }] }
  assert.match(planSlots(owner, [moments[0]], { redo: new Set(['a']), rule }).problems[0], /owner's own line/)
})

const sheet = (label, extra = {}) => ({ label, beat: label, scene: 'S01', note: `${label} on screen`, facts: [{ id: `${label}1`, text: `${label} fact` }], len: 5, voice: '', ...extra })

test('restyle pieces: a target holds its line as the seed with the pick span; owner words and other lines are fixed; no line, no piece', () => {
  const beats = [sheet('a'), sheet('b'), sheet('c', { voice: 'Cut line c.' }), sheet('d'), sheet('e'), sheet('f', { voice: 'Cut f.' }), sheet('g', { covered: true })]
  const draft = {
    beats: [
      { label: 'a', picked: '1a', versions: [live('1a', 'Picked a.', { span: ['a', 'b'] })] },
      { label: 'd', picked: '4a', edited: 'Owner edit d.', versions: [live('4a', 'Old d.')] },
      { label: 'e', versions: [] },
    ],
  }
  const items = restyleItems(beats, draft, new Set(['a', 'c', 'd', 'e', 'f']))
  const by = (l) => items.find((x) => x.label === l)
  assert.deepEqual([by('a').kind, by('a').seed, by('a').span, by('a').secs], ['moment', 'Picked a.', ['a', 'b'], 10])
  assert.deepEqual(by('a').facts.map((f) => f.id), ['a1', 'b1'])
  assert.equal(by('b'), undefined, 'b runs under the pick of a')
  assert.equal(by('c').seed, 'Cut line c.')
  assert.deepEqual([by('d').kind, by('d').text], ['fixed', 'Owner edit d.'], 'the owner words pass through')
  assert.equal(by('e'), undefined, 'no line to restyle')
  assert.deepEqual(by('f').span, ['f', 'g'], 'the run-on beat after a cut line is its span')
  assert.equal(restyleItems(beats, draft, new Set(['a'])).find((x) => x.label === 'c').kind, 'fixed', 'a non-target is fixed')
})

test('redo beats: a redo beat and the beats its line covered lose their line; other empty beats are left out as own sound', () => {
  const beats = [sheet('a', { voice: 'A.' }), sheet('b', { covered: true }), sheet('c'), sheet('d', { voice: 'D.' }), sheet('e')]
  const out = redoBeats(beats, new Set(['a']), new Set(['e']))
  assert.deepEqual(out.map((b) => [b.label, b.voice, !!b.covered, !!b.ownSound]), [['a', '', false, false], ['b', '', false, false], ['c', '', false, true], ['d', 'D.', false, false], ['e', '', false, false]])
})

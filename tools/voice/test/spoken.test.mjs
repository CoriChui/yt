// The spoken-rate check: a style's spoken markers per 1,000 words against a draft's picked or suggested lines.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { validate } from '../../core/lib/validate.mjs'
import { lintDraft } from '../lib/draft.mjs'
import { spokenCount, spokenFindings, spokenReport, spokenTargets, trackLines } from '../lib/spoken.mjs'

const LEX = { markers: { softeners: { 'kind of': 2, actually: 3, just: 8 }, talk: { 'i mean': 1, 'you know': 2 }, pointing: { "that's": 2 }, person: { i: 30 } } }
const targets = (spoken) => spokenTargets(LEX, spoken)
const filler = (n) => Array.from({ length: n }, () => 'word').join(' ')

test('targets keep the spoken groups only, with defaults the style can override', () => {
  const t = targets()
  assert.deepEqual(Object.keys(t.groups), ['softeners', 'talk', 'pointing'])
  assert.equal(t.groups.softeners.rate, 13)
  assert.deepEqual([t.low, t.high, t.single], [0.5, 1.5, 2])
  const s = targets({ groups: ['talk'], low: 0.4, high: 2, single: 3, minWords: 50 })
  assert.deepEqual(Object.keys(s.groups), ['talk'])
  assert.deepEqual([s.low, s.high, s.single, s.minWords], [0.4, 2, 3, 50])
})

test('no spoken groups in the lexicon is no check', () => assert.equal(spokenTargets({ markers: { person: { i: 3 } } }), null))

test('the style schema takes a spoken block and refuses a stray key', () => {
  const base = { id: 'a', title: 'A', about: 'x', wpm: { max: 150, why: 'w' }, source: { made: '2026-12-09' } }
  assert.deepEqual(validate('voice-style', { ...base, spoken: { groups: ['softeners'], low: 0.5, high: 1.5, single: 2, minWords: 100 } }), [])
  assert.notDeepEqual(validate('voice-style', { ...base, spoken: { rate: 1 } }), [])
})

const line = (label, text, o = {}) => ({ label, beat: o.beat ?? 1, version: o.version ?? '1a', text, own: o.own ?? false })

test('counts markers per group, as whole words, over the joined lines', () => {
  const c = spokenCount([line('a', "It was kind of bad. I mean, that's just a bug. Justice is slow."), line('b', 'You know, actually it works.')], targets())
  assert.equal(c.markers.softeners['kind of'], 1)
  assert.equal(c.markers.softeners.just, 1)
  assert.equal(c.markers.softeners.actually, 1)
  assert.equal(c.markers.talk['i mean'], 1)
  assert.equal(c.markers.talk['you know'], 1)
  assert.equal(c.markers.pointing["that's"], 1)
  assert.equal(c.groups.softeners, 3)
  assert.equal(c.words, 19)
})

test('a group well under the field warns, and so does one over it', () => {
  const t = targets({ minWords: 100 })
  const low = spokenFindings([line('a', filler(1000))], t)
  assert.deepEqual(low.map((w) => w.id).sort(), ['spoken-low', 'spoken-low', 'spoken-low'])
  assert.match(low.find((w) => /softeners/.test(w.detail)).detail, /0 against about 13\.0 for these 1000 words/)
  const text = `${filler(950)} ${Array.from({ length: 30 }, () => 'actually kind of').join(' ')}.`
  const high = spokenFindings([line('a', text)], t)
  assert.ok(high.some((w) => w.id === 'spoken-high' && /softeners/.test(w.detail)))
})

test('a single marker over twice its rate warns by name', () => {
  const t = targets({ minWords: 100 })
  const text = `${filler(900)} ${Array.from({ length: 30 }, () => 'just').join(' ')}`
  const f = spokenFindings([line('a', text)], t)
  assert.ok(f.some((w) => w.id === 'spoken-marker' && /"just"/.test(w.detail)))
})

test('on the field rate there is no rate warning', () => {
  const t = targets({ minWords: 100 })
  // 500 words: softeners about 6.5, talk 1.5, pointing 1: close to the field
  const text = `${filler(480)} actually. kind of. just. just. just. just. i mean. you know. that's it. just.`
  assert.deepEqual(spokenFindings([line('a', text, { own: true })], t).filter((w) => w.id.startsWith('spoken-') && w.id !== 'spoken-crowded'), [])
})

test('a draft shorter than minWords gets no rate warning, the report says so', () => {
  const t = targets()
  const lines = [line('a', 'It broke.')]
  assert.deepEqual(spokenFindings(lines, t), [])
  assert.match(spokenReport(lines, t, { style: 'x' }), /too short/)
})

test('two markers in one sentence warn on that line, never on an owner line', () => {
  const t = targets()
  const f = spokenFindings([line('a', "It's kind of just a bug. Fine.", { version: '2b' }), line('b', "It's kind of just a bug.", { own: true, beat: 2 })], t)
  const crowded = f.filter((w) => w.id === 'spoken-crowded')
  assert.equal(crowded.length, 1)
  assert.equal(crowded[0].beat, 'a')
  assert.equal(crowded[0].version, '2b')
  assert.match(crowded[0].detail, /"kind of", "just"/)
})

test('track lines: the pick as edited, else the suggested version, in cut order; owner lines marked; silent beats left out', () => {
  const v = (id, text, o = {}) => ({ id, text, template: 't', bank: 'b1', facts: [], ...o })
  const draft = { beats: [
    { label: 'c', versions: [v('3a', 'third')] },
    { label: 'a', versions: [v('1a', 'one a'), v('1b', 'one b')], suggest: '1b' },
    { label: 'b', versions: [v('2a', 'two a'), v('2b', 'two b')], picked: '2a', edited: 'two edited' },
    { label: 'd', versions: [] },
    { label: 'e', versions: [v('5a', 'own text', { bank: 'owner' })], picked: '5a', none: { comment: 'x', exact: true, answered: true } },
  ] }
  const beats = ['a', 'b', 'c', 'd', 'e'].map((label, i) => ({ label, beat: i + 1 }))
  const got = trackLines(draft, beats)
  assert.deepEqual(got.map((l) => [l.label, l.text, l.own]), [['a', 'one b', false], ['b', 'two edited', true], ['c', 'third', false], ['e', 'own text', true]])
})

test('the report gives targets, counts and the beats with none', () => {
  const t = targets({ minWords: 100 })
  const lines = [line('first', filler(500)), line('second', 'actually, it works.', { beat: 2 }), line('mine', filler(300), { beat: 3, own: true })]
  const r = spokenReport(lines, t, { style: 'building-games' })
  assert.match(r, /building-games/)
  assert.match(r, /actually +target +\d+\.\d +now +1/)
  assert.match(r, /no marker: first/)
  assert.doesNotMatch(r, /no marker:.*mine/)
  assert.match(r, /owner's own lines left alone: mine/)
})

test('lint warns on um and uh in any version', () => {
  const beats = [{ beat: 1, label: 'a', start: 0, sec: 20, maxWords: 46, ownSound: false, covered: false, voice: '', facts: [{ id: 'f1', text: 'x', source: 's' }] }]
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [{ id: '1a', text: 'Um, it broke.', template: 't', bank: 'b1', facts: ['f1'] }] }] }
  const f = lintDraft({ draft, beats, bank: null })
  assert.ok(f.some((w) => w.id === 'filler' && /"um"/.test(w.detail)))
})

test('lintDraft adds the spoken warnings only when it is given targets', () => {
  const beats = [{ beat: 1, label: 'a', start: 0, sec: 20, maxWords: 46, ownSound: false, covered: false, voice: '', facts: [{ id: 'f1', text: 'x', source: 's' }] }]
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [{ id: '1a', text: "It's kind of just a bug.", template: 't', bank: 'b1', facts: ['f1'] }] }] }
  assert.ok(!lintDraft({ draft, beats, bank: null }).some((w) => w.id.startsWith('spoken-')))
  assert.ok(lintDraft({ draft, beats, bank: null, spoken: targets() }).some((w) => w.id === 'spoken-crowded'))
})

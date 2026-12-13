// A live line that covers several beats (`span` on a version): lint times it over the span, the fact check holds it to the facts of every
// beat in it, the pick page shows and picks it, the cut gets a voiceSpan, the flow does not ask for the beats it covers.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { validate } from '../../core/lib/validate.mjs'
import { coveredBy, draftProblems, lintDraft } from '../lib/draft.mjs'
import { checkPrompt, factcheck, piecesOf } from '../lib/factcheck.mjs'
import { pickCount, pickView, pickedCutLines, spanSentence, withPick } from '../lib/pick.mjs'

const fa = [{ id: 'f1', text: 'Rex built a plant', source: 's' }]
const fb = [{ id: 'g1', text: 'Max built a barracks', source: 's' }]
const fc = [{ id: 'h1', text: 'Rex sent tanks', source: 's' }]
const beat = (label, i, sec, facts, extra = {}) => ({ beat: i + 1, label, start: i * 5, sec, len: sec, wps: 2.3, maxWords: Math.floor(sec * 2.3), ownSound: false, covered: false, voice: '', note: '', picture: `${label} shows`, facts, ...extra })
const beats = () => [beat('a', 0, 5, fa), beat('b', 1, 5, fb), beat('c', 2, 5, fc), beat('d', 3, 5, [])]
const live = (id, text, span, facts) => ({ id, text, template: 'live', bank: 'live', facts, span })
const bank = [{ key: 'b001', situation: 'x', quote: 'Some words from a real person here.' }]
const lint = (draft, over = {}) => lintDraft({ draft, beats: beats(), bank, opening: { bannedPhrases: [], bannedPatterns: [] }, ...over })
const ids = (found) => found.map((w) => w.id)
const words = (n) => Array.from({ length: n }, (_, i) => ['it', 'built', 'a', 'thing', 'and', 'then', 'it', 'broke'][i % 8]).join(' ')
const drafted = (versions, more = []) => ({ version: 1, bankRead: [], beats: [{ label: 'a', versions }, { label: 'b', versions: [] }, { label: 'c', versions: [] }, { label: 'd', versions: [] }, ...more] })

test('a spanning line is timed against the whole span and skips the bank checks', () => {
  const text = `${words(30)}.`
  const spanning = drafted([live('1a', text, ['a', 'b', 'c'], ['f1', 'g1', 'h1'])])
  assert.deepEqual(ids(lint(spanning)).filter((x) => x !== 'bank-missing'), [], '30 words in 15 s has room for 34')
  const alone = drafted([live('1a', text, ['a'], ['f1'])])
  delete alone.beats[0].versions[0].span
  assert.ok(ids(lint(alone)).includes('too-fast'), 'the same words over one 5 s beat do not fit')
  const tooLong = drafted([live('1a', `${words(40)}.`, ['a', 'b', 'c'], ['f1'])])
  assert.match(lint(tooLong).find((w) => w.id === 'too-fast').detail, /40 words in 15\.0 s, room for 34/)
})

test('a live version has no phrase-bank key to look up, and a draft of live lines only does not warn that the bank was not read', () => {
  const found = lint(drafted([live('1a', 'It built a plant.', ['a', 'b'], ['f1']), live('1b', 'It built a barracks.', ['a', 'b'], ['g1'])]))
  assert.ok(!ids(found).includes('unknown-bank'))
  assert.ok(!ids(found).includes('bank-not-read'))
  const mixed = drafted([{ id: '1a', text: 'It built.', template: 't', bank: 'b001', facts: ['f1'] }, live('1b', 'It built a barracks.', ['a', 'b'], ['g1'])])
  assert.ok(ids(lint(mixed)).includes('bank-not-read'))
})

test('the facts of every beat in the span are known to a spanning line; a fact of a beat outside it is not', () => {
  const found = lint(drafted([live('1a', 'It built a plant.', ['a', 'b'], ['f1', 'g1', 'h1']), live('1b', 'It built a barracks.', ['a', 'b'], ['g1'])]))
  assert.deepEqual(found.filter((w) => w.id === 'unknown-fact').map((w) => [w.version, w.detail]), [['1a', '"h1" is not a fact of this beat']])
})

test('a span with a beat the cut does not have is named; a beat covered by a span is not "missing"', () => {
  const found = lint(drafted([live('1a', 'It built.', ['a', 'zzz'], ['f1'])]))
  assert.ok(found.some((w) => w.id === 'beat-gone' && /"zzz"/.test(w.detail)))
  const noEntries = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [live('1a', 'It built.', ['a', 'b', 'c'], ['f1']), live('1b', 'It built more.', ['a', 'b', 'c'], ['f1'])] }, { label: 'd', versions: [] }] }
  assert.ok(!found.concat(lint(noEntries)).some((w) => w.id === 'beat-missing' && (w.beat === 'b' || w.beat === 'c')))
})

test('the schema takes a span, one live version on a beat, and the draft rules say the span starts with its own beat', () => {
  const one = drafted([live('1a', 'It built.', ['a', 'b'], ['f1'])])
  assert.deepEqual(validate('voice-draft', one), [])
  assert.deepEqual(draftProblems(one), [])
  const oneBank = drafted([{ id: '1a', text: 'It built.', template: 't', bank: 'b001', facts: ['f1'] }])
  assert.notDeepEqual(validate('voice-draft', oneBank), [], 'a single bank version is still refused')
  assert.match(draftProblems(drafted([live('1a', 'x', ['b', 'c'], [])]))[0], /span that does not start with its own beat/)
  assert.match(draftProblems(drafted([live('1a', 'x', ['a', 'b', 'b'], [])]))[0], /names a beat twice/)
  assert.notDeepEqual(validate('voice-draft', drafted([{ ...live('1a', 'x', [], []) }])), [])
})

const facts = { a: fa, b: fb, c: fc }

test('the fact check holds a spanning line to the facts of every beat in its span, under a heading of its own', () => {
  const d = drafted([live('1a', 'It built a plant and a barracks.', ['a', 'b', 'c'], ['f1']), { id: '1b', text: 'Plain.', template: 't', bank: 'monologue', facts: ['f1'] }])
  const t = checkPrompt(piecesOf(d), facts)
  assert.match(t, /"a \(a line over 3 beats: a \| b \| c\)": \[\s*"Rex built a plant",\s*"Max built a barracks",\s*"Rex sent tanks"\s*\]/)
  assert.match(t, /"a": \[\s*"Rex built a plant"\s*\]/, 'a line of its own beat keeps its own facts')
  assert.match(t, /## a \(a line over 3 beats: a \| b \| c\)\n\[1a\] It built a plant and a barracks\./)
  assert.match(t, /## a\n\[1b\] Plain\./)
})

test('the fix call for a spanning line gets the facts of its whole span', async () => {
  const d = drafted([live('1a', 'It built a plant, a barracks and a thing.', ['a', 'b', 'c'], ['f1'])])
  const calls = []
  const call = async ({ system, user }) => {
    calls.push({ system, user })
    return system.startsWith('You check') ? (calls.length === 1 ? JSON.stringify({ problems: [{ label: 'a', id: '1a', text: 'a thing', why: 'no fact' }] }) : '{"problems":[]}') : 'It built a plant and a barracks.'
  }
  const r = await factcheck({ draft: d, facts, fix: true, call, today: '2026-12-09' })
  const fix = calls.find((c) => !c.system.startsWith('You check'))
  assert.match(fix.user, /Rex built a plant[^]*Max built a barracks[^]*Rex sent tanks/)
  assert.equal(r.fixed.length, 1)
  assert.equal(d.beats[0].versions[0].text, 'It built a plant and a barracks.')
})

test('the pick page shows "covers 3 beats", offers the silent beats and marks them covered once the line is picked', () => {
  assert.equal(spanSentence(['a', 'b', 'c']), 'covers 3 beats: a, b, c')
  assert.equal(spanSentence(['a']), '')
  const d = drafted([live('1a', 'It built a plant.', ['a', 'b', 'c'], ['f1']), live('1b', 'It built more.', ['a', 'b'], ['f1'])])
  let view = pickView(d, beats())
  assert.equal(view[0].versions[0].covers, 'covers 3 beats: a, b, c')
  assert.deepEqual(view.map((t) => [t.label, t.silent, t.coveredBy, t.offeredBy]), [['a', false, null, null], ['b', true, null, 'a'], ['c', true, null, 'a'], ['d', true, null, null]])
  const out = withPick(d, { label: 'a', picked: '1a', seen: 'It built a plant.', line: 'It built a plant.', words: '' })
  assert.deepEqual([...coveredBy(out)], [['b', 'a'], ['c', 'a']])
  view = pickView(out, beats())
  assert.deepEqual(view.map((t) => [t.label, t.coveredBy]), [['a', null], ['b', 'a'], ['c', 'a'], ['d', null]])
  assert.deepEqual(pickCount(out), { picked: 1, silent: 3, open: 0, none: 0, night: 0 })
})

test('picking a spanning line is refused when a beat it covers has a pick, and a beat under a picked line cannot be picked', () => {
  const v = (id) => ({ id, text: 'Line.', template: 't', bank: 'b001', facts: ['g1'] })
  const d = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [live('1a', 'It built.', ['a', 'b'], ['f1'])] }, { label: 'b', picked: '2a', words: 'ok', versions: [v('2a'), v('2b')] }] }
  assert.throws(() => withPick(d, { label: 'a', picked: '1a', seen: 'It built.', line: 'It built.', words: '' }), /"b" has a pick of its own/)
  delete d.beats[1].picked
  delete d.beats[1].words
  const out = withPick(d, { label: 'a', picked: '1a', seen: 'It built.', line: 'It built.', words: '' })
  assert.throws(() => withPick(out, { label: 'b', picked: '2a', seen: 'Line.', line: 'Line.', words: '' }), /covered by the picked line on "a"/)
  assert.equal(withPick(out, { label: 'a', picked: null }).beats[0].picked, undefined, 'taking it back frees the beats')
})

test('a picked spanning line becomes a voiceSpan over the beats after it, in the cut\'s order', () => {
  const d = drafted([live('1a', 'It built a plant.', ['a', 'b', 'c'], ['f1']), live('1b', 'x', ['a'], [])])
  d.beats[0].picked = '1a'
  d.beats[0].words = 'ok'
  d.beats[0].edited = 'It built a plant, yes.'
  d.beats.push({ label: 'd', picked: '4a', words: 'ok', versions: [{ id: '4a', text: 'Then it ended.', template: 't', bank: 'b001', facts: [] }, { id: '4b', text: 'x', template: 't', bank: 'b001', facts: [] }] })
  const { lines, problems } = pickedCutLines(d, beats())
  assert.deepEqual(problems, [])
  assert.deepEqual(lines, [{ label: 'a', voice: 'It built a plant, yes.', voiceSpan: 2 }, { label: 'd', voice: 'Then it ended.' }])
  const apart = drafted([live('1a', 'x', ['a', 'c'], [])])
  apart.beats[0].picked = '1a'
  apart.beats[0].words = 'ok'
  assert.match(pickedCutLines(apart, beats()).problems[0], /not the beats that follow it/)
  const snd = beats()
  snd[1].ownSound = true
  assert.match(pickedCutLines({ ...d, beats: [{ ...d.beats[0], versions: [live('1a', 'x', ['a', 'b'], [])] }] }, snd).problems[0], /plays its own sound/)
})

import assert from 'node:assert/strict'
import test from 'node:test'

import { addVerdict, entryOf, examplesText, hardHits, readVerdicts, seedFromScratchpad, votesFor } from '../lib/verdicts.mjs'
import { blindPacket, blindScore, cutMonologue, hardTrim, mergeRuns, pictureDigest, stretchesOf } from '../lib/writing.mjs'
import { CHECK_SYSTEM, FIX_SYSTEM } from '../lib/factcheck.mjs'
import { restyleItems } from '../lib/live.mjs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const w = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ')

test('hardTrim cuts at a sentence end inside the cap, else at the cap', () => {
  assert.equal(hardTrim('One two three. Four five six seven eight nine.', 6), 'One two three.')
  assert.equal(hardTrim(w(20), 5), 'w0 w1 w2 w3 w4.')
  assert.equal(hardTrim('short one', 5), 'short one')
})

test('the fact check tests meaning and never restores a fact\'s wording', () => {
  assert.match(CHECK_SYSTEM, /Test the meaning, never the wording/)
  assert.match(FIX_SYSTEM, /never put a fact's exact wording back/)
})

test('a restyle starts from the line in the cut, not the stored draft line', () => {
  const beats = [{ label: 'a', beat: 1, sec: 5, voice: 'the cut line', facts: [], scene: '', note: '' }]
  const draft = { beats: [{ label: 'a', versions: [{ id: '1a', text: 'the stored line', bank: 'live' }], picked: '1a' }] }
  const items = restyleItems(beats, draft, new Set(['a']))
  assert.equal(items[0].seed, 'the cut line')
})

test('picture digest lists picture facts with frames and the screen notes', () => {
  const d = pictureDigest([{ kind: 'picture', text: 'tanks roll in', source: ['a.png', 'b.png', 'c.png'] }, { kind: 'x', text: 'no' }], ['a base'])
  assert.match(d, /tanks roll in \(frames: a\.png, b\.png, c\.png\)/)
  assert.doesNotMatch(d, /no$/m)
  assert.equal(pictureDigest([], []), '')
})

test('a stretch is a run of writable moments; a seed or a silent piece breaks it', () => {
  const m = (l, seed) => ({ kind: 'moment', label: l, seed })
  const st = stretchesOf([m('a'), m('b'), { kind: 'silent' }, m('c'), m('d', 'x'), m('e')], 6)
  assert.deepEqual(st.map((s) => s.map((x) => x.label)), [['a', 'b'], ['c'], ['e']])
  assert.equal(cutMonologue('[a] one two\n[b] three', ['a', 'b']).get('b'), 'three')
  assert.equal(cutMonologue('[a] one', ['a', 'b']), null)
})

test('alternate runs merge into free ids and drop a repeated line', () => {
  const out = mergeRuns(3, [{ id: '3a', text: 'same' }], [[{ text: 'Same' }, { text: 'one' }], [{ text: 'two' }]])
  assert.deepEqual(out.map((v) => [v.id, v.text]), [['3b', 'one'], ['3c', 'two']])
})

test('the blind check hides the groups and scores model-called lines', () => {
  const ours = [{ label: 'a', text: 'ours a' }, { label: 'b', text: 'ours b' }]
  const real = [{ text: 'real 1' }, { text: 'real 2' }]
  const { items, key } = blindPacket({ ours, real, sample: 2, seed: 3 })
  assert.equal(items.length, 4)
  const answers = items.map((i) => ({ id: i.id, verdict: key.get(i.id).group === 'ours' ? 'model' : 'real' }))
  const r = blindScore({ answers }, key)
  assert.deepEqual(r.model.sort(), ['a', 'b'])
  assert.equal(r.realRight, 2)
})

test('verdicts: unclear and untrue are hard rejects, flat and funny are one vote, the writer and panel get them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'verd-'))
  const f = join(dir, 'v.json')
  addVerdict(f, entryOf({ text: 'Rocketeers for a ceiling', kind: 'reject', words: 'what kind of line is this, i dont get it', beat: 'x' }))
  addVerdict(f, entryOf({ text: 'The tank just sits there like it forgot', kind: 'like', words: 'funny' }))
  addVerdict(f, entryOf({ text: 'It builds a barracks and then more', kind: 'reject', words: 'flat' }))
  const es = readVerdicts(f, '/no/such')
  assert.equal(es.length, 3)
  assert.equal(es[0].hard, true)
  assert.equal(es[2].hard, false)
  assert.equal(es[2].vote, true)
  assert.equal(hardHits('rocketeers for a ceiling', es).length, 1)
  assert.equal(hardHits('something else entirely', es).length, 0)
  assert.equal(votesFor('The tank just sits there like it forgot', es), 1)
  assert.equal(votesFor('It builds a barracks and then more', es), -1)
  assert.match(examplesText(es), /Lines the owner rejected/)
  assert.throws(() => entryOf({ text: 'x', kind: 'maybe' }), /like or reject/)
})

test('seeding from a scratchpad takes only owner rows that quote a line and hold a cue', () => {
  const sp = '- C1: owner on "Rocketeers for a ceiling": "what kind of line is this ... i dont get it"\n- C2: no quote here, owner says flat\n- C3: owner liked "the tank just sits there like it forgot" - funny'
  const es = seedFromScratchpad(sp)
  assert.equal(es.length, 2)
  assert.equal(es[0].hard, true)
  assert.equal(es[1].kind, 'like')
})

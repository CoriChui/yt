// yt voice auto: pick selection with the model calls mocked.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { autoRun, blindRound, decide, inputHash, targetsOf } from '../lib/auto.mjs'
import { packetFor } from '../auto.mjs'
import { withUndoAuto } from '../lib/pick.mjs'
import { validate } from '../../core/lib/validate.mjs'

const v = (id, text) => ({ id, text, template: 't', bank: 'live', facts: ['f1'] })
const beat = (label, over = {}) => ({ beat: 1, label, start: 0, sec: 4, maxWords: 9, picture: 'a tank', note: '', facts: [{ id: 'f1', text: 'it broke' }], covered: false, silent: null, ...over })
const sc = (score, fails = []) => ({ score, fails, why: 'w' })
// scores: judge -> "label#id" -> score
const panel = (table) => new Map(Object.entries(table).map(([j, m]) => [j, new Map(Object.entries(m))]))
const cands = (...x) => x.map(([id, text, owner]) => ({ id, text, ...(owner ? { owner: true } : {}) }))

test('decide: top mean wins, a strict fail from any judge is out', () => {
  const r = decide(cands(['1a', 'One.'], ['1b', 'Two.']), panel({ a: { '1a': sc(9, ['x']), '1b': sc(6) }, b: { '1a': sc(9), '1b': sc(6) }, c: { '1a': sc(9), '1b': sc(6) } }).size ? new Map([['a', new Map([['1a', sc(9, ['rule'])], ['1b', sc(6)]])], ['b', new Map([['1a', sc(9)], ['1b', sc(6)]])], ['c', new Map([['1a', sc(9)], ['1b', sc(6)]])]]) : null)
  assert.equal(r.id, '1b')
})

test('decide: tie on mean goes to the higher minimum, then the shorter line', () => {
  const s = new Map([['a', new Map([['1a', sc(10)], ['1b', sc(8)]])], ['b', new Map([['1a', sc(6)], ['1b', sc(8)]])]])
  assert.equal(decide(cands(['1a', 'One.'], ['1b', 'Two.']), s).id, '1b')
  const t = new Map([['a', new Map([['1a', sc(7)], ['1b', sc(7)]])], ['b', new Map([['1a', sc(7)], ['1b', sc(7)]])]])
  const r = decide(cands(['1a', 'Longer line here.'], ['1b', 'Short.']), t)
  assert.equal(r.id, '1b')
  assert.equal(r.tie, true)
})

test('decide: an open [...] or a missing score is out', () => {
  const s = new Map([['a', new Map([['1a', sc(10)], ['1b', sc(5)]])]])
  assert.equal(decide(cands(['1a', 'One [what]?'], ['1b', 'Two.']), s).id, '1b')
  assert.equal(decide(cands(['1a', 'One.']), new Map([['a', new Map()]])).none, true)
})

test('decide: the owner pick stays unless the winner is better by the margin with no judge lower', () => {
  const o = cands(['1a', 'Mine.', true], ['1b', 'Other.'])
  const win = new Map([['a', new Map([['1a', sc(6)], ['1b', sc(8)]])], ['b', new Map([['1a', sc(6)], ['1b', sc(8)]])], ['c', new Map([['1a', sc(7)], ['1b', sc(8)]])]])
  const r = decide(o, win)
  assert.equal(r.swap, true)
  assert.equal(r.id, '1b')
  // mean gap 0.5: kept
  const close = new Map([['a', new Map([['1a', sc(7)], ['1b', sc(7.5)]])], ['b', new Map([['1a', sc(7)], ['1b', sc(7.5)]])], ['c', new Map([['1a', sc(7)], ['1b', sc(7.5)]])]])
  assert.equal(decide(o, close).keep, true)
  // big mean gap but one judge likes the owner line more: kept
  const lower = new Map([['a', new Map([['1a', sc(9)], ['1b', sc(8)]])], ['b', new Map([['1a', sc(4)], ['1b', sc(10)]])], ['c', new Map([['1a', sc(4)], ['1b', sc(10)]])]])
  assert.equal(decide(o, lower).keep, true)
})

const draft = () => ({ version: 1, bankRead: [], beats: [
  { label: 'a', versions: [v('1a', 'It broke.'), v('1b', 'It broke again.')] },
  { label: 'b', versions: [v('2a', 'Mine.'), v('2b', 'Better.')], picked: '2a', words: 'ok' },
  { label: 'c', versions: [v('3a', 'Typed.')], picked: '3a', words: 'ok', edited: 'My own words.' },
  { label: 'd', versions: [] },
] })
const beats = ['a', 'b', 'c', 'd'].map((l) => beat(l))
const judgeOf = (table) => async (d, items) => ({ scores: new Map([['rules', new Map()], ['picture', new Map()], ['spoken', new Map()]].map(([j, m]) => { for (const i of items) for (const c of i.cands) m.set(`${i.label}#${c.id}`, table(i.label, c.id, j)); return [j, m] })), file: 'judge/voice-auto.json', models: 'codex panel' })
const run = (over = {}) => autoRun({ draft: draft(), beats, only: null, write: async (labels, d) => { const o = structuredClone(d); for (const l of labels) o.beats.find((x) => x.label === l).versions = [v('4a', 'New line.')]; return o }, lint: () => new Map(), judge: judgeOf((l, id) => sc(id.endsWith('b') ? 8 : 6)), now: () => 'T', ...over })

test('autoRun: picks, keeps owner words, swaps an owner pick only on a clear win, records the history', async () => {
  const r = await run()
  const by = Object.fromEntries(r.rows.map((x) => [x.label, x]))
  assert.equal(by.a.picked, '1b')
  assert.equal(by.b.swap, '2a')
  assert.equal(by.c.skipped, true)
  const b = r.draft.beats.find((x) => x.label === 'b')
  assert.equal(b.picked, undefined)
  assert.equal(b.night.source, 'auto')
  assert.equal(b.history[0].picked, '2a')
  assert.ok(b.night.panel['2b'].judges.length === 3)
  assert.deepEqual(validate('voice-draft', r.draft), [])
  const undone = withUndoAuto(r.draft, 'b')
  assert.equal(undone.beats.find((x) => x.label === 'b').picked, '2a')
  assert.equal(undone.beats.find((x) => x.label === 'b').night, undefined)
})

test('autoRun: a strict fail on the best version skips it; no clean version means no pick', async () => {
  const r = await run({ judge: judgeOf((l, id, j) => (j === 'rules' ? sc(9, ['direct speech']) : sc(7))) })
  const a = r.rows.find((x) => x.label === 'a')
  assert.equal(a.picked, null)
  assert.match(a.why, /fail/)
  assert.equal(r.draft.beats.find((x) => x.label === 'a').night, undefined)
})

test('autoRun: a cache hit skips the beat; a changed input does not', async () => {
  const hashes = new Map(beats.map((b) => [b.label, inputHash(b, { style: 's', wps: 3 })]))
  const first = await run({ hashes })
  assert.equal(first.cache.a.picked, '1b')
  let calls = 0
  const judge = async (...x) => { calls++; return judgeOf((l, id) => sc(8))(...x) }
  const again = await autoRun({ draft: first.draft, beats, hashes, cache: first.cache, write: async (l, d) => d, lint: () => new Map(), judge, now: () => 'T' })
  assert.equal(again.rows.find((x) => x.label === 'a').skipped, true)
  assert.match(again.rows.find((x) => x.label === 'a').why, /cached/)
  const changed = new Map(hashes)
  changed.set('a', inputHash(beat('a', { sec: 9 }), { style: 's', wps: 3 }))
  const t = targetsOf({ draft: first.draft, beats, cache: first.cache, hashes: changed })
  assert.ok(t.need.includes('a'))
})

test('targetsOf: silent and covered beats are skipped', () => {
  const t = targetsOf({ draft: draft(), beats: [beat('a', { silent: 'x' }), beat('d', { covered: true })] })
  assert.deepEqual(t.need, [])
  assert.equal(t.skip.length, 2)
})

test('decide: owner verdict votes move the mean by half a point', () => {
  const c = cands(['a', 'Liked line here.'], ['b', 'Other line here.'])
  const s = panel({ rules: { a: sc(7), b: sc(7.2) }, picture: { a: sc(7), b: sc(7.2) }, spoken: { a: sc(7), b: sc(7.2) } })
  assert.equal(decide(c, s).id, 'b')
  assert.equal(decide(c, s, { votes: (t) => (t.startsWith('Liked') ? 1 : 0) }).id, 'a')
  assert.equal(decide(c, s, { votes: (t) => (t.startsWith('Other') ? -3 : 0) }).id, 'a')
})

test('blindRound: a line the blind reader calls model gets one more rewrite', async () => {
  const first = await run()
  const asked = []
  let n = 0
  const blind = async (lines, { all }) => {
    asked.push({ labels: lines.map((l) => l.label), all })
    return n++ === 0 ? { model: ['a'], realRight: 3, realN: 4 } : { model: [], realRight: 3, realN: 4 }
  }
  let wrote = null
  const write = async (labels, d) => { wrote = labels; const o = structuredClone(d); for (const l of labels) o.beats.find((x) => x.label === l).versions = [v('1c', 'A fresh take on it.')]; return o }
  const r = await blindRound({ draft: first.draft, beats, rows: first.rows, blind, write, lint: () => new Map(), judge: judgeOf(() => sc(8)), hashes: new Map(), margin: 1, votes: () => 0, writer: 'w', now: () => 'T' })
  assert.deepEqual(wrote, ['a'])
  assert.deepEqual(r.rewritten, ['a'])
  assert.deepEqual(r.still, [])
  assert.equal(r.rows.find((x) => x.label === 'a').picked, '1c')
  assert.equal(r.draft.beats.find((x) => x.label === 'a').night.picked, '1c')
  assert.equal(asked[1].all, true)
  assert.deepEqual(validate('voice-draft', r.draft), [])
})

test('blindRound: nothing flagged, nothing rewritten; a check that cannot run changes nothing', async () => {
  const first = await run()
  const same = await blindRound({ draft: first.draft, beats, rows: first.rows, blind: async () => ({ model: [], realRight: 1, realN: 1 }), write: async () => assert.fail('no write'), lint: () => new Map(), judge: judgeOf(() => sc(8)), hashes: new Map(), margin: 1 })
  assert.deepEqual(same.rewritten, [])
  const none = await blindRound({ draft: first.draft, beats, rows: first.rows, blind: async () => null, write: async () => assert.fail('no write'), lint: () => new Map(), judge: judgeOf(() => sc(8)), hashes: new Map(), margin: 1 })
  assert.equal(none.blind, null)
})

test('autoRun: explicit --beats tops a beat up to the wanted number of versions; the default only writes a beat with none', async () => {
  let asked = null
  const write = async (labels, d) => { asked = labels; return d }
  await run({ write, only: ['b'] })
  assert.equal(asked, null)
  await run({ write, only: ['b'], topUp: 8 })
  assert.deepEqual(asked, ['b'])
})

test('the rules judge: skipping facts is no fail, only a stated claim the facts do not hold is', async () => {
  const { RUBRICS } = await import('../lib/auto.mjs')
  assert.match(RUBRICS.rules, /NOT a fail/)
  assert.match(RUBRICS.rules, /must-say/)
  assert.match(RUBRICS.rules, /states something the facts do not hold/)
  assert.doesNotMatch(RUBRICS.rules, /a listed fact is missing/)
  // a mocked Codex reply: the line skips two facts and passes, the line with an invented action fails
  const reply = new Map([['rules', new Map([['1a', sc(8)], ['1b', sc(4, ['invented action: it thinks it over'])]])]])
  const r = decide(cands(['1a', 'It scouts blind.'], ['1b', 'Claude thinks it over.']), reply, { margin: 1 })
  assert.equal(r.id, '1a')
  assert.equal(r.panel['1a'].ok, true)
  assert.equal(r.panel['1b'].ok, false)
})

test('the judge packet lists must-say lines apart from the facts, which are not required', () => {
  const b = beat('a', { mustSay: [{ beat: 'a', say: 'the dogs show up' }] })
  const t = packetFor([{ label: 'a', cands: [{ id: '1a', text: 'Scouts go out.' }] }], new Map([['a', b]]), '')
  assert.match(t, /none required/)
  assert.match(t, /must say \(required, only these\):\n- the dogs show up/)
  assert.match(packetFor([{ label: 'a', cands: [] }], new Map([['a', beat('a')]]), ''), /must say \(required, only these\):\n- \(none\)/)
})

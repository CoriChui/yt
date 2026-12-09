// The fair blind test: packets of the held-out real passages and at most 2 of ours from one source, random equal cuts, one normalizer.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { answerProblems, calibrationFromText, judgePack, judgeScore, linesFromText, ourCuts, packetText, scoreLines, versionLines } from '../lib/judge.mjs'

const w = (n, tag) => Array.from({ length: n }, (_, i) => `${tag}${i}`).join(' ')
// words are letters only after the normalizer turns digits into words, so tags are letters
const lw = (n, tag) => Array.from({ length: n }, (_, i) => `${tag}${'abcdefghij'[i % 10]}${'klmnopqrst'[Math.floor(i / 10) % 10]}`).join(' ')
const lines = Array.from({ length: 30 }, (_, i) => ({ label: `beat ${i + 1}`, text: `Line ${i + 1}, ${lw(24, 'zq')}.` }))
const field = (k, o = {}) => ({ id: `p${String(k).padStart(3, '0')}`, situation: 'build', channel: 'A', t: '1:00', sec: 30, words: 90, text: `Real, ${lw(90, 'rx')}.`, holdout: true, ...o })
const pool = [...Array.from({ length: 12 }, (_, i) => field(i + 1)), field(20, { holdout: undefined }), field(21, { owner: true })]
const cal = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, text: lw(80, 'cv') }))
const rand = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647) })()

test('ours are cut at random places, the same length, none overlapping, spread over the whole talk', () => {
  const cuts = ourCuts(lines, { len: 60, want: 10, rand })
  assert.equal(cuts.length, 10)
  for (const c of cuts) assert.equal(c.text.split(' ').length, 60)
  assert.equal(cuts[0].labels[0], 'beat 1', 'the first slice starts in the first lines')
  assert.ok(cuts.at(-1).labels.at(-1) === 'beat 30' || cuts.at(-1).labels.at(-1) === 'beat 29')
  assert.equal(new Set(cuts.map((c) => c.text)).size, 10)
  assert.ok(cuts.some((c) => !c.text.startsWith('line')), 'a cut can start in the middle of a line')
})

test('a talk that is too short for ten cuts gives fewer, and under one cut gives none', () => {
  assert.equal(ourCuts(lines.slice(0, 12), { len: 60, want: 10, rand }).length, Math.floor((12 * 25) / 60))
  assert.equal(ourCuts(lines.slice(0, 1), { len: 60, want: 10, rand }).length, 0)
})

test('each packet holds every held-out real passage, at most 2 of ours from one source, and some calibration', () => {
  const p = judgePack({ sources: [{ name: 'draft', lines }], real: pool, calibration: cal, n: 10, len: 60, seed: 1 })
  assert.equal(p.packets.length, 5, 'ten of ours, two a packet')
  for (const k of p.key.packets) {
    const g = (x) => k.items.filter((i) => i.group === x)
    assert.equal(g('ours').length, 2)
    assert.equal(g('real').length, 12)
    assert.equal(g('calibration').length, 8)
    assert.equal(new Set(g('real').map((i) => i.passage)).size, 12)
    assert.ok(!g('real').some((i) => ['p020', 'p021'].includes(i.passage)), 'not the writer\'s set, not the owner')
    assert.equal(k.source, 'draft')
  }
  for (const k of p.packets) for (const i of k.items) assert.equal(i.text.split(' ').length, 60)
})

test('ours from two sources never share a packet, and the odd one out gets a packet of one', () => {
  const p = judgePack({ sources: [{ name: 'a', lines }, { name: 'b', lines: lines.slice(0, 15) }], real: pool, n: 5, len: 60, seed: 2 })
  assert.deepEqual([...new Set(p.key.packets.map((k) => k.source))], ['a', 'b'])
  const perSource = (s) => p.key.packets.filter((k) => k.source === s).flatMap((k) => k.items.filter((i) => i.group === 'ours')).length
  assert.equal(perSource('a'), 5)
  assert.ok(p.key.packets.every((k) => k.items.filter((i) => i.group === 'ours').length <= 2))
})

test('the packet shows ids and normalized text only: nothing says which is which', () => {
  const p = judgePack({ sources: [{ name: 'draft', lines }], real: pool, calibration: cal, n: 4, len: 60, seed: 1 })
  const t = packetText(p.packets[0].items)
  assert.match(t, /^## J01$/m)
  assert.doesNotMatch(t, /beat \d|ours|real|holdout|p0\d\d|draft/i)
  assert.doesNotMatch(t, /[.,!?]/)
  const body = t.replace(/^## J\d+$/gm, '')
  assert.equal(body, body.toLowerCase())
  assert.deepEqual(p.packets[0].items.map((i) => i.id).slice(0, 3), ['J01', 'J02', 'J03'])
})

test('the same seed gives the same packets, another seed another mix', () => {
  const a = judgePack({ sources: [{ name: 'd', lines }], real: pool, n: 4, len: 60, seed: 1 })
  assert.deepEqual(a, judgePack({ sources: [{ name: 'd', lines }], real: pool, n: 4, len: 60, seed: 1 }))
  assert.notDeepEqual(a.packets[0].items, judgePack({ sources: [{ name: 'd', lines }], real: pool, n: 4, len: 60, seed: 2 }).packets[0].items)
})

test('too little to pack is said plainly', () => {
  assert.throws(() => judgePack({ sources: [{ name: 'd', lines: lines.slice(0, 1) }], real: pool, len: 60 }), /"d" is too short/)
  assert.throws(() => judgePack({ sources: [{ name: 'd', lines }], real: pool.slice(0, 2), len: 60 }), /held-out passages/)
  assert.throws(() => judgePack({ sources: [{ name: 'd', lines }], real: pool.map((p) => ({ ...p, text: 'too short' })), len: 60 }), /held-out passages of 60 words/)
})

const key = () => judgePack({ sources: [{ name: 'draft', lines }], real: pool, calibration: cal, n: 4, len: 60, seed: 1 })
const answer = (k, packet, model, verdict) => ({ packet: packet.id, model, items: packet.items.map((i) => ({ id: i.id, verdict: verdict(i, k), reason: `because ${i.id}` })) })
const group = (packet) => new Map(packet.items.map((i) => [i.id, i.group]))

test('score counts the share judged real per group and per model', () => {
  const { key: k } = key()
  // sonnet: calls every one of ours model-written, everything else real; opus: calls everything real
  const all = (m, v) => k.packets.map((p) => answer(k, p, m, (i) => v(group(p).get(i.id))))
  const r = judgeScore(k, [...all('sonnet', (g) => (g === 'ours' ? 'model' : 'real')), ...all('opus', () => 'real')])
  assert.deepEqual(r.models.sonnet['ours: draft'], { n: 4, real: 0, share: 0 })
  assert.deepEqual(r.models.sonnet.real, { n: 24, real: 24, share: 100 })
  assert.equal(r.models.sonnet.calibration.n, 16)
  assert.equal(r.models.opus['ours: draft'].share, 100)
  assert.equal(r.flagged.length, 4)
  assert.ok(r.flagged.every((f) => f.model === 'sonnet' && f.labels.length >= 1 && /^because J\d\d$/.test(f.reason)))
  assert.deepEqual(r.unanswered, {})
  const text = scoreLines(r).join('\n')
  assert.match(text, /sonnet: share judged real\n {2}ours: draft +0 of 4 +0%\n {2}real +24 of 24 +100%/)
})

test('a model that answered only some packets is named, and the rest is still scored', () => {
  const { key: k } = key()
  const r = judgeScore(k, [answer(k, k.packets[0], 'sonnet', () => 'real')])
  assert.deepEqual(r.unanswered, { sonnet: ['P02'] })
  assert.equal(r.models.sonnet['ours: draft'].n, 2)
})

test('an answer with a missing id, a stray one, a repeat, a bad verdict or no reason is refused by name', () => {
  const { key: k } = key()
  const p = k.packets[0]
  const ok = answer(k, p, 'm', () => 'real')
  assert.deepEqual(answerProblems(p, ok), [])
  assert.match(answerProblems(p, { items: ok.items.slice(1) })[0], /J01 has no verdict/)
  assert.match(answerProblems(p, { items: [...ok.items, { id: 'J99', verdict: 'real', reason: 'x' }] })[0], /J99 is not in the packet/)
  assert.match(answerProblems(p, { items: [...ok.items, ok.items[0]] })[0], /J01 is answered twice/)
  assert.match(answerProblems(p, { items: ok.items.map((i) => ({ ...i, verdict: 'said' })) })[0], /J01: verdict is "real" or "model"/)
  assert.match(answerProblems(p, { items: ok.items.map((i) => ({ ...i, reason: ' ' })) })[0], /J01: a reason/)
  assert.throws(() => judgeScore(k, [{ packet: 'P01', model: 'm', items: [] }]), /for P01 has problems: J01 has no verdict/)
  assert.throws(() => judgeScore(k, [{ packet: 'P77', model: 'm', items: [] }]), /P77/)
})

test('the sources: a version letter, a text file with labels, a calibration text', () => {
  const draft = { beats: [{ label: 'x', versions: [{ id: '1a', text: 'one' }, { id: '1b', text: 'two' }] }, { label: 'y', versions: [{ id: '2a', text: 'three' }] }] }
  const beats = [{ label: 'x', beat: 1 }, { label: 'y', beat: 2 }]
  assert.deepEqual(versionLines(draft, beats, 'b'), [{ label: 'x', beat: 1, text: 'two' }])
  assert.deepEqual(versionLines(draft, beats, 'a').map((l) => l.text), ['one', 'three'])
  assert.deepEqual(linesFromText('[open] hi there\nplain line\n\nword count: 4\nfix rounds: [1]'), [{ label: 'open', text: 'hi there' }, { label: 'line 2', text: 'plain line' }])
  assert.deepEqual(calibrationFromText('first one\nstill first\n\nsecond').map((c) => c.id), ['c001', 'c002'])
})

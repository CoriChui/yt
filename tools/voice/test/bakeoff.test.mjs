// yt voice bakeoff: blind set, ranking and the run with the model calls mocked.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { bakeoffRun, blindSet, linesMd, withLimitRetry, parseArgs, parseWriter, rank, reportMd, spread } from '../lib/bakeoff.mjs'

const RT = runtimeName()
const v = (id, text) => ({ id, text, template: 't', bank: 'live', facts: ['f1'] })
const beats = [{ label: 'A', beat: 1 }, { label: 'B', beat: 2 }]
const written = {
  codex: new Map([['A', [v('x1', 'Codex line one.'), v('x2', 'Codex line two.')]], ['B', [v('x3', 'Codex on B.')]]]),
  [RT]: new Map([['A', [v('y1', 'Other line one.')]], ['B', [v('y2', 'Other on B.')]]]),
}

test('blindSet: fresh ids, writers hidden from the items, key maps back', () => {
  const { items, key, draft } = blindSet({ written, beats })
  assert.equal(items.length, 2)
  assert.equal(items[0].cands.length, 3)
  for (const c of items[0].cands) {
    assert.deepEqual(Object.keys(c).sort(), ['id', 'text'])
    assert.ok(!/^[xy]\d/.test(c.id))
    assert.deepEqual(key.get(`A#${c.id}`), [c.text.startsWith('Codex') ? 'codex' : RT])
  }
  assert.equal(draft.beats[0].versions.length, 3)
})

test('blindSet: a line two writers wrote counts once', () => {
  const w = { codex: new Map([['A', [v('x1', 'Same.')]]]), [RT]: new Map([['A', [v('y1', 'same.')]]]) }
  assert.equal(blindSet({ written: w, beats }).items[0].cands.length, 1)
})

test('rank: mean, best per beat, wins, lint drops and strict fails', () => {
  const { items, key } = blindSet({ written, beats })
  const idOf = (label, text) => items.find((i) => i.label === label).cands.find((c) => c.text === text).id
  const s = (label, text, score, fails = []) => [`${label}#${idOf(label, text)}`, { score, fails }]
  const per = [s('A', 'Codex line one.', 8), s('A', 'Codex line two.', 4), s('A', 'Other line one.', 6), s('B', 'Codex on B.', 5), s('B', 'Other on B.', 7, ['wrong fact'])]
  const scores = new Map(['j1', 'j2', 'j3'].map((j) => [j, new Map(per)]))
  const dropped = new Map([['A', new Map([[idOf('A', 'Codex line two.'), 'too fast']])]])
  const r = rank({ writers: ['codex', RT], items, key, scores, dropped })
  const by = Object.fromEntries(r.table.map((x) => [x.writer, x]))
  assert.equal(by.codex.mean, 6.5)
  assert.equal(by.codex.lintDropped, 1)
  assert.equal(by.codex.wins, 2)
  assert.equal(by[RT].failed, 1)
  assert.equal(by[RT].mean, 6)
  assert.equal(r.table[0].writer, 'codex')
  assert.equal(by[RT].meanJudged, 6.5)
  assert.equal(by.codex.meanJudged, 6.5)
  assert.match(reportMd(r, { at: '2026-12-15', writers: ['codex', RT], beatCount: 2, versions: 4, seed: 11 }), /Writer bakeoff/)
})

test('spread: even picks, all when few', () => {
  assert.deepEqual(spread(['a', 'b'], 5), ['a', 'b'])
  assert.equal(spread(Array.from({ length: 100 }, (_, i) => `b${i}`), 20).length, 20)
})

test('bakeoffRun: the judge sees no writer name and gets only lint-clean lines', async () => {
  let seen = null
  const r = await bakeoffRun({
    writers: ['codex', RT], labels: ['A', 'B'], beats,
    write: async (w) => written[w],
    lint: (d) => new Map([['A', new Map([[d.beats[0].versions[0].id, 'bad']])]]),
    judge: async (d, items) => {
      seen = JSON.stringify(items)
      return { scores: new Map([['j', new Map(items.flatMap((i) => i.cands.map((c) => [`${i.label}#${c.id}`, { score: 7, fails: [] }])))]]), models: 'mock' }
    },
  })
  assert.ok(!new RegExp(`codex|${RT}`, 'i').test(seen.replace(/Codex line|Other line|Codex on|Other on/g, '')))
  assert.equal(r.ranked.table.reduce((n, x) => n + x.lintDropped, 0), 1)
})

test('parseArgs: count or list, two writers needed', () => {
  const fail = (m) => { throw new Error(m) }
  const o = parseArgs(['--beats', '5', '--writers', `codex,${RT}`], fail)
  assert.equal(o.count, 5)
  assert.deepEqual(parseArgs(['--beats', 'A,B'], fail).list, ['A', 'B'])
  assert.throws(() => parseArgs(['--writers', 'codex'], fail), /two writers/)
  assert.throws(() => parseArgs(['--judges', '2'], fail), /3 judges/)
})

test('parseWriter: plain names keep working, model@effort specs parse, junk is refused', () => {
  assert.deepEqual(parseWriter('codex'), { name: 'codex', kind: 'codex', model: null, effort: null })
  assert.deepEqual(parseWriter(`${RT}:opus-5-5@low`), { name: `${RT}:opus-5-5@low`, kind: 'runtime', model: 'opus-5-5', effort: 'low' })
  assert.deepEqual(parseWriter('codex:gpt-6.3-astra@high'), { name: 'codex:gpt-6.3-astra@high', kind: 'codex', model: 'gpt-6.3-astra', effort: 'high' })
  assert.equal(parseWriter('codex:gpt-6.2-sol').effort, null)
  assert.equal(parseWriter('gemini'), null)
  assert.equal(parseWriter(`${RT}:x@loud`), null)
  const fail = (m) => { throw new Error(m) }
  assert.throws(() => parseArgs(['--writers', 'codex:a@low,codex:a@low'], fail), /twice/)
  assert.deepEqual(parseArgs(['--writers', `${RT}:m@low,codex:n@high`], fail).writers, [`${RT}:m@low`, 'codex:n@high'])
})

test('bakeoffRun: a refused writer is named and skipped, a shared line counts for both, timing is kept', async () => {
  const same = { a: new Map([['A', [v('1', 'Same line.')]], ['B', [v('2', 'A on B.')]]]), b: new Map([['A', [v('3', 'same line.')]], ['B', [v('4', 'B on B.')]]]) }
  const r = await bakeoffRun({
    writers: ['a', 'b', 'c'], labels: ['A', 'B'], beats,
    write: async (w) => { if (w === 'c') throw new Error('model not served'); return { lines: same[w], ms: 4000 } },
    lint: () => new Map(),
    judge: async (d, items) => ({ scores: new Map([['j', new Map(items.flatMap((i) => i.cands.map((c) => [`${i.label}#${c.id}`, { score: 7, fails: [] }])))]]) }),
  })
  assert.deepEqual(r.refused.map((x) => x.writer), ['c'])
  const a = r.ranked.table.find((x) => x.writer === 'a')
  assert.equal(a.clean, 2)
  assert.equal(a.secPerLine, 2)
  assert.equal(a.min, 7)
  assert.ok(a.words >= 2)
})

test('rank: a writer whose only line has a strict fail still gets a judged mean, not n/a', () => {
  const w = { codex: new Map([['A', [v('x1', 'Only line.')]]]), [RT]: new Map([['A', [v('y1', 'Other only.')]]]) }
  const { items, key } = blindSet({ written: w, beats: [beats[0]] })
  const per = items[0].cands.map((c) => [`A#${c.id}`, { score: c.text === 'Only line.' ? 3 : 5, fails: ['not on screen yet'] }])
  const scores = new Map(['j1', 'j2', 'j3'].map((j) => [j, new Map(per)]))
  const r = rank({ writers: ['codex', RT], items, key, scores })
  const by = Object.fromEntries(r.table.map((x) => [x.writer, x]))
  assert.equal(by.codex.mean, null)
  assert.equal(by.codex.meanJudged, 3)
  assert.equal(by[RT].meanJudged, 5)
  assert.equal(r.table[0].writer, RT)
})

test('linesMd: per beat time, picture and every writer under its name, lint reason shown', () => {
  const md = linesMd({ written, lintText: new Map([['A#other line one.', 'too fast']]), info: { at: '2026-12-15', writers: ['codex', RT], skipped: ['x (refused)'], beats: [{ label: 'A', time: '1:02.0', picture: 'tanks roll' }] } })
  assert.match(md, /## 1:02.0 A/)
  assert.match(md, /On screen: tanks roll/)
  assert.match(md, /- codex: Codex line one\./)
  assert.match(md, /Other line one\. \(lint: too fast\)/)
  assert.doesNotMatch(md, /Codex on B/)
})

test('withLimitRetry: backs off on a rate limit and retries, passes other failures through', async () => {
  const slept = []
  let n = 0
  const r = await withLimitRetry(async () => (++n < 3 ? { code: 1, out: 'usage limit reached' } : { code: 0, out: 'ok' }), { sleep: async (ms) => slept.push(ms), base: 10 })
  assert.equal(r.code, 0)
  assert.equal(r.waited, 2)
  assert.deepEqual(slept, [10, 20])
  const bad = await withLimitRetry(async () => ({ code: 1, out: 'model_not_found' }), { sleep: async () => { throw new Error('no wait') } })
  assert.equal(bad.waited, 0)
  const stuck = await withLimitRetry(async () => ({ code: 1, out: 'rate limit' }), { max: 2, sleep: async () => {} })
  assert.equal(stuck.waited, 2)
})

test('bakeoffRun: waits from a writer reach the result', async () => {
  const w = { codex: new Map([['A', [v('x1', 'One.')]]]), [RT]: new Map([['A', [v('y1', 'Two.')]]]) }
  const r = await bakeoffRun({ writers: ['codex', RT], labels: ['A'], beats, write: async (n) => ({ lines: w[n], waited: n === 'codex' ? 3 : 0 }), lint: () => new Map(), judge: async () => ({ scores: new Map(), models: null }) })
  assert.deepEqual(r.waits, { codex: 3 })
})

test('withLimitRetry: the 5-hour limit and the all-backends-out wording count as limits', async () => {
  for (const out of ["model call: You've hit your 5-hour limit", 'every backend for scriptWriter is out of its limit (codex until 2']) {
    const r = await withLimitRetry(async () => ({ code: 1, out }), { max: 1, sleep: async () => {} })
    assert.equal(r.waited, 1)
  }
})

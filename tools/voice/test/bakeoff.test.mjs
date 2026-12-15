// yt voice bakeoff: blind set, ranking and the run with the model calls mocked.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { bakeoffRun, blindSet, parseArgs, rank, reportMd, spread } from '../lib/bakeoff.mjs'

const v = (id, text) => ({ id, text, template: 't', bank: 'live', facts: ['f1'] })
const beats = [{ label: 'A', beat: 1 }, { label: 'B', beat: 2 }]
const written = {
  codex: new Map([['A', [v('x1', 'Codex line one.'), v('x2', 'Codex line two.')]], ['B', [v('x3', 'Codex on B.')]]]),
  claude: new Map([['A', [v('y1', 'Claude line one.')]], ['B', [v('y2', 'Claude on B.')]]]),
}

test('blindSet: fresh ids, writers hidden from the items, key maps back', () => {
  const { items, key, draft } = blindSet({ written, beats })
  assert.equal(items.length, 2)
  assert.equal(items[0].cands.length, 3)
  for (const c of items[0].cands) {
    assert.deepEqual(Object.keys(c).sort(), ['id', 'text'])
    assert.ok(!/^[xy]\d/.test(c.id))
    assert.equal(key.get(`A#${c.id}`), c.text.startsWith('Codex') ? 'codex' : 'claude')
  }
  assert.equal(draft.beats[0].versions.length, 3)
})

test('blindSet: a line two writers wrote counts once', () => {
  const w = { codex: new Map([['A', [v('x1', 'Same.')]]]), claude: new Map([['A', [v('y1', 'same.')]]]) }
  assert.equal(blindSet({ written: w, beats }).items[0].cands.length, 1)
})

test('rank: mean, best per beat, wins, lint drops and strict fails', () => {
  const { items, key } = blindSet({ written, beats })
  const idOf = (label, text) => items.find((i) => i.label === label).cands.find((c) => c.text === text).id
  const s = (label, text, score, fails = []) => [`${label}#${idOf(label, text)}`, { score, fails }]
  const per = [s('A', 'Codex line one.', 8), s('A', 'Codex line two.', 4), s('A', 'Claude line one.', 6), s('B', 'Codex on B.', 5), s('B', 'Claude on B.', 7, ['wrong fact'])]
  const scores = new Map(['j1', 'j2', 'j3'].map((j) => [j, new Map(per)]))
  const dropped = new Map([['A', new Map([[idOf('A', 'Codex line two.'), 'too fast']])]])
  const r = rank({ writers: ['codex', 'claude'], items, key, scores, dropped })
  const by = Object.fromEntries(r.table.map((x) => [x.writer, x]))
  assert.equal(by.codex.mean, 6.5)
  assert.equal(by.codex.lintDropped, 1)
  assert.equal(by.codex.wins, 2)
  assert.equal(by.claude.failed, 1)
  assert.equal(by.claude.mean, 6)
  assert.equal(r.table[0].writer, 'codex')
  assert.match(reportMd(r, { at: '2026-12-15', writers: ['codex', 'claude'], beatCount: 2, versions: 4, seed: 11 }), /Writer bakeoff/)
})

test('spread: even picks, all when few', () => {
  assert.deepEqual(spread(['a', 'b'], 5), ['a', 'b'])
  assert.equal(spread(Array.from({ length: 100 }, (_, i) => `b${i}`), 20).length, 20)
})

test('bakeoffRun: the judge sees no writer name and gets only lint-clean lines', async () => {
  let seen = null
  const r = await bakeoffRun({
    writers: ['codex', 'claude'], labels: ['A', 'B'], beats,
    write: async (w) => written[w],
    lint: (d) => new Map([['A', new Map([[d.beats[0].versions[0].id, 'bad']])]]),
    judge: async (d, items) => {
      seen = JSON.stringify(items)
      return { scores: new Map([['j', new Map(items.flatMap((i) => i.cands.map((c) => [`${i.label}#${c.id}`, { score: 7, fails: [] }])))]]), models: 'mock' }
    },
  })
  assert.ok(!/codex|claude/i.test(seen.replace(/Codex line|Claude line|Codex on|Claude on/g, '')))
  assert.equal(r.ranked.table.reduce((n, x) => n + x.lintDropped, 0), 1)
})

test('parseArgs: count or list, two writers needed', () => {
  const fail = (m) => { throw new Error(m) }
  const o = parseArgs(['--beats', '5', '--writers', 'codex,claude'], fail)
  assert.equal(o.count, 5)
  assert.deepEqual(parseArgs(['--beats', 'A,B'], fail).list, ['A', 'B'])
  assert.throws(() => parseArgs(['--writers', 'codex'], fail), /two writers/)
  assert.throws(() => parseArgs(['--judges', '2'], fail), /3 judges/)
})

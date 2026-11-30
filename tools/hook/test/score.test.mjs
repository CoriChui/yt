import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { runtimeName, rtPaths } from '../../core/lib/foundation.mjs'
import {
  FAMILIES, dropVerdict, factProblems, isAiHeadline, isMethodQuestion, localAngleStats, pitchRefs, scoreCandidates, verdictFor,
} from '../lib/score.mjs'

const { config: defaults } = loadConfig(null)
const table = defaults.hook

const cand = (id, family, sentence, ref = 'planned:the timer rings') => ({
  id, family, sentence, facts: [{ text: `fact of ${id}`, ref }], titles: ['A Title That Works', 'Another Title Here'], first20: 'The timer rings.',
})
const allFamilies = (over = {}) => ({
  candidates: FAMILIES.map((f, i) => over[f] ?? cand(`c${i + 1}`, f, `Why did the ${f} timer ring twice?`)),
})

test('a method question is context, not a stake', () => {
  assert.equal(isMethodQuestion('So how do you build a timer from one page?', table.methodPatterns), true)
  assert.equal(isMethodQuestion('Why did the timer ring twice?', table.methodPatterns), false)
  const doc = allFamilies({ 'how-to': cand('c3', 'how-to', 'So how do you build a timer from one page?') })
  const { rows } = scoreCandidates(doc, { table })
  const last = rows[rows.length - 1]
  assert.equal(last.id, 'c3')
  assert.equal(last.verdict, 'context')
  assert.equal(last.role, 'context')
})

test('method questions match in any case', () => {
  assert.equal(isMethodQuestion('HOW DO YOU build a timer?', table.methodPatterns), true)
})

test('AI as the opener drops a verdict level', () => {
  assert.equal(isAiHeadline('ai agents built a timer in an hour', table.aiHeadline.pattern), true)
  assert.equal(isAiHeadline('The timer an AI built rings twice', table.aiHeadline.pattern), false)
  const doc = allFamilies()
  doc.candidates.push(cand('c9', 'result-show', 'AI agents built a timer in an hour'))
  const { rows } = scoreCandidates(doc, { table })
  const ai = rows.find(r => r.id === 'c9')
  const plain = rows.find(r => r.id === 'c2')
  assert.equal(ai.verdict, 'maybe')
  assert.equal(ai.aiLift, 0.56)
  assert.ok(ai.notes.some(n => /AI as the headline/.test(n)))
  assert.ok(rows.indexOf(ai) > rows.indexOf(plain))
})

test('the verdict reads which signals won', () => {
  assert.equal(verdictFor({ clicks: 'yes', talk: 'yes', attention: 'yes' }), 'lead')
  assert.equal(verdictFor({ clicks: 'yes', talk: 'weak', attention: 'unmeasured' }), 'title only')
  assert.equal(verdictFor({ clicks: 'weak', talk: 'unmeasured', attention: 'yes' }), 'maybe')
  assert.equal(verdictFor({ clicks: 'weak', talk: 'weak', attention: 'unmeasured' }), 'unproven')
  const v = f => verdictFor(table.families[f].signals)
  assert.equal(v('result-show'), 'lead')
  assert.equal(v('how-to'), 'lead')
  assert.equal(v('warning'), 'title only')
  assert.equal(v('mystery'), 'maybe')
  assert.equal(v('personal-stake'), 'maybe')
  assert.equal(dropVerdict('lead'), 'maybe')
  assert.equal(dropVerdict('unproven'), 'unproven')
})

test('rows rank by verdict, then lift', () => {
  const ids = scoreCandidates(allFamilies(), { table }).rows.map(r => r.family)
  assert.ok(ids.indexOf('result-show') < ids.indexOf('how-to'))
  assert.ok(ids.indexOf('how-to') < ids.indexOf('mystery'))
  assert.ok(ids.indexOf('mystery') < ids.indexOf('warning'))
})

test('unknown refs are problems that name the fact and the ref', () => {
  const p = factProblems({ id: 'c1', facts: [{ text: 'x marks it', ref: 'o:nope' }] }, { evidenceRefs: new Set(), outlierIds: new Set(), momentIds: null, mode: 'score' })
  assert.equal(p.length, 1)
  assert.match(p[0], /o:nope/)
  assert.match(p[0], /x marks it/)
  const kind = factProblems({ id: 'c1', facts: [{ text: 'y', ref: 'guess:1' }] }, { evidenceRefs: new Set(), outlierIds: new Set(), momentIds: null, mode: 'score' })
  assert.match(kind[0], /guess:1/)
})

test("refs use the scout's real shapes", () => {
  const pitch = {
    evidence: JSON.stringify([{ kind: 'video', ref: 'ntO2eQ2iu6o' }, { kind: 'search', ref: 'q:ai agent cli' }, { kind: 'request', ref: 'c:UgxAbC' }, { kind: 'signal', ref: 'hn:123' }]),
    packaging: JSON.stringify({ title: 't', outliers: [{ kind: 'video', ref: 'SVn2z-IzFNY' }, 'oldBareId01'] }),
  }
  const refs = pitchRefs(pitch)
  const ok = ref => factProblems({ id: 'c', facts: [{ text: 't', ref }] }, { ...refs, momentIds: null, mode: 'score' }).length === 0
  for (const r of ['evidence:ntO2eQ2iu6o', 'evidence:q:ai agent cli', 'evidence:c:UgxAbC', 'evidence:hn:123', 'o:SVn2z-IzFNY', 'o:ntO2eQ2iu6o', 'o:oldBareId01']) assert.ok(ok(r), r)
  assert.equal(ok('o:SVn2z-IzFNX'), false)
  assert.equal(ok('evidence:q:something else'), false)
})

test('a pitch with no evidence or packaging gives empty ref sets', () => {
  const refs = pitchRefs({ evidence: null, packaging: null })
  assert.equal(refs.evidenceRefs.size, 0)
  assert.equal(refs.outlierIds.size, 0)
})

test('outlier rows from the hook search count as o: refs', () => {
  const doc = allFamilies({ mystery: cand('c1', 'mystery', 'Why did it ring twice?', 'o:row1') })
  assert.equal(scoreCandidates(doc, { table, outliers: [{ id: 'row1', score: 3 }] }).problems.length, 0)
  assert.equal(scoreCandidates(doc, { table, outliers: [] }).problems.length, 1)
})

test('planned refs pass in score mode and fail in check mode', () => {
  const c = { id: 'c1', facts: [{ text: 'it rings', ref: 'planned:the timer rings' }] }
  const base = { evidenceRefs: new Set(), outlierIds: new Set() }
  assert.equal(factProblems(c, { ...base, momentIds: null, mode: 'score' }).length, 0)
  assert.equal(factProblems(c, { ...base, momentIds: new Set(['m1']), mode: 'check' }).length, 1)
  const m = { id: 'c1', facts: [{ text: 'it rings', ref: 'moment:m1' }] }
  assert.equal(factProblems(m, { ...base, momentIds: new Set(['m1']), mode: 'check' }).length, 0)
  assert.equal(factProblems(m, { ...base, momentIds: new Set(['m2']), mode: 'check' }).length, 1)
})

test('evidence and outlier refs are checked the same way in check mode', () => {
  const refs = { evidenceRefs: new Set(['sample']), outlierIds: new Set(['row1']), momentIds: new Set(['m1']), mode: 'check' }
  const facts = ref => factProblems({ id: 'c1', facts: [{ text: 't', ref }] }, refs).length
  assert.equal(facts('evidence:sample'), 0)
  assert.equal(facts('o:row1'), 0)
  assert.equal(facts('evidence:other'), 1)
  assert.equal(facts('o:row2'), 1)
  assert.match(factProblems({ id: 'c1', facts: [{ text: 'it rings', ref: 'planned:the ring' }] }, refs)[0], /planned.*moment/)
})

test('a family with no candidate and no skipped reason is a problem', () => {
  const doc = allFamilies()
  doc.candidates = doc.candidates.filter(c => c.family !== 'warning')
  const { problems } = scoreCandidates(doc, { table })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /warning/)
  doc.candidates.push({ id: 'c4', family: 'warning', skipped: 'nothing here warns honestly' })
  const again = scoreCandidates(doc, { table })
  assert.deepEqual(again.problems, [])
  assert.equal(again.skipped.length, 1)
  assert.ok(!again.rows.some(r => r.family === 'warning'))
})

test('local angle stats use only tagged rows that exist', () => {
  const outliers = [{ id: 'a', score: 2 }, { id: 'b', score: 10 }, { id: 'c', score: 50 }]
  const tags = [{ id: 'a', family: 'mystery' }, { id: 'b', family: 'mystery' }, { id: 'zz', family: 'mystery' }, { id: 'c', family: 'warning' }]
  const s = localAngleStats(outliers, tags)
  assert.deepEqual(s.mystery, { n: 2, median: 6 })
  assert.deepEqual(s.warning, { n: 1, median: 50 })
  const { rows } = scoreCandidates(allFamilies(), { table, outliers, tags })
  assert.deepEqual(rows.find(r => r.family === 'mystery').local, { n: 2, median: 6 })
  assert.equal(rows.find(r => r.family === 'how-to').local, null)
})

test('an em-dash or the instructions file name in outward text is a problem; the product name is fine', () => {
  const dash = allFamilies({ mystery: { ...cand('c1', 'mystery', 'Why did it ring?'), titles: ['It Rang — Twice', 'Two Rings'] } })
  assert.match(scoreCandidates(dash, { table }).problems.join('\n'), /em-dash/)
  const word = allFamilies({ mystery: cand('c1', 'mystery', `Why did ${runtimeName()} ring?`) })
  assert.doesNotMatch(scoreCandidates(word, { table }).problems.join('\n'), /runtime/)
  const file = allFamilies({ mystery: cand('c1', 'mystery', `Why did ${rtPaths().instructionsFileName} ring?`) })
  assert.match(scoreCandidates(file, { table }).problems.join('\n'), /c1: the sentence names/)
})

test('the table is complete', () => {
  assert.deepEqual(Object.keys(table.families).sort(), [...FAMILIES].sort())
  for (const [f, row] of Object.entries(table.families)) {
    assert.equal(typeof row.lift, 'number', f)
    assert.ok(Number.isInteger(row.n), f)
    for (const s of ['clicks', 'talk', 'attention']) assert.ok(['yes', 'weak', 'unmeasured'].includes(row.signals[s]), `${f} ${s}`)
  }
  assert.equal(table.provisional, true)
  assert.deepEqual(validate('video', { slug: 's', title: 't', pitch: { id: 'p' }, hook: { families: { mystery: { lift: 3 } } } }), [])
  assert.notDeepEqual(validate('video', { slug: 's', title: 't', pitch: { id: 'p' }, hook: { methodPatterns: 'not a list' } }), [])
})

test('candidates validate against the schema, skipped ones too', () => {
  assert.deepEqual(validate('hook-candidates', allFamilies()), [])
  assert.deepEqual(validate('hook-candidates', { candidates: [{ id: 'c1', family: 'warning', skipped: 'no honest warning' }] }), [])
  assert.notDeepEqual(validate('hook-candidates', { candidates: [{ id: 'c1', family: 'tutorial', sentence: 's', facts: [], titles: ['a'], first20: 'f' }] }), [])
})

test('a story-channel candidates file with no families validates and scores against an empty table', () => {
  const doc = { candidates: ['c1', 'c2', 'c3'].map(id => { const { family, ...rest } = cand(id, 'x', `Sentence of ${id}`); return rest }) }
  assert.deepEqual(validate('hook-candidates', doc), [])
  assert.deepEqual(validate('hook-candidates', { candidates: [{ id: 'c4', skipped: 'no honest angle' }] }), [])
  // the build families are no longer the only strings the schema takes
  assert.deepEqual(validate('hook-candidates', { candidates: [{ id: 'c5', family: 'a-story-angle', skipped: 'none' }] }), [])
  const { rows, problems } = scoreCandidates(doc, { table: { ...table, families: {} } })
  assert.deepEqual(problems, [])
  assert.equal(rows.length, 3)
})

test('with a table, a candidate that has no family is a problem that lists the families', () => {
  const { family, ...rest } = cand('c1', 'mystery', 'A sentence')
  const { problems } = scoreCandidates({ candidates: [rest] }, { table })
  assert.ok(problems.some(p => /c1: needs a family from the angle table \(mystery/.test(p)), problems.join('; '))
})

test('an empty angle table skips the family check and says so on the row', () => {
  const empty = { ...table, families: {} }
  const doc = allFamilies()
  const { rows, problems } = scoreCandidates(doc, { table: empty })
  assert.equal(rows.length, FAMILIES.length)
  assert.ok(!problems.some(p => /not in the angle table/.test(p)), problems.join('; '))
  for (const r of rows) {
    assert.ok(r.notes.includes('no angle table for this channel'))
    assert.equal(r.verdict, 'unproven')
    assert.equal(r.lift, null)
  }
})

test('an empty angle table still runs the fact and text checks', () => {
  const empty = { ...table, families: {} }
  const doc = allFamilies({ mystery: cand('c1', 'mystery', 'The timer \u2014 rang twice') })
  const { problems } = scoreCandidates(doc, { table: empty })
  assert.ok(problems.some(p => /em-dash/.test(p)), problems.join('; '))
})

test('a non-empty table still rejects a family missing from it', () => {
  const partial = { ...table, families: { mystery: table.families.mystery } }
  const { problems } = scoreCandidates(allFamilies(), { table: partial })
  assert.ok(problems.some(p => /family "how-to" is not in the angle table/.test(p)))
})

test('an empty angle table requires no family to have a candidate', () => {
  const empty = { ...table, families: {} }
  const { problems } = scoreCandidates({ candidates: [] }, { table: empty })
  assert.ok(!problems.some(p => /has no candidate/.test(p)), problems.join('; '))
})

test('the families required follow the table keys', () => {
  const partial = { ...table, families: { mystery: table.families.mystery } }
  const { problems } = scoreCandidates({ candidates: [] }, { table: partial })
  const missing = problems.filter(p => /has no candidate/.test(p))
  assert.equal(missing.length, 1)
  assert.match(missing[0], /family "mystery"/)
})

test('a full table still requires all five families', () => {
  const { problems } = scoreCandidates({ candidates: [] }, { table })
  const missing = problems.filter(p => /has no candidate/.test(p))
  assert.equal(missing.length, FAMILIES.length)
})

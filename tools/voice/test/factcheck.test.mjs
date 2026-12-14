// The fact check: the check prompt, the problems it returns, the fix loop and what it never touches.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkDraft, checkPrompt, factcheck, MAX_FIX_ROUNDS, piecesOf, reportText } from '../lib/factcheck.mjs'

const v = (id, text, o = {}) => ({ id, text, template: 't', bank: 'monologue', facts: ['f1'], ...o })
const draft = () => ({ version: 1, bankRead: [], beats: [
  { label: 'fall', versions: [v('1a', 'The hero fell through the floor, that was fast.'), v('1b', 'It fell because the AI wanted to.')] },
  { label: 'win', picked: '2a', words: 'this one', versions: [v('2a', 'We won after 412 tries.'), v('2b', 'We won.')] },
  { label: 'own', versions: [v('3a', 'my own words, 9000 of them', { bank: 'owner' })] },
] })
const facts = { fall: [{ id: 'f1', text: 'the hero fell through the floor', source: 's' }], win: [{ id: 'f1', text: 'we won', source: 's', kind: 'owner' }], own: [] }

/** A fake model: answers checks from a list (the last repeats) and fixes with a function of the piece. */
function fake(checks, fixOf = () => 'fixed line') {
  const calls = []
  let n = 0
  const call = async ({ system, user, model, effort }) => {
    calls.push({ system, user, model, effort })
    if (system.startsWith('You check')) return JSON.stringify(checks[Math.min(n++, checks.length - 1)])
    return fixOf(user)
  }
  return { call, calls }
}
const bad = (label, id, text) => ({ label, id, text, why: 'not in the facts' })
const isCheck = (c) => c.system.startsWith('You check')

test('the check call carries every version except the owner\'s own, and each beat\'s facts, marking the narrator\'s own message', () => {
  const p = piecesOf(draft())
  const t = checkPrompt(p.filter((x) => !x.own), facts)
  assert.match(t, /\[1a\] The hero fell/)
  assert.match(t, /\[2b\] We won\./)
  assert.doesNotMatch(t, /9000/)
  assert.match(t, /the narrator's own message\) we won/)
})

test('a picked and edited line is checked as edited', () => {
  const d = draft()
  d.beats[1].edited = 'We won after 500 tries.'
  assert.ok(piecesOf(d).some((x) => x.id === '2a-edited' && x.text === 'We won after 500 tries.' && x.picked))
})

test('problems come from the model and from the number lint, each tied to its version', async () => {
  const { call } = fake([{ problems: [bad('fall', '1b', 'because the AI wanted to')] }])
  const r = await checkDraft({ draft: draft(), facts, call })
  assert.deepEqual(r.problems.map((p) => [p.label, p.id, p.by]), [['fall', '1b', 'model'], ['win', '2a', 'lint']])
  assert.equal(r.problems[1].picked, true)
  assert.equal(r.versions, 4)
})

test('a problem the model ties to nothing in the draft is kept apart', async () => {
  const { call } = fake([{ problems: [bad('nope', '9z', 'x')] }])
  const r = await checkDraft({ draft: draft(), facts, call })
  assert.equal(r.unmatched.length, 1)
  assert.ok(!r.problems.some((p) => p.id === '9z'))
})

test('without --fix nothing is rewritten', async () => {
  const d = draft()
  const { call, calls } = fake([{ problems: [bad('fall', '1b', 'because the AI wanted to')] }])
  const r = await factcheck({ draft: d, facts, fix: false, call, today: '2026-12-09' })
  assert.equal(calls.length, 1)
  assert.equal(d.beats[0].versions[1].text, 'It fell because the AI wanted to.')
  assert.equal(r.last.length, 2)
})

test('--fix rewrites a flagged unpicked line, notes the old text, then checks again', async () => {
  const d = draft()
  const { call, calls } = fake([{ problems: [bad('fall', '1b', 'because the AI wanted to')] }, { problems: [] }], () => '"It fell, that was fast."')
  let saved = 0
  const r = await factcheck({ draft: d, facts, fix: true, call, today: '2026-12-09', onFix: () => saved++ })
  const x = d.beats[0].versions[1]
  assert.equal(x.text, 'It fell, that was fast.')
  assert.equal(x.note, 'Fact check 2026-12-09: was "It fell because the AI wanted to."')
  assert.deepEqual(r.fixed, [{ label: 'fall', id: '1b', was: 'It fell because the AI wanted to.', now: 'It fell, that was fast.' }])
  assert.equal(r.rounds, 1)
  assert.equal(saved, 1)
  assert.equal(calls.filter(isCheck).length, 2)
  assert.match(calls.find((c) => !isCheck(c)).user, /Piece: It fell because[\s\S]*"because the AI wanted to": not in the facts/)
  assert.equal(r.last.filter((p) => !p.picked).length, 0)
})

test('a picked line, a version on a beat with a pick, and the owner\'s own are never touched', async () => {
  const d = draft()
  const { call, calls } = fake([{ problems: [bad('win', '2a', 'after 412 tries'), bad('win', '2b', 'We won.')] }])
  const r = await factcheck({ draft: d, facts, fix: true, call, today: '2026-12-09' })
  assert.equal(d.beats[1].versions[0].text, 'We won after 412 tries.')
  assert.equal(d.beats[1].versions[1].text, 'We won.')
  assert.equal(calls.filter((c) => !isCheck(c)).length, 0)
  assert.equal(r.rounds, 0)
  assert.ok(r.last.every((p) => p.picked || p.beatPicked))
})

test('--fix stops after 3 rounds when the model keeps finding the same problem, and keeps the first old text', async () => {
  const d = draft()
  let k = 0
  const { call, calls } = fake([{ problems: [bad('fall', '1b', 'x')] }], () => `try ${++k}`)
  const r = await factcheck({ draft: d, facts, fix: true, call, today: '2026-12-09' })
  assert.equal(r.rounds, MAX_FIX_ROUNDS)
  assert.equal(calls.filter(isCheck).length, MAX_FIX_ROUNDS + 1)
  assert.equal(d.beats[0].versions[1].note, 'Fact check 2026-12-09: was "It fell because the AI wanted to."')
  assert.equal(d.beats[0].versions[1].text, 'try 3')
  assert.deepEqual(r.fixed.map((f) => [f.was, f.now]), [['It fell because the AI wanted to.', 'try 3']])
})

test('a number-lint problem on an unpicked line is fixed too, and an existing note is kept', async () => {
  const d = draft()
  d.beats[0].versions[0] = v('1a', 'It had 1,112 rooms.', { note: 'names a thing the shot lacks' })
  const { call } = fake([{ problems: [] }], () => 'It had like a thousand rooms.')
  await factcheck({ draft: d, facts, fix: true, call, today: '2026-12-09' })
  assert.equal(d.beats[0].versions[0].text, 'It had like a thousand rooms.')
  assert.equal(d.beats[0].versions[0].note, 'names a thing the shot lacks Fact check 2026-12-09: was "It had 1,112 rooms."')
})

test('a reply with no JSON is one clear error', async () => {
  await assert.rejects(factcheck({ draft: draft(), facts, call: async () => 'no list here', today: 'x' }), /no JSON/)
})

test('the report names what is left, what was rewritten and what was left alone', async () => {
  const d = draft()
  const { call } = fake([{ problems: [bad('fall', '1b', 'because the AI wanted to')] }], () => 'It fell.')
  const r = await factcheck({ draft: d, facts, fix: true, call, today: '2026-12-09' })
  const t = reportText(r, { file: 'voice-draft.json', today: '2026-12-09', model: 'm', fix: true })
  assert.match(t, /^# Fact check of voice-draft.json/)
  assert.match(t, /## Rewritten \(1\)[\s\S]*was: It fell because the AI wanted to\.\n {2}now: It fell\./)
  assert.match(t, /win \/ 2a: "412".*\[number lint\] \[picked, not touched\]/)
})

test('lintProblems marks a project word with its own kind', async () => {
  const { lintProblems } = await import('../lib/factcheck.mjs')
  const { termsOf } = await import('../../core/lib/speech.mjs')
  const out = lintProblems([{ label: 'a', id: '1a', text: 'The slot fills up.' }], { terms: termsOf({ projectWords: ['slot'] }) })
  assert.ok(out.some((p) => p.kind === 'project-word' && p.text === 'slot'))
})

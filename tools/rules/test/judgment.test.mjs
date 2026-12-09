// The judge's scores against the options as they are now: what an option is in each step, the schema, stale and fresh,
// picks, and the step check that yt flow end and accept hold to.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { validate } from '../../core/lib/validate.mjs'
import { loadBank } from '../lib/bank.mjs'
import { checklist } from '../lib/checklist.mjs'
import { judgmentStatus, pickProblem, scoreText, stampJudgment } from '../lib/judgment.mjs'
import { OPTION_STEPS, hashOf, stepOptions } from '../lib/options.mjs'
import { hasOwnerWords, stepCheck } from '../lib/step-check.mjs'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

function video(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'yt judgment '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const put = (p, v, at) => {
    const f = join(root, p)
    mkdirSync(dirname(f), { recursive: true })
    writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v))
    if (at) utimesSync(f, new Date(at), new Date(at))
    return f
  }
  const config = { slug: 'x', paths: { output: join(root, 'out') } }
  put('video.json', config)
  for (const [p, v] of Object.entries(files)) put(p, v)
  const judge = (step, over = () => ({}), more = {}) => {
    const options = stepOptions(step, { root, config }).map((o) => ({ id: o.id, score: 6, verdict: 'keep', fails: [], notes: [], why: 'ok', ...over(o.id) }))
    put(`judge/${step}.json`, { step, judge: { model: 'm', at: '2026-12-09T10:00:00Z' }, options, ...more })
    return stampJudgment({ root, config, step })
  }
  return { root, config, put, judge, status: (step) => judgmentStatus({ root, config, step }) }
}

const CANDS = {
  titles: [{ text: 'One', angle: 'a', facts: ['planned:x'] }, { text: 'Two', angle: 'b', facts: [] }],
  thumbnails: [{ idea: 'a ring', moment: 'planned:the ring', words: 'RANG' }],
  rulesApplied: ['R10'], pick: null,
}

test('the steps with options, and the ones without', () => {
  for (const s of ['idea', 'hook', 'style', 'storyboard', 'script', 'music', 'sfx', 'shorts', 'packaging']) assert.ok(OPTION_STEPS.includes(s), s)
  for (const s of ['build', 'after-publish', 'scenario']) assert.ok(!OPTION_STEPS.includes(s), s)
  assert.equal(stepOptions('build', { root: '/x', config: {} }), null)
  assert.equal(stepOptions('nope', { root: '/x', config: {} }), null)
})

test('what an option is, step by step; picks and owner words are never part of one', (t) => {
  const f = video(t, {
    'hook/candidates.json': { candidates: [{ id: 'a', family: 'mystery', sentence: 'Why?', facts: [] }, { id: 'b', family: 'x', skipped: 'none' }] },
    'packaging/candidates.json': CANDS,
    'voice-draft.json': { version: 1, bankRead: [], beats: [{ label: 'open', versions: [{ id: '1a', text: 'It works.', template: 't', bank: 'b', facts: [] }, { id: '1b', text: 'Look.', template: 't', bank: 'b', facts: [] }], picked: '1a', words: 'that' }] },
    'brief.md': '## The question\n\nWhy.\n',
    'out/audio/music-proposal.json': { spots: [{ from: 1, to: 2, mood: 'calm', candidates: [{ id: 'm1', in: 0 }, { id: 'm2', in: 3 }] }] },
    'out/audio/sfx-proposal.json': { stamp: 's', cues: [{ at: 4.5, beat: 2, moment: 'the lid falls', role: 'fail', why: 'w', candidates: [{ id: 's1' }] }] },
    'shorts/first/cut.json': { beats: [{ label: 'x' }] },
  })
  const ids = (step) => stepOptions(step, f).map((o) => o.id)
  assert.deepEqual(ids('hook'), ['a'])
  assert.deepEqual(ids('packaging'), ['title-1', 'title-2', 'thumbnail-1'])
  assert.deepEqual(ids('script'), ['open#1a', 'open#1b'])
  assert.deepEqual(ids('storyboard'), ['brief'])
  assert.deepEqual(ids('music'), ['spot-1:m1', 'spot-1:m2'])
  assert.deepEqual(ids('sfx'), ['cue-1:s1'])
  assert.deepEqual(ids('shorts'), ['first'])
  assert.ok(ids('style').includes('building-games'))
  // the pick is not part of what is judged
  const before = stepOptions('packaging', f).map((o) => o.of)
  f.put('packaging/candidates.json', { ...CANDS, pick: { title: 1, thumbnail: 1, words: 'w', date: '2026-12-09' } })
  assert.deepEqual(stepOptions('packaging', f).map((o) => o.of), before)
  assert.equal(hashOf({ a: 1, b: 2 }), hashOf({ b: 2, a: 1 }))
})

test('the idea step takes its options from the files the judge names', (t) => {
  const f = video(t)
  const a = f.put('ideas/a/idea.json', { slug: 'timer', title: 'A timer from a spec' })
  f.put('judge/idea.json', { step: 'idea', sources: [a], judge: { model: 'm', at: '2026-12-09T10:00:00Z' }, options: [{ id: 'timer', score: 7, verdict: 'keep', fails: [], notes: [], why: 'w' }] })
  assert.deepEqual(stepOptions('idea', f).map((o) => o.id), ['timer'])
  assert.deepEqual(stampJudgment({ root: f.root, config: f.config, step: 'idea' }).problems, [])
  assert.equal(f.status('idea').state, 'fresh')
})

test('the schema: a good judgment passes; a bad score, a rewrite with no old words, an unknown field fail', () => {
  const good = { step: 'packaging', stamp: '0123456789abcdef', judge: { model: 'm', at: 'now' }, options: [{ id: 'title-1', of: '0123456789abcdef', score: 7.5, verdict: 'keep', fails: [], notes: [{ id: 'TI51', why: 'w' }], why: 'w' }], best: [{ options: ['title-1'], score: 7, why: 'w' }] }
  assert.deepEqual(validate('judgment', good), [])
  const opt = (o) => ({ ...good, options: [{ ...good.options[0], ...o }] })
  assert.ok(validate('judgment', opt({ score: 11 })).length)
  assert.ok(validate('judgment', opt({ verdict: 'rewritten' })).some((p) => /rewrite/.test(p)))
  assert.deepEqual(validate('judgment', opt({ verdict: 'rewritten', rewrite: { from: 'old', why: 'TI2' } })), [])
  assert.ok(validate('judgment', opt({ verdict: 'maybe' })).length)
  assert.ok(validate('judgment', { ...good, extra: 1 }).length)
  assert.ok(validate('judgment', { ...good, best: [1, 2, 3, 4].map(() => good.best[0]) }).length)
})

test('missing, fresh, stale with the changed ids named, a new option, and an unstamped file', (t) => {
  const f = video(t, { 'packaging/candidates.json': CANDS })
  assert.equal(f.status('packaging').state, 'missing')
  assert.match(f.status('packaging').problems[0], /the packaging options are not judged: the yt:judge agent for the packaging step/)
  assert.deepEqual(f.judge('packaging').problems, [])
  assert.deepEqual([f.status('packaging').state, f.status('packaging').problems], ['fresh', []])
  f.put('packaging/candidates.json', { ...CANDS, titles: [CANDS.titles[0], { text: 'Two, better', angle: 'b', facts: [] }] })
  assert.equal(f.status('packaging').state, 'stale')
  assert.match(f.status('packaging').problems[0], /changed: title-2/)
  assert.equal(scoreText(f.status('packaging'), 'title-2'), '[6/10, changed since judged]')
  f.put('packaging/candidates.json', { ...CANDS, titles: [...CANDS.titles, { text: 'Three', angle: 'c', facts: [] }] })
  assert.match(f.status('packaging').problems[0], /not judged: title-3/)
  assert.equal(scoreText(f.status('packaging'), 'title-3'), '[not judged]')
  f.put('judge/packaging.json', { step: 'packaging', judge: { model: 'm', at: 'x' }, options: [] })
  assert.match(f.status('packaging').problems[0], /not stamped/)
  f.put('judge/packaging.json', '{')
  assert.equal(f.status('packaging').state, 'broken')
  f.put('judge/packaging.json', { step: 'hook', judge: { model: 'm', at: 'x' }, options: [] })
  assert.match(f.status('packaging').problems[0], /is for the hook step/)
})

test('a kept option with a YouTuber fail is a problem; a dropped one can never be picked; a pick on a stale set is refused', (t) => {
  const f = video(t, { 'packaging/candidates.json': CANDS })
  f.judge('packaging', (id) => (id === 'title-1' ? { fails: [{ id: 'TI2', why: 'w' }] } : {}))
  assert.match(f.status('packaging').problems[0], /title-1 fails a YouTuber rule \(TI2\) and is not dropped/)
  // the owner's pick keeps its fail, marked picked: the judgment stands and the fail waits in rules/<step>.json
  f.judge('packaging', (id) => (id === 'title-1' ? { verdict: 'picked', fails: [{ id: 'TI2', why: 'w' }] } : {}))
  assert.deepEqual(f.status('packaging').problems, [])
  assert.equal(scoreText(f.status('packaging'), 'title-1'), '[6/10, picked, fails wait for the owner]')
  f.judge('packaging', (id) => (id === 'title-1' ? { score: 1, verdict: 'dropped', fails: [{ id: 'TI2', why: 'w' }] } : {}), { best: [{ options: ['title-1', 'thumbnail-1'], score: 5, why: 'w' }] })
  const s = f.status('packaging')
  assert.match(s.problems[0], /a best combination names title-1, which is not a kept option/)
  assert.match(pickProblem(s, 'title-1'), /dropped by the judge \(TI2\)/)
  assert.equal(pickProblem(s, 'title-2'), null)
  assert.equal(scoreText(s, 'title-1'), '[1/10, dropped: TI2]')
  f.put('packaging/candidates.json', { ...CANDS, thumbnails: [{ ...CANDS.thumbnails[0], words: 'NEW' }] })
  assert.match(pickProblem(f.status('packaging'), 'title-2'), /not judged as they are now/)
  // a step with nothing written yet has nothing to judge
  assert.equal(pickProblem(video(t).status('hook'), 'a'), null)
})

test('fails hold strict YouTuber rules only: a YouTuber note or our-data rule there is named and blocks nothing else', (t) => {
  const f = video(t, { 'packaging/candidates.json': CANDS })
  const st = (fails) => {
    f.judge('packaging', (id) => (id === 'title-1' ? { fails } : {}))
    return judgmentStatus({ root: f.root, config: f.config, step: 'packaging', rulesDir: FIX }).problems
  }
  // in the fixture bank HK2 is a YouTuber note (grade C, other tier) and HK1 is strict (grade C, top)
  assert.deepEqual(st([{ id: 'HK2', why: 'w' }]), ['title-1 lists HK2 (YouTuber notes) under fails; only strict YouTuber rules go there, move it to notes'])
  assert.match(st([{ id: 'HK1', why: 'w' }])[0], /title-1 fails a YouTuber rule \(HK1\) and is not dropped/)
})

test('stamping refuses a judgment that misses an option or scores one that is not there', (t) => {
  const f = video(t, { 'packaging/candidates.json': CANDS })
  f.put('judge/packaging.json', { step: 'packaging', judge: { model: 'm', at: 'x' }, options: [{ id: 'title-9', score: 1, verdict: 'keep', fails: [], notes: [], why: 'w' }] })
  const r = stampJudgment({ root: f.root, config: f.config, step: 'packaging' })
  assert.ok(r.problems.some((p) => /title-1 has no score/.test(p)))
  assert.ok(r.problems.some((p) => /scores title-9, which is not an option/.test(p)))
  assert.match(stampJudgment({ root: f.root, config: f.config, step: 'build' }).problems[0], /no options/)
})

test('the step check: rules file missing, ids changed, older than its files, a fail, a waiver without the owner\'s words', (t) => {
  const f = video(t, { 'cut.json': { beats: [] } })
  const bank = loadBank(FIX)
  const steps = { cap: 6000, steps: { hook: ['hooks', 'thumbnails'], build: ['hooks'] }, flowStages: {} }
  const dir = mkdtempSync(join(tmpdir(), 'yt bank '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(FIX, dir, { recursive: true })
  writeFileSync(join(dir, 'steps.json'), JSON.stringify(steps))
  const ids = checklist(loadBank(dir), 'build', {}).lines.map((l) => l.split(' ')[0])
  assert.ok(ids.length && bank)
  const check = () => stepCheck({ root: f.root, config: f.config, step: 'build', rulesDir: dir }).problems
  assert.match(check()[0], /rules check missing for build/)
  f.put('rules/build.json', ids.map((id) => ({ id, verdict: 'pass', why: 'x' })), '2026-01-01T00:00:00Z')
  assert.match(check()[0], /rules check is stale for build: cut\.json changed after rules\/build\.json/)
  f.put('rules/build.json', ids.map((id) => ({ id, verdict: 'pass', why: 'x' })))
  assert.deepEqual(check(), [])
  f.put('rules/build.json', ids.slice(1).map((id) => ({ id, verdict: 'pass', why: 'x' })))
  assert.match(check()[0], /stale for build \(1 ids changed\)/)
  f.put('rules/build.json', ids.map((id, k) => ({ id, verdict: k ? 'pass' : 'fail', why: 'x' })))
  assert.match(check()[0], /1 YouTuber rules failed for build/)
  f.put('rules/build.json', ids.map((id, k) => ({ id, verdict: k ? 'pass' : 'waived', why: 'owner said ok' })))
  assert.match(check()[0], /waived for build without the owner's words in quotes/)
  f.put('rules/build.json', ids.map((id, k) => ({ id, verdict: k ? 'pass' : 'waived', why: 'owner, 2026-12-09: "ok for now"' })))
  assert.deepEqual(check(), [])
  // a YouTuber note is on the list and needs its entry, but its fail is a note and never blocks
  const notes = checklist(loadBank(dir), 'build', {}).noteLines.map((l) => l.split(' ')[0])
  assert.ok(notes.length, 'the fixture has a YouTuber note on build')
  f.put('rules/build.json', ids.map((id) => ({ id, verdict: notes.includes(id) ? 'fail' : 'pass', why: 'x' })))
  assert.deepEqual(check(), [])
  f.put('rules/build.json', ids.filter((id) => !notes.includes(id)).map((id) => ({ id, verdict: 'pass', why: 'x' })))
  assert.match(check()[0], /stale for build \(1 ids changed\)/)
  assert.equal(hasOwnerWords('owner: “fine”'), true)
  assert.equal(hasOwnerWords('fine'), false)
})

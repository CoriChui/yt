// The judge's scores against the options as they are now: what an option is in each step, the schema, stale and fresh,
// picks, and the step check that yt flow end and accept hold to.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { validate } from '../../core/lib/validate.mjs'
import { groupOf, loadBank } from '../lib/bank.mjs'
import { glanceStamp, thumbnailImages } from '../../packaging/lib/glance.mjs'
import { checklist } from '../lib/checklist.mjs'
import { judgmentLines, judgmentStatus, pickProblem, scoreText, stampJudgment } from '../lib/judgment.mjs'
import { OPTION_STEPS, hashOf, readOptionsFile, stepOptions } from '../lib/options.mjs'
import { addWaiver, lineageOf, removeWaiver } from '../lib/waivers.mjs'
import { hasOwnerWords, stepCheck } from '../lib/step-check.mjs'

const RULES = join(dirname(fileURLToPath(import.meta.url)), '..', 'rules.mjs')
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
  f.put('judge/packaging.json', { step: 'packaging', judge: { model: 'm', at: 'x' }, options: [{ id: 'title-1', score: 5, verdict: 'keep', fails: [], notes: [], why: 'w' }] })
  assert.match(f.status('packaging').problems[0], /not stamped/)
  f.put('judge/packaging.json', '{')
  assert.equal(f.status('packaging').state, 'broken')
  f.put('judge/packaging.json', { step: 'hook', judge: { model: 'm', at: 'x' }, options: [{ id: 'x-1', score: 5, verdict: 'keep', fails: [], notes: [], why: 'w' }] })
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

// The first-glance test: a thumbnail with an image is judged on the glance strip (yt packaging glance), never on its idea text.
const SKETCH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'packaging', 'test', 'fixtures', 'glance', 'sketch.png')
const SHOWN = { ...CANDS, thumbnails: [{ ...CANDS.thumbnails[0], sketch: 'packaging/sketches/one.png' }] }
const SEEN = { glance: { seen: 'a red timer and the word RANG', feeling: 'it went off, what now', verdict: 'pass' } }

/** A video whose one thumbnail has a sketch, with a glance written as yt packaging glance writes it (glance: false for none). */
function shown(t, { glance = true } = {}) {
  const f = video(t, { 'packaging/candidates.json': SHOWN })
  mkdirSync(join(f.root, 'packaging', 'sketches'), { recursive: true })
  cpSync(SKETCH, join(f.root, 'packaging', 'sketches', 'one.png'))
  f.glance = () => {
    const images = thumbnailImages(f.root, SHOWN)
    f.put('packaging/glance.png', 'png')
    f.put('packaging/glance.json', { version: 1, at: 'now', stamp: glanceStamp(images), sizes: [], thumbnails: images.map((i) => ({ id: i.id, source: i.rel, from: i.from, hash: i.hash })), competitors: { from: null, ids: [] } })
  }
  if (glance) f.glance()
  return f
}

test('a thumbnail with an image: no glance is named before the judge, and --stamp refuses until there is one', (t) => {
  const f = shown(t, { glance: false })
  const s = f.status('packaging')
  assert.equal(s.state, 'missing')
  assert.match(s.problems[0], /no packaging\/glance.json for the thumbnail images \(thumbnail-1\): run yt packaging glance/)
  assert.match(s.how, /^yt packaging glance, then the yt:judge agent/)
  const r = f.judge('packaging', (id) => (id.startsWith('thumbnail') ? SEEN : {}))
  assert.match(r.problems[0], /^not stamped: no packaging\/glance.json/)
})

test('a fresh glance and an answer per thumbnail pass; a changed image or a newer glance makes the judgment stale', (t) => {
  const f = shown(t)
  assert.deepEqual(f.judge('packaging', (id) => (id.startsWith('thumbnail') ? SEEN : {})).problems, [])
  assert.deepEqual([f.status('packaging').state, f.status('packaging').problems], ['fresh', []])
  assert.equal(JSON.parse(readFileSync(join(f.root, 'judge', 'packaging.json'), 'utf8')).glance.length, 16)
  // the sketch changes after the glance: stale, and the flow is told to run the glance first
  appendFileSync(join(f.root, 'packaging', 'sketches', 'one.png'), 'x')
  let s = f.status('packaging')
  assert.equal(s.state, 'stale')
  assert.match(s.problems[0], /the thumbnail images changed after the glance \(thumbnail-1\)/)
  assert.match(s.how, /^yt packaging glance/)
  // a new glance, but the judgment was stamped on the old one
  f.glance()
  s = f.status('packaging')
  assert.equal(s.state, 'stale')
  assert.match(s.problems[0], /the judgment was not made on the glance as it is now/)
  // the step check (yt flow end and accept) holds the same problem
  assert.ok(stepCheck({ root: f.root, config: f.config, step: 'packaging' }).problems.some((p) => /not made on the glance/.test(p)))
})

test('a thumbnail with an image needs its first-glance answer; nothing seen cannot pass; a fail lists TH90', (t) => {
  const f = shown(t)
  f.judge('packaging')
  assert.match(f.status('packaging').problems.join('\n'), /thumbnail-1 has no first-glance answer \(glance: seen, feeling, verdict\) although it has an image \(packaging\/sketches\/one.png\)/)
  f.judge('packaging', (id) => (id.startsWith('thumbnail') ? { glance: { seen: 'nothing, green specks', feeling: 'none', verdict: 'pass' } } : {}))
  assert.match(f.status('packaging').problems.join('\n'), /thumbnail-1 passes the first glance with "nothing, green specks" seen; nothing readable or no single focus fails TH90/)
  f.judge('packaging', (id) => (id.startsWith('thumbnail') ? { glance: { seen: 'specks', feeling: 'none', verdict: 'fail' } } : {}))
  assert.match(f.status('packaging').problems.join('\n'), /thumbnail-1 fails the first glance but does not list TH90 under fails/)
  // listed and dropped: the judgment is clean
  f.judge('packaging', (id) => (id.startsWith('thumbnail') ? { glance: { seen: 'specks', feeling: 'none', verdict: 'fail' }, fails: [{ id: 'TH90', why: 'nothing reads at 168x94' }], verdict: 'dropped', score: 2 } : {}))
  assert.deepEqual(f.status('packaging').problems, [])
  assert.equal(validate('judgment', { step: 'packaging', judge: { model: 'm', at: 'x' }, options: [{ id: 'thumbnail-1', score: 2, verdict: 'keep', fails: [], notes: [], why: 'w', glance: { seen: 'x', verdict: 'maybe' } }] }).length > 0, true)
})

test('image rules may not be na while a thumbnail has an image; final-design rules may; with no image all may', (t) => {
  const f = shown(t)
  f.judge('packaging', (id) => (id.startsWith('thumbnail') ? SEEN : {}))
  f.put('rules/packaging.json', [{ id: 'TH29', verdict: 'na', why: 'needs the designed thumbnail' }, { id: 'R12', verdict: 'na', why: 'needs the designed thumbnail' }, { id: 'TH48', verdict: 'na', why: 'the font comes with the final design' }, { id: 'TI2', verdict: 'na', why: 'x' }])
  const p = f.status('packaging').problems
  assert.equal(p.length, 1, p.join('\n'))
  // R12 is the old id of TH33, resolved through the aliases
  assert.match(p[0], /rules\/packaging.json marks TH29, R12 na, but thumbnail-1 has an image \(packaging\/glance.png\): judge them on the picture/)
  assert.match(p[0], /TH42, TH48/)
  const bare = video(t, { 'packaging/candidates.json': CANDS })
  bare.judge('packaging')
  bare.put('rules/packaging.json', [{ id: 'TH29', verdict: 'na', why: 'no frame yet, planned moment' }])
  assert.deepEqual(bare.status('packaging').problems, [])
})

test('the bank: TH90 is a strict picture rule from the glance sources; the image rules are marked', () => {
  const bank = loadBank()
  const p = bank.principles.get('TH90')
  assert.equal(p.image, 'picture')
  assert.equal(groupOf(bank, p), 'creator')
  for (const id of ['TH4', 'TH16', 'TH29', 'TH33']) assert.ok(p.related.includes(id), id)
  for (const id of ['TH29', 'TH30', 'TH31', 'TH32', 'TH33', 'TH34', 'TH36', 'TH39', 'TH41', 'TH89', 'SB15']) assert.equal(bank.principles.get(id).image, 'picture', id)
  for (const id of ['TH42', 'TH48']) assert.equal(bank.principles.get(id).image, 'final', id)
  assert.ok(checklist(bank, 'packaging', { format: 'build', cap: Infinity }).lines.some((l) => l.startsWith('TH90 ')))
})

test('a part of the packaging step: the thumbnails stand on their own scores and rules, the titles on theirs', (t) => {
  const f = video(t, { 'packaging/candidates.json': { ...CANDS, titles: [] } })
  assert.deepEqual(f.judge('packaging').problems, [])
  assert.equal(f.status('packaging:thumbnail').state, 'fresh')
  assert.equal(f.status('packaging:title').state, 'none', 'no titles yet')
  f.put('packaging/candidates.json', CANDS)
  // new titles after the thumbnail pick: the whole step and its title part are stale, the thumbnail part is not
  assert.equal(f.status('packaging').state, 'stale')
  assert.equal(f.status('packaging:thumbnail').state, 'fresh')
  const title = f.status('packaging:title')
  assert.equal(title.state, 'stale')
  assert.match(title.problems[0], /the packaging options changed after judging \(not judged: title-1, title-2\): the yt:judge agent for the packaging step/)
  assert.deepEqual(title.options.map((o) => o.id), ['title-1', 'title-2'])
  assert.deepEqual(f.judge('packaging').problems, [])
  assert.equal(f.status('packaging:title').state, 'fresh')
  // a strict title rule failed in rules/packaging.json holds the title back, not the thumbnail
  const bank = loadBank()
  const ids = checklist(bank, 'packaging', { format: 'build', cap: Infinity }).lines.map((l) => l.split(' ')[0])
  const strictTitle = ids.find((id) => bank.principles.get(id)?.concept === 'titles' && groupOf(bank, bank.principles.get(id)) === 'creator')
  f.put('rules/packaging.json', ids.map((id) => ({ id, verdict: id === strictTitle ? 'fail' : 'pass', why: 'x' })))
  const check = (step) => stepCheck({ root: f.root, config: f.config, step }).problems.filter((p) => /YouTuber rules failed/.test(p))
  assert.equal(check('packaging:title').length, 1)
  assert.deepEqual(check('packaging:thumbnail'), [])
  assert.equal(check('packaging').length, 1)
})

// ---- options drafted outside the step's own files, and waivers that follow an option's lineage ----

test('an options file is judged and stamped as its own set, apart from the step\'s own judgment', (t) => {
  const f = video(t, { 'packaging/candidates.json': CANDS })
  const drafts = [{ id: 'n1', text: '1,112 rooms in one prompt' }, { id: 'n2', text: 'Two numbers', derivedFrom: 'n1' }]
  f.put('packaging/dog-number/drafts.json', drafts)
  const { options, problems } = readOptionsFile(join(f.root, 'packaging/dog-number/drafts.json'))
  assert.deepEqual(problems, [])
  const st = () => judgmentStatus({ root: f.root, config: f.config, step: 'packaging', set: 'dog-number', optionList: options })
  assert.equal(st().state, 'missing')
  assert.match(st().problems[0], /packaging dog-number options are not judged.*--set dog-number --options <file> --stamp/)
  f.put('judge/packaging-dog-number.json', { step: 'packaging', judge: { model: 'm', at: 'x' }, options: options.map((o) => ({ id: o.id, score: 5, verdict: 'keep', fails: [], notes: [], why: 'ok' })) })
  assert.deepEqual(stampJudgment({ root: f.root, config: f.config, step: 'packaging', set: 'dog-number', optionList: options }).problems, [])
  assert.equal(st().state, 'fresh')
  assert.equal(JSON.parse(readFileSync(join(f.root, 'judge/packaging-dog-number.json'), 'utf8')).set, 'dog-number')
  assert.equal(f.status('packaging').state, 'missing', 'the step\'s own judgment is untouched')
  // an edited draft makes the set stale
  const edited = options.map((o) => (o.id === 'n2' ? { ...o, of: 'ffffffffffffffff' } : o))
  assert.match(judgmentStatus({ root: f.root, config: f.config, step: 'packaging', set: 'dog-number', optionList: edited }).problems[0], /changed: n2/)
})

test('an options file with no id, a repeat or nothing to judge is named', (t) => {
  const f = video(t, { 'd.json': [{ text: 'x' }, { id: 'a', text: 'y' }, { id: 'a', text: 'z' }, { id: 'b' }] })
  const { options, problems } = readOptionsFile(join(f.root, 'd.json'))
  assert.deepEqual(options.map((o) => o.id), ['a'])
  assert.equal(problems.length, 3)
  assert.match(readOptionsFile(join(f.root, 'nope.json')).problems[0], /not a JSON list/)
})

test('a waiver on an option holds for the options derived from it, and the judgment says so', (t) => {
  const f = video(t, { 'packaging/candidates.json': { ...CANDS, titles: [CANDS.titles[0], { ...CANDS.titles[1], derivedFrom: 'title-1' }] } })
  const fail2 = (id) => (id === 'title-1' || id === 'title-2' ? { fails: [{ id: 'TI2', why: 'w' }] } : {})
  f.judge('packaging', fail2)
  assert.equal(f.status('packaging').problems.filter((p) => /fails a YouTuber rule/.test(p)).length, 2)
  addWaiver(f.root, { step: 'packaging', option: 'title-1', rule: 'TI2', quote: 'ship it anyway', now: new Date(2026, 11, 12) })
  const st = f.status('packaging')
  assert.deepEqual(st.problems, [])
  assert.equal(scoreText(st, 'title-1'), '[6/10, waived: TI2]')
  assert.equal(scoreText(st, 'title-2'), '[6/10, waived: TI2]')
  const lines = judgmentLines(st).join('\n')
  assert.match(lines, /fails TI2: w \(waived on 2026-12-12 by "ship it anyway"\)/)
  assert.match(lines, /fails TI2: w \(waived on 2026-12-12 by "ship it anyway", given on title-1\)/)
  // another rule is not waived, and taking the waiver back brings the problem back
  assert.equal(removeWaiver(f.root, { step: 'packaging', option: 'title-1', rule: 'TI2' }), true)
  assert.equal(f.status('packaging').problems.length, 2)
  assert.throws(() => addWaiver(f.root, { step: 'packaging', option: 'title-1', rule: 'TI2', quote: ' ' }), /owner's words/)
})

test('lineage stops at a loop and a missing parent', () => {
  assert.deepEqual(lineageOf([{ id: 'a', derivedFrom: 'b' }, { id: 'b', derivedFrom: 'a' }], 'a'), ['a', 'b'])
  assert.deepEqual(lineageOf([{ id: 'a', derivedFrom: 'zzz' }], 'a'), ['a', 'zzz'])
})

test('the CLI: --options stamps and reads a set, waive and waivers work', (t) => {
  const f = video(t, { 'drafts.json': { options: [{ id: 'n1', text: 'one' }] } })
  const run = (...a) => spawnSync(process.execPath, [RULES, ...a], { cwd: f.root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: f.root } })
  f.put('judge/packaging-drafts.json', { step: 'packaging', judge: { model: 'm', at: 'x' }, options: [{ id: 'n1', score: 7, verdict: 'keep', fails: [], notes: [], why: 'ok' }] })
  let r = run('judgment', 'packaging', '--options', join(f.root, 'drafts.json'), '--stamp')
  assert.match(r.stdout, /stamped judge\/packaging-drafts\.json/)
  assert.match(r.stdout, /n1  \[7\/10\]/)
  r = run('waive', 'packaging', 'n1', 'TI2', '--quote', 'fine by me')
  assert.equal(r.status, 0, r.stderr)
  assert.match(run('waivers').stdout, /packaging n1 TI2  \d{4}-\d\d-\d\d  "fine by me"/)
  assert.equal(run('waive', 'packaging', 'n1', 'TI2').status, 2)
  assert.equal(run('judgment', 'packaging', '--set', 'x').status, 2)
})

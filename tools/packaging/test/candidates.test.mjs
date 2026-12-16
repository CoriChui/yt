// The candidates check: 3 thumbnail ideas first, then 10 titles, written and checked before recording. Pure: refs are built by hand.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { candidatesPreflight } from '../lib/candidates-run.mjs'
import { checkCandidates, finalCandidateCheck, sameShare } from '../lib/candidates.mjs'
import { foldTerms } from '../lib/fold.mjs'

const { config } = loadConfig(null)
const refsBefore = { evidenceRefs: new Set(['sample']), outlierIds: new Set(['sample01']), momentIds: null }
const refsAfter = { ...refsBefore, momentIds: new Set(['m-ring']) }
const run = (doc, over = {}) => checkCandidates(doc, { config, local: {}, privacy: [], refs: refsBefore, mode: 'before', ...over })

const TITLES = [
  'I gave an agent one page and walked away', 'The timer rang and nobody pressed anything', 'Two robots race to build a clock',
  'Why does the kettle sing at noon', 'A tiny spec, a huge mess', 'Seven minutes to a working alarm',
  'The cheat that nobody saw coming', 'Can a page of words become a bell', 'Robots argue over a doorbell',
  'My clock lied to me on camera',
]
const good = () => ({
  titles: TITLES.map((text, i) => ({ text, angle: ['result', 'stake', 'versus', 'question', 'number'][i % 5], facts: i === 0 ? ['evidence:sample'] : [] })),
  thumbnails: [
    { idea: 'a timer at zero, ringing', moment: 'planned:the ring', words: 'IT RANG' },
    { idea: 'two robots at one desk', moment: 'planned:both at the desk', words: '' },
    { idea: 'a red cross over a clock', moment: 'planned:the failed run', words: 'WRONG' },
  ],
  pick: null,
})
const withTitle = (n, text, rest = {}) => { const d = good(); d.titles[n - 1] = { ...d.titles[n - 1], text, ...rest }; return d }

test('a good set passes with no problems', () => {
  const r = run(good())
  assert.deepEqual(r.problems, [])
  assert.equal(r.stale.titles.size, 0)
})

test('fewer than 10 titles or 3 thumbnails fails with the count', () => {
  const few = good(); few.titles.pop()
  assert.ok(run(few).problems.some(p => /10 titles, has 9/.test(p)), run(few).problems.join('\n'))
  const two = good(); two.thumbnails.pop()
  assert.ok(run(two).problems.some(p => /3 thumbnail ideas, has 2/.test(p)))
})

test('the thumbnail comes first: no titles yet and a thumbnail pick alone pass; a title pick with no titles fails', () => {
  const d = { ...good(), titles: [], pick: { thumbnail: 2, words: 'the robots', date: '2026-12-09' } }
  assert.deepEqual(run(d).problems, [])
  assert.deepEqual(run({ ...d, pick: null }).problems, [])
  assert.ok(run({ ...d, pick: { ...d.pick, title: 1 } }).problems.some(p => /a title is picked but there are no titles/.test(p)))
  assert.ok(run({ ...d, pick: { words: 'x', date: '2026-12-09' } }).problems.length > 0, 'a pick names a thumbnail or a title')
})

test('11 titles pass: a title may be added later', () => {
  const d = good(); d.titles.push({ text: 'An eleventh and different idea', angle: 'number', facts: [] })
  assert.deepEqual(run(d).problems, [])
})

test('a title over the limit, with an em-dash or a stock phrase fails, naming the title number; a model name passes', () => {
  const long = run(withTitle(4, 'x'.repeat(61))).problems
  assert.ok(long.some(p => /title 4/.test(p) && /61 characters/.test(p)), long.join('\n'))
  assert.ok(run(withTitle(5, 'A tiny spec \u2014 a huge mess')).problems.some(p => /title 5/.test(p) && /em-dash/.test(p)))
  assert.ok(run(withTitle(6, 'Let us dive into a working alarm')).problems.some(p => /title 6/.test(p) && /stock phrase/.test(p)))
  assert.ok(!run(withTitle(7, 'GPT builds a bell in seven minutes')).problems.some(p => /title 7/.test(p)))
})

test("a fact ref that points at nothing fails through the hook's own check", () => {
  const p = run(withTitle(2, TITLES[1], { facts: ['o:nope'] })).problems
  assert.ok(p.some(m => /title 2/.test(m) && /is not in/.test(m)), p.join('\n'))
})

test('two titles sharing 70% of their words fail, naming the pair', () => {
  const p = run(withTitle(2, 'I gave an agent one page and walked off')).problems
  assert.ok(p.some(m => /titles 1 and 2/.test(m) && /\d+% of their words/.test(m)), p.join('\n'))
})

test('titles differing only by case and punctuation are the same title', () => {
  const same = run(withTitle(8, 'the cheat that NOBODY saw coming.')).problems
  assert.ok(same.some(m => /titles 7 and 8/.test(m)), same.join('\n'))
})

test('titles of one word that matters are never compared', () => {
  assert.equal(sameShare(foldTerms('Robots', config.packaging.candidates.genericWords), foldTerms('Robots!', config.packaging.candidates.genericWords)), 0)
  const d = withTitle(1, 'Robots'); d.titles[1].text = 'Robots win'; d.titles[1].facts = []
  assert.deepEqual(run(d).problems.filter(p => /titles 1 and 2/.test(p)), [])
})

test('a thumbnail moment must be planned: or moment:', () => {
  const d = good(); d.thumbnails[0].moment = 'o:sample01'
  assert.ok(run(d).problems.some(p => /thumbnail 1/.test(p) && /planned: or moment:/.test(p)))
})

test('thumbnail words over 5 fail', () => {
  const d = good(); d.thumbnails[1].words = 'ONE TWO THREE FOUR FIVE SIX'
  assert.ok(run(d).problems.some(p => /thumbnail 2/.test(p) && /6 words/.test(p)))
})

test('two thumbnails with the same idea and moment are the same idea twice', () => {
  const d = good(); d.thumbnails[1] = { ...d.thumbnails[0], words: 'OTHER' }
  assert.ok(run(d).problems.some(p => /thumbnails 1 and 2/.test(p) && /same idea twice/.test(p)))
})

test('after recording a planned: ref marks its candidate stale, kept and not a problem', () => {
  const d = good(); d.titles[2].facts = ['planned:the race']; d.titles[3].facts = ['moment:m-ring']; d.thumbnails[0].moment = 'moment:m-ring'
  const r = run(d, { refs: refsAfter, mode: 'after' })
  assert.deepEqual(r.problems, [])
  assert.deepEqual([...r.stale.titles], [3])
  assert.deepEqual([...r.stale.thumbnails].sort(), [2, 3])
})

test('a pick with index 0, past the end, without words or with a bad date fails', () => {
  const pick = o => run({ ...good(), pick: { title: 1, thumbnail: 1, words: 'the first one', date: '2026-11-16', ...o } }).problems
  assert.deepEqual(pick({}), [])
  assert.ok(pick({ title: 0 }).length > 0)
  assert.ok(pick({ title: 11 }).some(p => /pick/.test(p) && /title 11/.test(p)))
  assert.ok(pick({ thumbnail: 4 }).some(p => /pick/.test(p) && /thumbnail 4/.test(p)))
  assert.ok(pick({ words: ' ' }).some(p => /pick/.test(p) && /words/.test(p)))
  assert.ok(pick({ date: '2026-13-45' }).some(p => /pick/.test(p) && /date/.test(p)))
})

test('a pick on a stale title or thumbnail fails and says to ask the owner again', () => {
  const d = good(); d.titles[0].facts = ['planned:x']; d.thumbnails[1].moment = 'planned:y'
  const pickOf = (title, thumbnail) => run({ ...d, pick: { title, thumbnail, words: 'this one', date: '2026-11-16' } }, { refs: refsAfter, mode: 'after' }).problems
  assert.ok(pickOf(1, 1).some(p => /pick/.test(p) && /stale/.test(p) && /ask the owner again/.test(p)))
  assert.ok(pickOf(2, 2).some(p => /pick/.test(p) && /thumbnail 2/.test(p) && /stale/.test(p)))
})

test('a doc that fails the schema returns the schema messages', () => {
  const r = run({ titles: [{ angle: 'x', facts: [] }], thumbnails: [], pick: null })
  assert.ok(r.problems.length > 0 && r.problems.every(p => p.startsWith('packaging/candidates.json:')), r.problems.join('\n'))
})

const upload = (title, thumbnailText = 'IT RANG') => ({ title, thumbnailText })
const final = (o) => finalCandidateCheck({ doc: good(), stale: { titles: new Set(), thumbnails: new Set() }, required: true, ...o })

test('the final title must be one of the candidate titles', () => {
  assert.deepEqual(final({ upload: upload(TITLES[3]) }).problems, [])
  const r = final({ upload: upload('A brand new title nobody listed') })
  assert.equal(r.problems.length, 1)
  assert.equal(r.problems[0].where, 'title')
  assert.match(r.problems[0].message, /not one of the candidate titles.*packaging\/candidates.json/)
})

test('a title that differs only by curly quotes, spacing or case still counts', () => {
  const d = good(); d.titles[0].text = 'I said "hello" to the agent\'s timer'
  const typed = '  I said \u201chello\u201d to the AGENT\u2019s   timer '
  assert.deepEqual(final({ doc: d, upload: upload(typed) }).problems, [])
})

test('a stale candidate title fails at the final check', () => {
  const r = final({ upload: upload(TITLES[2]), stale: { titles: new Set([3]), thumbnails: new Set() } })
  assert.ok(r.problems.some(p => p.where === 'title' && /stale/.test(p.message)), JSON.stringify(r.problems))
})

test("thumbnail text that is none of the candidates' words is a warning, not a problem", () => {
  const r = final({ upload: upload(TITLES[0], 'SOMETHING ELSE') })
  assert.deepEqual(r.problems, [])
  assert.ok(r.warnings.some(w => /thumbnail text/.test(w) && /candidates/.test(w)), r.warnings.join('\n'))
  assert.deepEqual(final({ upload: upload(TITLES[0], 'it rang') }).warnings, [])
})

test('an old folder without candidates.json gets a warning, a new one a problem', () => {
  const old = final({ doc: null, required: false, upload: upload(TITLES[0]) })
  assert.deepEqual(old.problems, [])
  assert.equal(old.warnings.length, 1)
  assert.match(old.warnings[0], /before candidates/)
  const fresh = final({ doc: null, required: true, upload: upload(TITLES[0]) })
  assert.equal(fresh.problems.length, 1)
  assert.match(fresh.problems[0].message, /no packaging\/candidates.json.*\/yt:candidates/)
})

test('problems in the set fail a new folder and only warn in an old one', () => {
  const set = ['title 2: empty']
  assert.ok(final({ upload: upload(TITLES[0]), problems: set }).problems.some(p => /title 2: empty/.test(p.message)))
  const old = final({ required: false, upload: upload(TITLES[0]), problems: set })
  assert.deepEqual(old.problems, [])
  assert.ok(old.warnings.some(w => /title 2: empty/.test(w)))
})

test('candidatesPreflight: required and missing, problem, no pick fail; old folders warn', () => {
  const run = o => ({ missing: false, required: true, doc: good(), problems: [], ...o })
  const picked = { ...good(), pick: { title: 1, thumbnail: 1, words: 'this one', date: '2026-11-16' } }
  assert.deepEqual(candidatesPreflight(run({ doc: picked })), { ok: true, warn: false, detail: '' })
  const missing = candidatesPreflight(run({ missing: true, doc: null }))
  assert.equal(missing.ok, false)
  assert.match(missing.detail, /no packaging\/candidates.json.*\/yt:candidates/)
  const bad = candidatesPreflight(run({ doc: picked, problems: ['title 2: empty'] }))
  assert.equal(bad.ok, false)
  assert.match(bad.detail, /title 2: empty/)
  const nopick = candidatesPreflight(run({}))
  assert.equal(nopick.ok, false)
  assert.match(nopick.detail, /no pick: the owner picks a thumbnail, then a title \(\/yt:candidates\)/)
  // the thumbnail is picked first; a recording still wants the title too
  const thumbOnly = candidatesPreflight(run({ doc: { ...good(), titles: [], pick: { thumbnail: 1, words: 'that one', date: '2026-12-09' } } }))
  assert.deepEqual([thumbOnly.ok, thumbOnly.detail], [false, 'no titles yet: /yt:candidates writes them after the thumbnail pick'])
  const noTitle = candidatesPreflight(run({ doc: { ...good(), pick: { thumbnail: 1, words: 'that one', date: '2026-12-09' } } }))
  assert.match(noTitle.detail, /no title pick/)
  for (const o of [{ missing: true, doc: null }, { doc: picked, problems: ['title 2: empty'] }, {}]) {
    const old = candidatesPreflight(run({ required: false, ...o }))
    assert.deepEqual([old.ok, old.warn], [true, true])
    assert.ok(old.detail)
  }
})

test('a hand-edited candidates.json of the wrong shape is reported, never a crash', () => {
  for (const doc of [{}, { titles: 'x' }, { titles: [], thumbnails: null, pick: null }, { titles: [null], thumbnails: [null] }]) {
    const set = ['titles must be a list']
    const fresh = final({ doc, upload: upload(TITLES[0]), problems: set })
    assert.ok(fresh.problems.some(p => /titles must be a list/.test(p.message)), JSON.stringify(fresh.problems))
    const old = final({ doc, required: false, upload: upload(TITLES[0]), problems: set })
    assert.deepEqual(old.problems, [])
    assert.ok(old.warnings.some(w => /titles must be a list/.test(w)))
  }
})

test('an unreadable candidates.json says why, not that it is missing', () => {
  const why = ['packaging/candidates.json is not valid JSON (Unexpected token)']
  const fresh = final({ doc: null, upload: upload(TITLES[0]), problems: why })
  assert.ok(fresh.problems.some(p => /not valid JSON/.test(p.message)), JSON.stringify(fresh.problems))
  assert.ok(!fresh.problems.some(p => /^no packaging/.test(p.message)))
  const old = final({ doc: null, required: false, upload: upload(TITLES[0]), problems: why })
  assert.deepEqual(old.problems, [])
  assert.ok(old.warnings.some(w => /not valid JSON/.test(w)) && !old.warnings.some(w => /before candidates/.test(w)))
})

test('the picked thumbnail repeating the picked title is a warning, never a problem', () => {
  const d = good()
  d.thumbnails[0].words = 'ONE PAGE'
  d.pick = { title: 1, thumbnail: 1, words: 'ONE PAGE', date: '2026-11-16' }
  const r = run(d)
  assert.deepEqual(r.problems, [])
  assert.equal(r.warnings.length, 1)
  assert.match(r.warnings[0], /thumbnail 1 .*title 1.*R10/)
  assert.deepEqual(run(good()).warnings, [])
})

test('a shouting or exclaiming title is a warning naming the title, never a problem', () => {
  const r = run(withTitle(3, 'Two robots race to build a CLOCK!'))
  assert.deepEqual(r.problems, [])
  assert.equal(r.warnings.filter(w => /^title 3: .*R123/.test(w)).length, 2)
})

test('candidatesPreflight: an unjudged or stale set only warns, so a video picked before the judge still records', () => {
  const picked = { ...good(), pick: { title: 1, thumbnail: 1, words: 'this one', date: '2026-11-16' } }
  const r = candidatesPreflight({ missing: false, required: true, doc: picked, problems: [], judged: { problems: ['the packaging options are not judged: the yt:judge agent'], warnings: [] } })
  assert.equal(r.ok, true)
  assert.equal(r.warn, true)
  assert.match(r.detail, /not judged.*yt packaging candidates/)
})

test('a title fact may cite refs:, a thumbnail moment may not', () => {
  const refs = { ...refsBefore, refsLines: new Set(['refs:title_time_frame']), refsVideos: new Set() }
  const ok = withTitle(2, TITLES[1], { facts: ['refs:title_time_frame'] })
  assert.deepEqual(run(ok, { refs }).problems, [])
  const missing = run(ok).problems
  assert.ok(missing.some(p => /title 2/.test(p) && /refs\/report\.json/.test(p)))
  const thumb = good()
  thumb.thumbnails[0].moment = 'refs:x'
  assert.ok(run(thumb, { refs }).problems.some(p => /thumbnail 1/.test(p) && /planned: or moment:/.test(p)))
})

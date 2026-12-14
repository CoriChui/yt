import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

import { DEFAULT_CAP, flowOf } from '../lib/config.mjs'
import { beatsSource } from '../lib/inputs.mjs'
import { blankSections, flowStages, nextStep } from '../lib/stages.mjs'
import { ensureBaseline } from '../lib/state.mjs'
import { fixture, folder } from './lib/folder.mjs'
import { stampJudgment } from '../../rules/lib/judgment.mjs'
import { RULES_DIR } from '../../rules/lib/bank.mjs'
import { stepOptions } from '../../rules/lib/options.mjs'
import { glanceStamp, thumbnailImages } from '../../packaging/lib/glance.mjs'

/** The judge's scores for every option of a step in the folder, stamped. over(id) changes one entry. */
function judge(f, step, over = () => ({})) {
  const options = stepOptions(step, { root: f.root, config: f.config }).map((o) => ({ id: o.id, score: 7, verdict: 'keep', fails: [], notes: [], why: 'fine', ...over(o.id) }))
  f.put(`judge/${step}.json`, { step, judge: { model: 'm', at: '2026-12-09T10:00:00.000Z' }, options })
  const r = stampJudgment({ root: f.root, config: f.config, step })
  assert.deepEqual(r.problems, [])
}

/** The judge for the script step, when the draft has versions to judge (spoken-pass tests, after the judge came in). */
function judgeLines(f) {
  if (stepOptions('script', { root: f.root, config: f.config }).length) judge(f, 'script')
}

const TEMPLATE = readFileSync(new URL('../../../templates/project/brief.md', import.meta.url), 'utf8')
const BRIEF = TEMPLATE.split(/^## /m).slice(1).map((p) => `## ${p.split('\n')[0]}\n\nWritten.\n`).join('\n')
const CUT = { beats: [{ scene: 'A', label: 'one', placeholder: 4, note: 'n1' }, { scene: 'A', label: 'two', placeholder: 4, note: 'n2' }] }
const PICK = { id: 'a', family: 'result-show', sentence: 's', words: 'a', at: '2026-11-20T10:00:00.000Z' }
const CANDS = { candidates: [{ id: 'a', sentence: 's', facts: [{ text: 'f', ref: 'planned:x' }] }] }
const states = (list) => Object.fromEntries(list.map((s) => [s.id, s.state]))

test('flow is off without the key, and its caps have defaults', () => {
  assert.equal(flowOf({}), null)
  assert.equal(flowOf({ flow: null }), null)
  assert.equal(flowOf({ flow: [] }), null)
  assert.deepEqual(flowOf({ flow: {} }), { beats: null, drive: false, cap: DEFAULT_CAP })
  assert.deepEqual(flowOf({ flow: { beats: 'b.json', drive: true, cap: { between: 5 } } }), { beats: 'b.json', drive: true, cap: { between: 5, video: DEFAULT_CAP.video } })
  assert.equal(flowStages({ root: '/nope', config: {} }), null)
})

test('ep2: the next step is the brief, the brief draft does not count, and the voice mode is the owner\'s', (t) => {
  const f = fixture(t, 'ep2')
  const s = f.stages()
  assert.deepEqual(states(s), {
    start: 'done', thumbnail: 'done', title: 'done', hook: 'done', brief: 'missing', data: 'missing', style: 'missing', draft: 'owner', lines: 'owner', record: 'owner',
    moments: 'missing', cut: 'missing', storyboard: 'missing', voice: 'owner', sound: 'missing', build: 'missing', readings: 'owner',
  })
  assert.deepEqual(s.map((x) => x.id).slice(5, 11), ['data', 'style', 'draft', 'lines', 'record', 'moments'])
  assert.equal(nextStep(s).id, 'brief')
  const by = Object.fromEntries(s.map((x) => [x.id, x]))
  assert.match(by.brief.why, /The question/)
  assert.match(by.draft.why, /voice\.mode is free/)
  assert.match(by.draft.how, /nobody switches it/)
  assert.equal(by.draft.by, 'owner')
})

test('gta6: the storyboard is approved, the brief is next', (t) => {
  const s = fixture(t, 'gta6').stages()
  assert.deepEqual(states(s), {
    start: 'done', thumbnail: 'done', title: 'done', hook: 'done', brief: 'missing', data: 'missing', record: 'owner', moments: 'missing', cut: 'done',
    style: 'done', draft: 'missing', lines: 'owner', storyboard: 'done', voice: 'owner', sound: 'missing', build: 'missing', readings: 'owner',
  })
  assert.equal(nextStep(s).id, 'brief')
  assert.equal(s.find((x) => x.id === 'storyboard').doneAt, Date.parse('2026-11-30T12:00:00.000Z'))
})

test('motion-design-comparison: voice in, the storyboard stale, the turn of the brief blank', (t) => {
  const s = fixture(t, 'mdc').stages()
  assert.deepEqual(states(s), {
    start: 'done', thumbnail: 'done', title: 'done', hook: 'done', brief: 'missing', data: 'missing', record: 'owner', moments: 'missing', cut: 'done',
    style: 'done', draft: 'missing', lines: 'owner', storyboard: 'stale', voice: 'done', sound: 'missing', build: 'missing', readings: 'owner',
  })
  assert.match(s.find((x) => x.id === 'brief').why, /not filled: The turn$/)
  assert.match(s.find((x) => x.id === 'storyboard').why, /changed since the owner approved it: beat 1/)
})

test('baseline: what had no evidence is skipped, what had is taken as it is until it changes', (t) => {
  const f = fixture(t, 'mdc')
  const first = f.stages()
  const baseline = { skipped: ['brief', 'data', 'record', 'moments', 'draft', 'lines'], accepted: Object.fromEntries(first.map((x) => [x.id, x.hash])) }
  const s = f.stages({ baseline })
  assert.equal(nextStep(s).id, 'build')
  assert.equal(s.find((x) => x.id === 'storyboard').state, 'done')
  f.put('cut.json', { beats: [...CUT.beats] })
  assert.equal(f.stage('storyboard', { baseline }).state, 'stale')
})

test('hook: no candidates, no pick, a pick that is gone', (t) => {
  const f = folder(t)
  assert.deepEqual([f.stage('hook').state, f.stage('hook').by], ['missing', 'agent'])
  f.put('hook/candidates.json', CANDS)
  assert.equal(f.stage('hook').state, 'missing')
  f.put('hook/candidates.md', 'x')
  // scored by yt hook score, but the owner sees them only after the judge
  assert.deepEqual([f.stage('hook').state, f.stage('hook').by, f.stage('hook').why], ['missing', 'agent', 'the hook options are not judged'])
  assert.match(f.stage('hook').how, /the yt:judge agent for the hook step/)
  judge(f, 'hook')
  assert.deepEqual([f.stage('hook').state, f.stage('hook').by], ['owner', 'owner'])
  assert.match(f.stage('hook').how, /show every option in full with its score \(yt rules judgment hook\)/)
  f.put('hook/pick.json', PICK)
  assert.equal(f.stage('hook').state, 'done')
  f.put('hook/candidates.json', { candidates: [{ id: 'b', facts: [] }, { id: 'a', skipped: 'no' }] })
  assert.deepEqual([f.stage('hook').state, f.stage('hook').by], ['stale', 'owner'])
})

test('the thumbnail comes right after the idea, then the title, then the hook; neither needs the hook pick', (t) => {
  const f = folder(t)
  assert.deepEqual(f.stages().map((x) => x.id).slice(0, 4), ['start', 'thumbnail', 'title', 'hook'])
  assert.deepEqual([f.stage('thumbnail').state, f.stage('thumbnail').why], ['missing', 'no thumbnail ideas'])
  assert.deepEqual([f.stage('title').state, f.stage('title').why], ['missing', 'no title candidates'])
  const thumbs = [{ idea: 'x', moment: 'planned:x', words: '' }, { idea: 'y', moment: 'planned:y', words: '' }]
  f.put('packaging/candidates.json', { titles: [], thumbnails: thumbs, pick: null })
  assert.deepEqual([f.stage('thumbnail').state, f.stage('thumbnail').why], ['missing', 'the packaging options are not judged'])
  judge(f, 'packaging')
  assert.deepEqual([f.stage('thumbnail').state, f.stage('thumbnail').by], ['owner', 'owner'])
  assert.match(f.stage('thumbnail').how, /yt rules judgment packaging\)$/)
  assert.equal(f.stage('title').state, 'missing')
  const pick = { thumbnail: 1, words: 'the first one', date: '2026-12-09' }
  f.put('packaging/candidates.json', { titles: [], thumbnails: thumbs, pick })
  assert.equal(f.stage('thumbnail').state, 'done')
  assert.equal(nextStep(f.stages().slice(1)).id, 'title', 'after the idea (start), the title is next')
})

test('title: new titles after the thumbnail pick go to the judge, and never reopen the picked thumbnail', (t) => {
  const f = folder(t)
  const thumbs = [{ idea: 'x', moment: 'planned:x', words: '' }]
  const pick = { thumbnail: 1, words: 'that one', date: '2026-12-09' }
  f.put('packaging/candidates.json', { titles: [], thumbnails: thumbs, pick })
  judge(f, 'packaging')
  const titles = [{ text: 'One', angle: 'a', facts: [] }, { text: 'Two', angle: 'b', facts: [] }]
  f.put('packaging/candidates.json', { titles, thumbnails: thumbs, pick })
  assert.equal(f.stage('thumbnail').state, 'done', 'the titles are not part of the thumbnail')
  const open = f.stage('title')
  assert.deepEqual([open.state, open.by, open.why], ['stale', 'agent', 'the packaging options changed after judging (not judged: title-1, title-2)'])
  judge(f, 'packaging')
  assert.deepEqual([f.stage('title').state, f.stage('title').by], ['owner', 'owner'])
  judge(f, 'packaging', (id) => (id === 'title-2' ? { fails: [{ id: 'TI2', why: 'x' }] } : {}))
  assert.equal(f.stage('title').state, 'stale')
  assert.match(f.stage('title').how, /drops or rewrites it/)
  assert.equal(f.stage('thumbnail').state, 'done')
  judge(f, 'packaging')
  f.put('packaging/candidates.json', { titles, thumbnails: thumbs, pick: { ...pick, title: 2 } })
  assert.equal(f.stage('title').state, 'done', 'the pick is not part of what was judged')
  f.put('packaging/candidates.json', { titles, thumbnails: [{ idea: 'x', moment: 'moment:m1', words: '' }], pick: { ...pick, title: 2 } })
  const after = f.stage('thumbnail')
  assert.deepEqual([after.state, after.why], ['stale', 'the packaging options changed after judging (changed: thumbnail-1)'])
  assert.equal(f.stage('title').state, 'done')
})

test('an old folder: the joined candidates stage in its baseline and state counts for both new stages', (t) => {
  const f = folder(t, { files: { 'hook/candidates.json': JSON.stringify(CANDS), 'hook/candidates.md': 'x' } })
  f.put('hook/pick.json', PICK)
  f.put('packaging/candidates.json', { titles: [{ text: 'One', angle: 'a', facts: [] }], thumbnails: [{ idea: 'x', moment: 'planned:x', words: '' }], pick: null })
  judge(f, 'packaging')
  const old = f.stage('thumbnail').legacyHash
  assert.equal(old, f.stage('title').legacyHash)
  assert.deepEqual(['thumbnail', 'title'].map((id) => f.stage(id).state), ['owner', 'owner'])
  const settled = { settled: { candidates: old } }
  assert.deepEqual(['thumbnail', 'title'].map((id) => f.stage(id, { baseline: settled }).state), ['done', 'done'])
  const accepted = { accepted: { candidates: { hash: old, words: 'take it', at: '2026-12-01T00:00:00Z' } } }
  assert.deepEqual(['thumbnail', 'title'].map((id) => f.stage(id, { state: accepted }).state), ['done', 'done'])
  f.rm('packaging/candidates.json')
  assert.deepEqual(['thumbnail', 'title'].map((id) => f.stage(id, { baseline: { skipped: ['candidates'] } }).state), ['skipped', 'skipped'])
})

test('an old folder past its storyboard with no packaging yet: the thumbnail is the next work and nothing after it changes', (t) => {
  const f = fixture(t, 'gta6')
  const before = states(f.stages())
  f.rm('packaging/candidates.json')
  const s = f.stages()
  assert.deepEqual(states(s), { ...before, thumbnail: 'missing', title: 'missing' })
  assert.equal(nextStep(s).id, 'thumbnail')
})

test('thumbnail: a thumbnail with an image waits for yt packaging glance before the judge, and a changed image makes a done stage stale', (t) => {
  const f = folder(t, { files: { 'hook/candidates.json': JSON.stringify(CANDS), 'hook/candidates.md': 'x' } })
  f.put('hook/pick.json', PICK, '2026-11-20T10:00:00Z')
  f.put('packaging/sketches/one.png', 'one')
  const set = { titles: [{ text: 'One', angle: 'a', facts: [] }], thumbnails: [{ idea: 'x', moment: 'planned:x', words: '', sketch: 'packaging/sketches/one.png' }], pick: null }
  f.put('packaging/candidates.json', set)
  const first = f.stage('thumbnail')
  assert.equal(first.state, 'missing')
  assert.match(first.why, /^no packaging\/glance.json for the thumbnail images/)
  assert.match(first.how, /^yt packaging glance, then the yt:judge agent for the packaging step/)
  const images = thumbnailImages(f.root, set)
  f.put('packaging/glance.png', 'png')
  f.put('packaging/glance.json', { stamp: glanceStamp(images), thumbnails: images.map((i) => ({ id: i.id, source: i.rel, hash: i.hash })) })
  judge(f, 'packaging', (id) => (id === 'thumbnail-1' ? { glance: { seen: 'one red box', feeling: 'alarm', verdict: 'pass' } } : {}))
  assert.equal(f.stage('thumbnail').state, 'owner')
  f.put('packaging/candidates.json', { ...set, pick: { title: 1, thumbnail: 1, words: 'one', date: '2026-12-09' } })
  const runs = () => ({ runs: [{ stage: 'thumbnail', hash: f.stage('thumbnail').hash, end: new Date(Date.now() + 1e3).toISOString(), ok: true }] })
  assert.equal(f.stage('thumbnail', { state: runs() }).state, 'done')
  f.put('packaging/sketches/one.png', 'two')
  const after = f.stage('thumbnail', { state: runs() })
  assert.equal(after.state, 'stale')
  assert.match(after.why, /the thumbnail images changed after the glance \(thumbnail-1\)/)
  assert.match(after.how, /^yt packaging glance/)
})

test('a stage picked before the judge existed reads done by its files, and is reopened against the rules bank', (t) => {
  const f = folder(t, { files: { 'hook/candidates.json': JSON.stringify(CANDS), 'hook/candidates.md': 'x' } })
  f.put('hook/pick.json', PICK)
  assert.equal(f.stage('hook').state, 'done')
  const s = f.stage('hook', { rulesDir: RULES_DIR })
  assert.deepEqual([s.state, s.by, s.reopened], ['stale', 'agent', 'hook'])
  assert.match(s.why, /rules check missing for hook|the hook options are not judged/)
})

test('brief: the template is blank, a filled one is done, one blank section is named', (t) => {
  assert.ok(blankSections(TEMPLATE).length > 5)
  assert.deepEqual(blankSections(BRIEF), [])
  const f = folder(t, { files: { 'brief.md': TEMPLATE, 'brief-draft.md': BRIEF } })
  assert.equal(f.stage('brief').state, 'missing')
  f.put('brief.md', BRIEF)
  assert.equal(f.stage('brief').state, 'done')
  f.put('brief.md', BRIEF.replace('## Music\n\nWritten.', '## Music\n\n'))
  assert.match(f.stage('brief').why, /not filled: Music$/)
})

test('data: no outliers, a reference no file has, references spread over two searches', (t) => {
  const f = folder(t, { files: { 'hook/candidates.json': JSON.stringify({ candidates: [{ id: 'a', facts: [{ ref: 'o:AAAAAAAAAAA' }, { ref: 'o:BBBBBBBBBBB' }] }] }), 'hook/pick.json': JSON.stringify(PICK) } })
  assert.match(f.stage('data').why, /no outliers\.md/)
  f.put('hook/outliers/outliers.md', 'AAAAAAAAAAA')
  assert.match(f.stage('data').why, /BBBBBBBBBBB/)
  f.put('hook/outliers-2/outliers.md', 'BBBBBBBBBBB')
  assert.equal(f.stage('data').state, 'done')
})

test('data before the recording: the beats are checked, and checked again when they change', (t) => {
  const f = folder(t, { config: { flow: { beats: 'plan.json' } }, files: { 'hook/outliers/outliers.md': 'x', 'plan.json': JSON.stringify({ beats: [{ title: 'P1', change: 'c' }] }) } })
  assert.match(f.stage('data').why, /not checked/)
  const hash = beatsSource(f.root, f.config).hash
  f.put('flow/data-check.json', { beats: hash, sources: [], findings: [] })
  assert.match(f.stage('data').why, /no sources/)
  f.put('flow/data-check.json', { beats: hash, sources: ['https://x'], findings: [{ level: 'wrong', claim: 'c' }] })
  assert.match(f.stage('data').why, /1 wrong claim /)
  f.put('flow/data-check.json', { beats: hash, sources: ['https://x'], findings: [{ level: 'wrong', settled: true }] })
  assert.match(f.stage('data').why, /1 wrong claim /, 'settled without the owner\'s words is not settled')
  f.put('flow/data-check.json', { beats: hash, sources: ['https://x'], findings: [{ level: 'wrong', settled: true, words: 'it stays' }, { level: 'note' }] })
  assert.equal(f.stage('data').state, 'done')
  f.put('plan.json', { beats: [{ title: 'P1', change: 'other' }] })
  assert.equal(f.stage('data').state, 'stale')
})

test('after the recording: moments, the hook check and the cut', (t) => {
  const f = folder(t, { config: { flow: { beats: 'plan.json' } }, files: { 'hook/outliers/outliers.md': 'x', 'plan.json': JSON.stringify([{ title: 'P1' }]), 'cut.json': JSON.stringify(CUT), 'hook/candidates.json': JSON.stringify(CANDS) } })
  f.put('hook/pick.json', PICK, '2026-11-20T10:00:00Z')
  f.recordedAt('2026-11-20T09:00:00.000Z')
  assert.deepEqual([f.stage('record').state, f.stage('record').why], ['owner', 'the last recording is older than the plan'])
  f.recordedAt('2026-11-21T10:00:00.000Z')
  assert.equal(f.stage('record').state, 'done')
  assert.equal(f.stage('cut').state, 'missing')
  assert.deepEqual([f.stage('moments').state, f.stage('moments').by], ['missing', 'agent'])
  f.put('moments/moments.json', [], '2026-11-21T09:00:00Z')
  assert.equal(f.stage('moments').state, 'stale')
  f.put('moments/moments.json', [], '2026-11-21T11:00:00Z')
  assert.match(f.stage('moments').why, /hook was not checked/)
  f.put('hook/check.json', { pickKept: true }, '2026-11-21T12:00:00Z')
  assert.equal(f.stage('moments').state, 'done')
  assert.equal(f.stage('data').state, 'done')
  f.put('cut.json', CUT, '2026-11-22T12:00:00Z')
  assert.equal(f.stage('cut').state, 'done')
  assert.equal(beatsSource(f.root, f.config).kind, 'cut')
  assert.equal(f.stage('data').state, 'done', 'an edit of the cut does not undo the hook check')
  f.put('hook/check.json', { pickKept: false }, '2026-11-23T12:00:00Z')
  assert.equal(f.stage('data').state, 'owner')
  // picking the hook again after the moments are mined does not undo the recording
  f.put('hook/pick.json', { ...PICK, at: '2026-11-24T10:00:00.000Z' }, '2026-11-24T10:00:00Z')
  assert.equal(f.stage('record').state, 'done')
})

test('lines: the beats a picked live line covers are not asked for', (t) => {
  const f = folder(t, { files: { 'cut.json': JSON.stringify(CUT) } })
  f.put('voice-facts.json', { one: [{ id: 'f1', text: 't' }], two: [{ id: 'f2', text: 't' }] }, '2026-11-20T00:00:00Z')
  const live = { id: '1a', text: 'It did both.', template: 'live', bank: 'live', facts: ['f1', 'f2'], span: ['one', 'two'] }
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [live] }, { label: 'two', versions: [] }] }, '2026-11-20T01:00:00Z')
  judgeLines(f)
  assert.match(f.stage('lines').why, /2 of 2 lines not picked/)
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [live], picked: '1a', words: 'ok' }, { label: 'two', versions: [] }] }, '2026-11-20T02:00:00Z')
  judgeLines(f)
  assert.equal(f.stage('lines').state, 'done')
})

test('draft in lines mode: facts, then a draft, with every mismatch named', (t) => {
  const f = folder(t, { files: { 'cut.json': JSON.stringify(CUT) } })
  assert.match(f.stage('draft').why, /no voice-facts\.json/)
  f.put('voice-facts.json', { one: [{ id: 'f1', text: 't' }], gone: [{ id: 'f2', text: 't' }] }, '2026-11-20T00:00:00Z')
  const s = f.stage('draft')
  assert.equal(s.state, 'missing')
  assert.match(s.why, /facts with no beat: "gone"/)
  assert.match(s.why, /beats with no facts: "two"/)
  f.put('voice-facts.json', { one: [{ id: 'f1', text: 't' }], two: [{ id: 'f2', text: 't' }], mustSay: [{ beat: 'one', say: 'x', source: 'D1' }] }, '2026-11-20T00:00:00Z')
  assert.doesNotMatch(f.stage('draft').why, /facts with no beat/, 'the must-say list is not a beat')
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [] }, { label: 'old', versions: [] }] }, '2026-11-20T01:00:00Z')
  assert.match(f.stage('draft').why, /a beat that is gone: "old"; no draft: "two"/)
  const ver = (id) => ({ id, text: 'A line.', template: 't', bank: 'b1', facts: ['f1'] })
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [ver('1a')] }, { label: 'two', versions: [ver('2a')] }] }, '2026-11-20T01:00:00Z')
  assert.equal(f.stage('draft').state, 'done')
  judgeLines(f)
  assert.match(f.stage('lines').why, /2 of 2 lines not picked/)
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [], picked: 'v1' }, { label: 'two', versions: [], edited: 'x' }] }, '2026-11-20T02:00:00Z')
  judgeLines(f)
  assert.equal(f.stage('lines').state, 'done')
  // no version taken: new ones from the owner's comment are the writer's turn, and once written it is the owner's again
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [], picked: 'v1' }, { label: 'two', versions: [], none: { comment: 'x', exact: false } }] }, '2026-11-20T02:00:00Z')
  judgeLines(f)
  assert.deepEqual([f.stage('lines').state, f.stage('lines').by], ['missing', 'agent'])
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [], picked: 'v1' }, { label: 'two', versions: [], none: { comment: 'x', exact: false, answered: true } }] }, '2026-11-20T02:00:00Z')
  judgeLines(f)
  assert.equal(f.stage('lines').state, 'owner')
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [], picked: 'v1' }, { label: 'two', versions: [], edited: 'x' }] }, '2026-11-20T02:00:00Z')
  // the picked lines go into the cut: not a new draft
  f.put('cut.json', { beats: CUT.beats.map((b) => ({ ...b, voice: 'a line' })) }, '2026-11-25T00:00:00Z')
  assert.equal(f.stage('draft').state, 'done')
  // a fact changed
  f.put('voice-facts.json', { one: [{ id: 'f1', text: 'new' }], two: [{ id: 'f2', text: 't' }] }, '2026-11-26T00:00:00Z')
  assert.equal(f.stage('draft').state, 'stale')
})

test('a beat another line runs over, and one with its own sound, take no line', (t) => {
  const f = folder(t, { files: { 'cut.json': JSON.stringify({ beats: [{ label: 'one', placeholder: 4, voice: 'x', voiceSpan: 1 }, { label: 'two', placeholder: 4 }, { label: 'three', placeholder: 4, ownSound: true }, { label: 'four', placeholder: 4 }] }) } })
  f.put('voice-facts.json', { one: [{ id: 'f1', text: 't' }] })
  assert.match(f.stage('draft').why, /beats with no facts: "four"$/)
})

test('a beat silent on purpose needs no facts, no draft entry and no pick: from the facts\' silent list or an empty entry no span runs over', (t) => {
  const three = { beats: [...CUT.beats, { scene: 'A', label: 'ko', placeholder: 3, note: 'n3' }] }
  const f = folder(t, { files: { 'cut.json': JSON.stringify(three) } })
  const ver = (id, span) => ({ id, text: 'A line.', template: 'live', bank: 'live', facts: ['f1'], ...(span ? { span } : {}) })
  f.put('voice-facts.json', { one: [{ id: 'f1', text: 't' }], two: [{ id: 'f2', text: 't' }], silent: [{ beat: 'ko', source: 'D34' }] }, '2026-11-20T00:00:00Z')
  assert.doesNotMatch(f.stage('draft').why, /facts with no beat|beats with no facts/, 'the silent list is not a beat, and ko needs no facts')
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [ver('1a')] }, { label: 'two', versions: [ver('2a')] }] }, '2026-11-20T01:00:00Z')
  assert.equal(f.stage('draft').state, 'done', 'ko needs no draft entry')
  judgeLines(f)
  assert.match(f.stage('lines').why, /2 of 2 lines not picked: "one", "two"/)
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [ver('1a')], picked: '1a', words: 'ok' }, { label: 'two', versions: [ver('2a')], picked: '2a', words: 'ok' }, { label: 'ko', versions: [] }] }, '2026-11-20T02:00:00Z')
  judgeLines(f)
  assert.equal(f.stage('lines').state, 'done')
  // with no silent list, the draft's own empty entry is silent; one under an unpicked span is still asked for
  f.put('voice-facts.json', { one: [{ id: 'f1', text: 't' }], two: [{ id: 'f2', text: 't' }] }, '2026-11-20T03:00:00Z')
  assert.doesNotMatch(f.stage('draft').why, /beats with no facts/)
  judgeLines(f)
  assert.equal(f.stage('lines').state, 'done')
  f.put('voice-draft.json', { beats: [{ label: 'one', versions: [ver('1a')], picked: '1a', words: 'ok' }, { label: 'two', versions: [ver('2a', ['two', 'ko'])] }, { label: 'ko', versions: [] }] }, '2026-11-20T04:00:00Z')
  judgeLines(f)
  assert.match(f.stage('lines').why, /2 of 3 lines not picked: "two", "ko"/)
})

test('draft in free mode: the talking sheet, and written lines are the owner\'s to settle', (t) => {
  const f = folder(t, { config: { voice: { mode: 'free' } }, files: { 'cut.json': JSON.stringify(CUT) } })
  assert.equal(f.stage('draft').how, 'yt voice sheet')
  f.out('audio/voice-sheet.md', 'x', '2026-11-21T00:00:00Z')
  assert.equal(f.stage('draft').state, 'done')
  assert.equal(f.stage('lines').state, 'done')
  f.put('cut.json', CUT, '2026-11-22T00:00:00Z')
  assert.equal(f.stage('draft').state, 'stale')
  f.put('voice-draft.json', { beats: [] })
  const s = f.stage('draft')
  assert.deepEqual([s.state, s.by], ['owner', 'owner'])
  assert.match(s.why, /voice-draft\.json/)
})

test('planned beats whose voice is only the owner\'s or none are no conflict in free mode', (t) => {
  const f = folder(t, { config: { voice: { mode: 'free' }, flow: { beats: 'p.json' } }, files: { 'p.json': JSON.stringify([{ title: 'a', voice: 'owner' }, { title: 'b', voice: 'no' }]) } })
  assert.equal(f.stage('draft').how, 'yt voice sheet')
  assert.ok(f.stages().findIndex((s) => s.id === 'draft') > f.stages().findIndex((s) => s.id === 'cut'))
})

test('storyboard: no sheet, a sheet without the yes, approved, changed', (t) => {
  const f = folder(t, { files: { 'cut.json': JSON.stringify(CUT) } })
  assert.equal(f.stage('storyboard').state, 'missing')
  f.out('storyboard/cut-storyboard.json', { hash: f.hash(CUT), at: '2026-11-20T00:00:00Z' })
  assert.deepEqual([f.stage('storyboard').state, f.stage('storyboard').by], ['owner', 'owner'])
  f.approve(CUT)
  assert.equal(f.stage('storyboard').state, 'done')
  f.put('cut.json', { beats: [{ ...CUT.beats[0], placeholder: 5 }, CUT.beats[1]] })
  assert.equal(f.stage('storyboard').state, 'stale')
})

test('sound: no proposal, a stale one, waiting for picks, and a cut that already has it', (t) => {
  const f = folder(t, { files: { 'cut.json': JSON.stringify(CUT) } })
  assert.match(f.stage('sound').why, /no music proposal; no effects proposal/)
  f.out('audio/music-proposal.json', { stamp: 'old' })
  f.out('audio/sfx-proposal.json', { stamp: f.hash(CUT) })
  assert.deepEqual([f.stage('sound').state], ['stale'])
  f.out('audio/music-proposal.json', { stamp: f.hash(CUT) })
  const s = f.stage('sound')
  assert.equal(s.state, 'owner')
  assert.match(s.why, /the music; the owner picks the effects/)
  f.out('audio/sfx-picks.json', { version: 2, base: [], proposed: [{ at: '0:01', src: 'x' }] })
  assert.match(f.stage('sound').why, /effects picks are not in the cut/)
  assert.match(f.stage('sound').how, /sfx apply --write/)
})

test('build: none, built for another cut, red, draft, waiting for Resolve, the final watch, shipped', (t) => {
  const f = folder(t, { files: { 'cut.json': JSON.stringify(CUT) } })
  const rec = { timelineName: 'T1', fps: 60, cutHash: f.hash(CUT), builtAt: '2026-11-30T10:00:00Z', imported: true, importedAt: '2026-11-30T10:05:00Z' }
  assert.equal(f.stage('build').state, 'missing')
  f.out('build/last-timeline.json', { ...rec, cutHash: 'other' })
  assert.equal(f.stage('build').state, 'stale')
  f.out('build/last-timeline.json', rec)
  f.out('build/timings.jsonl', `${JSON.stringify({ kind: 'build', cut: 'cut', ok: false, steps: [{ name: 'lint', ok: true }, { name: 'qa', ok: false }] })}\n`)
  assert.match(f.stage('build').why, /stopped at qa/)
  f.out('build/timings.jsonl', `${JSON.stringify({ kind: 'build', cut: 'cut', ok: true })}\n${JSON.stringify({ kind: 'build', cut: 'short-1', ok: false })}\nhalf`)
  f.out('build/last-timeline.json', { ...rec, draft: true })
  assert.match(f.stage('build').why, /draft/)
  f.out('build/last-timeline.json', { ...rec, imported: false })
  assert.match(f.stage('build').why, /not in Resolve/)
  f.out('build/last-timeline.json', rec)
  const s = f.stage('build')
  assert.deepEqual([s.state, s.by], ['owner', 'owner'])
  assert.match(s.why, /"T1"/)
  f.put('measure/shipped.json', { videoId: 'x', at: '2026-11-30T20:00:00Z' })
  assert.deepEqual([f.stage('build').state, f.stage('build').doneAt], ['done', Date.parse('2026-11-30T20:00:00Z')])
})

test('readings: nothing before the upload, then each when due', (t) => {
  const f = folder(t)
  assert.equal(f.stage('readings').state, 'owner')
  f.put('measure/shipped.json', { videoId: 'x', publishedAt: '2026-11-28T00:00:00Z' })
  assert.equal(f.stage('readings', { now: Date.parse('2026-11-29T00:00:00Z') }).state, 'done')
  const due = f.stage('readings', { now: Date.parse('2026-11-30T00:00:00Z') })
  assert.deepEqual([due.state, due.by], ['missing', 'agent'])
  assert.match(due.how, /yt:analyst/)
  f.put('measure/48h.json', {})
  assert.equal(f.stage('readings', { now: Date.parse('2026-12-01T00:00:00Z') }).state, 'done')
  assert.match(f.stage('readings', { now: Date.parse('2026-12-06T00:00:00Z') }).why, /7d/)
})

test('a wrong effort fails the stage, so do two failed runs on the same inputs, and the owner\'s word clears both', (t) => {
  const f = folder(t)
  const hash = f.stage('hook').hash
  const run = (ok, h = hash) => ({ stage: 'hook', hash: h, start: 'x', end: '2026-11-30T00:00:00Z', ok, why: 'no file' })
  assert.equal(f.stage('hook', { state: { runs: [run(false)] } }).state, 'missing')
  assert.equal(f.stage('hook', { state: { runs: [run(false, 'other'), run(false)] } }).state, 'missing')
  const bad = f.stage('hook', { state: { runs: [run(false), run(false)] } })
  assert.deepEqual([bad.state, bad.by], ['failed', 'owner'])
  assert.match(bad.why, /no file/)
  assert.equal(f.stage('hook', { state: { mismatch: { hook: { line: 'ran at xhigh' } } } }).state, 'failed')
  assert.equal(f.stage('hook', { state: { runs: [run(false), run(false)], accepted: { hook: { hash } } } }).state, 'done')
})

test('a broken file makes its stage the owner\'s and nothing throws', (t) => {
  const f = folder(t, { config: { flow: { beats: 'plan.json' } } })
  for (const [p, id] of [['hook/pick.json', 'hook'], ['packaging/candidates.json', 'thumbnail'], ['packaging/candidates.json', 'title'], ['plan.json', 'cut'], ['voice-facts.json', 'draft']]) {
    f.put('plan.json', [{ title: 'a' }])
    f.put(p, '{ half')
    const s = f.stage(id)
    assert.deepEqual([s.state, s.by], ['owner', 'owner'], id)
    assert.match(s.why, new RegExp(p.split('/').at(-1).replace('.', '\\.')), id)
    f.put(p, p === 'plan.json' ? [{ title: 'a' }] : {})
  }
  f.out('build/last-timeline.json', '{')
  f.put('cut.json', CUT)
  f.config.flow = {}
  assert.equal(f.stage('build').state, 'owner')
  f.put('hook/candidates.json', '[')
  assert.equal(f.stages().length, 17)
})

test('odd shapes in the files do not throw: arrays where an object is expected, a folder where a file is', (t) => {
  const f = folder(t, { config: { flow: {} } })
  for (const p of ['hook/pick.json', 'hook/candidates.json', 'packaging/candidates.json', 'cut.json', 'voice-facts.json', 'voice-draft.json', 'measure/shipped.json', 'flow/data-check.json']) {
    for (const v of ['null', '[]', '"x"', '3', '{"beats":{}}', '{"candidates":{}}']) {
      f.put(p, v)
      assert.equal(f.stages().length, 17, `${p} = ${v}`)
    }
  }
  mkdirSync(join(f.root, 'moments', 'moments.json'), { recursive: true })
  assert.equal(f.stages().length, 17)
  assert.equal(f.stages({ state: { runs: 'x' }, baseline: 3 }).length, 17)
})

test('an animated video: the scenario after the brief, no recording or moments, no voice when wordless', (t) => {
  const SC = '# Scenario\n\n**S01-01** 0:00.0-0:02.0, 2.0 s\n'
  const files = { 'brief.md': BRIEF, 'hook/pick.json': PICK, 'hook/candidates.json': CANDS }
  const f = folder(t, { config: { scenario: 'scenario.md', voice: { mode: 'none' } }, files })
  const ids = f.stages().map((s) => s.id)
  assert.equal(ids[ids.indexOf('brief') + 1], 'scenario')
  for (const id of ['record', 'moments', 'draft', 'lines', 'voice']) assert.ok(!ids.includes(id), id)
  assert.equal(f.stage('scenario').state, 'missing')
  f.put('scenario.md', SC, '2026-11-21T00:00:00Z')
  assert.match(f.stage('scenario').why, /not checked/)
  const hash = createHash('sha256').update(SC).digest('hex').slice(0, 16)
  f.put('flow/scenario-check.json', { scenario: 'old', findings: [] })
  assert.equal(f.stage('scenario').state, 'stale')
  f.put('flow/scenario-check.json', { scenario: hash, findings: [{ shot: 'S01-01', level: 'wrong', what: 'x' }] })
  assert.match(f.stage('scenario').why, /1 wrong thing/)
  f.put('flow/scenario-check.json', { scenario: hash, findings: [{ shot: 'S01-01', level: 'risk', what: 'x' }] })
  assert.equal(f.stage('scenario').state, 'owner')
  f.put('flow/scenario-approved.json', { scenario: hash, words: 'go', at: '2026-11-22T00:00:00Z' })
  assert.equal(f.stage('scenario').state, 'done')
  f.put('brief.md', BRIEF + '\nmore\n', '2026-11-25T00:00:00Z')
  assert.equal(f.stage('scenario').state, 'stale')
})

test('a recorded video has no scenario stage', (t) => {
  const ids = folder(t, {}).stages().map((s) => s.id)
  assert.ok(!ids.includes('scenario'))
  assert.ok(ids.includes('record'))
})

test('a fix that ends not done, then a check that ends not done, are not two tries with the same inputs', (t) => {
  const f = folder(t, { config: { scenario: 'scenario.md' }, files: { 'brief.md': BRIEF, 'hook/pick.json': PICK, 'hook/candidates.json': CANDS, 'scenario.md': 'v1' } })
  const h1 = f.stage('scenario').hash
  f.put('scenario.md', 'v2')
  const h2 = f.stage('scenario').hash
  assert.notEqual(h1, h2)
  const runs = [{ stage: 'scenario', start: '2026-11-30T00:00:00Z', end: '2026-11-30T01:00:00Z', ok: false, hash: h1 }, { stage: 'scenario', start: '2026-11-30T02:00:00Z', end: '2026-11-30T03:00:00Z', ok: false, hash: h2 }]
  assert.notEqual(f.stage('scenario', { state: { runs } }).state, 'failed')
})

test('voice style: the owner picks from the list before the voice draft', (t) => {
  const f = folder(t, { files: { 'cut.json': CUT } })
  const ids = f.stages().map((s) => s.id)
  assert.equal(ids[ids.indexOf('draft') - 1], 'style')
  assert.deepEqual([f.stage('style').state, f.stage('style').why], ['missing', 'the style options are not judged'])
  judge(f, 'style')
  const s = f.stage('style')
  assert.deepEqual([s.title, s.state, s.by], ['voice style', 'owner', 'owner'])
  assert.match(s.why, /the owner picks a voice style/)
  assert.match(s.how, /agent-devlog(, [a-z-]+)*, building-games(, [a-z-]+)*: show yt voice style list in full, then yt voice style pick <id> --words/)
  f.put('video.json', { slug: 'x', voice: { style: 'building-games' } })
  assert.deepEqual([f.stage('style').state, f.stage('style').why], ['done', 'picked: building-games'])
  f.put('video.json', { slug: 'x', voice: { style: 'gone' } })
  assert.equal(f.stage('style').state, 'owner')
  assert.match(f.stage('style').why, /voice\.style "gone" is not a style here/)
})

test('voice style: a video past the script reads as the channel\'s style, and the change of pick moves the hash', (t) => {
  const f = folder(t, { files: { 'cut.json': CUT, 'voice-draft.json': { beats: [] } } })
  const s = f.stage('style')
  assert.equal(s.state, 'done')
  assert.match(s.why, /no style picked; it reads as agent-devlog, the channel's style from before styles/)
  const before = s.hash
  f.put('video.json', { slug: 'x', voice: { style: 'building-games' } })
  assert.notEqual(f.stage('style').hash, before)
})

test('voice style: planned beats move it with the draft, a wordless video has none, and the baseline never skips it', (t) => {
  const planned = folder(t, { config: { flow: { beats: 'plan.json' } }, files: { 'plan.json': { beats: [{ label: 'one', scene: 'A', placeholder: 4 }] } } })
  const ids = planned.stages().map((s) => s.id)
  if (ids.indexOf('draft') < ids.indexOf('record')) assert.equal(ids[ids.indexOf('draft') - 1], 'style')
  const none = folder(t, { config: { voice: { mode: 'none' } } })
  assert.ok(!none.stages().some((s) => s.id === 'style'))
  const cut = folder(t, { files: { 'cut.json': CUT } })
  cut.approve(CUT)
  const baseline = ensureBaseline({ root: cut.root, config: cut.config, stages: cut.stages(), rawCut: CUT })
  assert.ok(baseline.skipped.includes('draft'), 'an earlier stage with no evidence is skipped')
  assert.ok(!baseline.skipped.includes('style'))
})

test('draft goes stale while a line is not in the video\'s style, and again when the style changes', (t) => {
  const styled = (style) => JSON.stringify({ slug: 'v', title: 'V', voice: { mode: 'lines', style } })
  const f = folder(t, { files: { 'cut.json': JSON.stringify(CUT), 'video.json': styled('building-games'), 'voice-facts.json': { one: [{ id: 'f1', text: 't' }], two: [{ id: 'f2', text: 't' }] } } })
  const live = (id, style) => ({ id, text: `Line ${id}.`, template: 'live', bank: 'live', method: 'live', ...(style ? { style } : {}), facts: ['f1'] })
  const put = (one, two) => f.put('voice-draft.json', { beats: [{ label: 'one', versions: one }, { label: 'two', versions: two }] }, '2026-11-20T01:00:00Z')
  put([live('1a', 'building-games')], [live('2a', 'building-games')])
  assert.equal(f.stage('draft').state, 'done')
  put([live('1a', 'building-games')], [{ id: '2a', text: 'A bank line.', template: 't', bank: 'b1', facts: ['f2'] }])
  let s = f.stage('draft')
  assert.equal(s.state, 'stale')
  assert.match(s.why, /not in the style "building-games": "two"/)
  assert.equal(s.how, 'yt voice live --restyle --beats two')
  // the owner's own words are exempt
  put([live('1a', 'building-games')], [{ id: '2a', text: 'My words.', template: 'owner', bank: 'owner', facts: ['f2'] }])
  assert.equal(f.stage('draft').state, 'done')
  // a new style puts every agent line out of style
  f.put('video.json', styled('ai-battles'))
  s = f.stage('draft')
  assert.equal(s.state, 'stale')
  assert.match(s.why, /not in the style "ai-battles": "one"/)
  // free mode is not held to it
  f.put('video.json', JSON.stringify({ slug: 'v', title: 'V', voice: { mode: 'free', style: 'ai-battles' } }))
  assert.equal(states(f.stages()).draft === 'stale' && /not in the style/.test(f.stage('draft').why), false)
})

test('the cut stage stays open while the owner\'s shot requirements have no mapped check or no fresh verdict', (t) => {
  const f = folder(t, { config: { flow: { beats: 'plan.json' } }, files: { 'hook/outliers/outliers.md': 'x', 'plan.json': JSON.stringify([{ title: 'P1' }]), 'cut.json': JSON.stringify(CUT), 'hook/candidates.json': JSON.stringify(CANDS), 'shot-requirements.md': '# R\n\n- No push on footage.\n' } })
  f.put('hook/pick.json', PICK, '2026-11-20T10:00:00Z')
  f.recordedAt('2026-11-21T10:00:00.000Z')
  f.put('moments/moments.json', [], '2026-11-21T11:00:00Z')
  f.put('hook/check.json', { pickKept: true }, '2026-11-21T12:00:00Z')
  f.put('cut.json', CUT, '2026-11-22T12:00:00Z')
  assert.equal(f.stage('cut').state, 'missing')
  assert.match(f.stage('cut').why, /no mapped check/)
})

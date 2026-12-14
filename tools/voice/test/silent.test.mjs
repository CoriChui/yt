// Beats left silent on purpose (voice-facts.json "silent", or an empty entry in the draft no span runs over): yt voice live splits
// its moments around them and writes nothing on them; lint, the picks, the pick page and the facts checks need no line for them.
// The CLI runs use the fake model binary (fixtures/fake-model.mjs). Never the real model.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { validate } from '../../core/lib/validate.mjs'
import { draftProblems, draftSilent, lintDraft, silentLabels } from '../lib/draft.mjs'
import { liveRun, momentList, momentsOf, placeMustSay, planSlots, silentList, silentProblems, withLive } from '../lib/live.mjs'
import { pickedCutLines, pickView } from '../lib/pick.mjs'
import { beatFacts, factProblems, sheetBeats, silentErrors, silentOf } from '../lib/sheet.mjs'

const fact = (id, text) => ({ id, text, source: 's' })
let n = 0
const beat = (label, len, facts = [], extra = {}) => ({ beat: ++n, label, start: 0, sec: len, len, maxWords: Math.floor(len * 2.3), scene: '', note: `${label} on screen`, picture: label, voice: '', ownSound: false, covered: false, silent: null, facts, ...extra })
const style = { wpm: { min: 150, max: 170 } }
const kinds = (items) => items.map((i) => [i.kind, i.label, ...(i.span ? [i.span] : [])])

test('a silent beat ends the moment before it and starts a new one after it; it is in no span', () => {
  n = 0
  const beats = [beat('a', 4, [fact('f1', 'x')]), beat('b', 4), beat('ko', 3), beat('c', 4), beat('d', 4, [fact('f2', 'y')])]
  const items = momentsOf(beats, { silent: new Map([['ko', 'D34']]) })
  assert.deepEqual(kinds(items), [['moment', 'a', ['a', 'b']], ['silent', 'ko'], ['moment', 'c', ['c', 'd']]])
  assert.deepEqual([items[1].secs, items[1].source, items[1].facts], [3, 'D34', []])
  assert.equal(momentList(items).length, 2)
  assert.equal(silentList(items).length, 1)
  assert.ok(momentList(items).every((m) => !m.span.includes('ko')))
  // the word cap is the talking beats' time only
  assert.deepEqual(momentList(items).map((m) => m.secs), [8, 8])
  // the beat's own silent (from the facts, through sheetBeats) does the same
  n = 0
  const own = [beat('a', 4), beat('ko', 3, [], { silent: 'S09' }), beat('c', 4)]
  assert.deepEqual(kinds(momentsOf(own)), [['moment', 'a', ['a']], ['silent', 'ko'], ['moment', 'c', ['c']]])
})

test('own sound, a covered beat and a line keep their old place before silence', () => {
  n = 0
  const beats = [beat('snd', 3, [], { ownSound: true }), beat('cov', 3, [], { covered: true }), beat('a', 4)]
  const items = momentsOf(beats, { silent: new Map([['snd', 'D1'], ['cov', 'the draft']]) })
  assert.deepEqual(kinds(items), [['moment', 'a', ['a']]])
})

test('a short moment a silent beat leaves joins the moment that runs into it; one with nothing to join is marked short', () => {
  n = 0
  const beats = [beat('a', 4), beat('b', 4), beat('c', 3), beat('d', 1.5), beat('ko', 3), beat('e', 1), beat('ko2', 2), beat('f', 6)]
  const items = momentsOf(beats, { silent: new Map([['ko', 'D34'], ['ko2', 'D34']]) })
  assert.deepEqual(kinds(items), [['moment', 'a', ['a', 'b', 'c', 'd']], ['silent', 'ko'], ['moment', 'e', ['e']], ['silent', 'ko2'], ['moment', 'f', ['f']]])
  assert.equal(items[0].merged, true)
  assert.equal(items[0].secs, 12.5)
  assert.equal(items[2].short, true)
  assert.equal(items[4].short, undefined, '6 s is long enough')
  assert.ok(items.every((i) => i.run === undefined))
  // a short tail with no silent beat next to it stays as it was
  n = 0
  assert.deepEqual(kinds(momentsOf([beat('a', 4), beat('b', 4), beat('c', 3), beat('d', 1.5)])), [['moment', 'a', ['a', 'b', 'c']], ['moment', 'd', ['d']]])
})

test('the facts file: a silent list, its errors and warnings; it is not a beat', () => {
  const facts = { a: [fact('f1', 'x')], ko: [fact('f2', 'y')], silent: [{ beat: 'ko', source: 'D34' }, { beat: 'gone', source: 'D34' }, { beat: 'ko', source: 'D35' }], mustSay: [{ beat: 'ko', say: 'Boom.', source: 'D25' }] }
  assert.deepEqual(validate('voice-facts', facts), [])
  assert.ok(validate('voice-facts', { silent: [{ beat: 'ko' }] }).length, 'a silent entry needs its source')
  assert.deepEqual(Object.keys(beatFacts(facts)), ['a', 'ko'])
  assert.deepEqual(silentOf(facts).map((x) => x.beat), ['ko', 'gone', 'ko'])
  assert.deepEqual(silentErrors(facts), ['a must-say line for "ko", which is silent on purpose (voice-facts.json "silent"): drop one of the two'])
  const p = factProblems(facts, ['a', 'ko'])
  assert.ok(p.some((x) => /silent entry for "gone", which is not a beat/.test(x)))
  assert.ok(p.some((x) => /"ko" is listed twice as silent/.test(x)))
  assert.ok(p.some((x) => /facts for "ko", which is silent on purpose/.test(x)))
  assert.ok(p.some((x) => /must-say line for "ko"/.test(x)))
  const beats = sheetBeats({ beats: [{ label: 'a', placeholder: 4 }, { label: 'ko', placeholder: 3 }] }, { fps: 60 }, { silent: [{ beat: 'ko', source: 'D34' }] })
  assert.deepEqual(beats.map((b) => b.silent), [null, 'D34'])
})

test('the draft\'s own silent beats: no version, no pick, no comment, and no span runs over them', () => {
  const live = { id: '1a', text: 't', template: 'live', bank: 'live', facts: [], span: ['a', 'b'] }
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [live] }, { label: 'b', versions: [] }, { label: 'q', versions: [] }, { label: 'w', versions: [], none: { comment: 'x', exact: false } }] }
  assert.deepEqual([...draftSilent(draft)], ['q'])
  assert.deepEqual([...silentLabels({ draft, facts: { silent: [{ beat: 'z', source: 'D34' }] } })], [['z', 'D34'], ['q', 'the draft']])
  assert.deepEqual([...draftSilent({ beats: 'broken' })], [])
})

test('what stops a run: a must-say line on a silent beat, a silent beat with a line or under a run-on line', () => {
  n = 0
  const beats = [beat('a', 4), beat('ko', 3, [], { silent: 'D34' }), beat('hook', 3, [], { silent: 'D35', voice: 'Line.' }), beat('cov', 3, [], { silent: 'D36', covered: true }), beat('q', 3, [], { voice: 'Its own line.' })]
  const p = silentProblems({ beats, silent: new Map([['q', 'the draft']]), must: [{ beat: 'ko', say: 'x' }, { beat: 'q', say: 'y' }, { beat: 'a', say: 'z' }] })
  assert.deepEqual(p, [
    '"hook" is silent on purpose (D35), and it has a line (the cut\'s or a pick)',
    '"cov" is silent on purpose (D36), and a line in the cut runs on over it',
    'a must-say line for "ko", which is silent on purpose (D34)',
    'a must-say line for "q", which is silent on purpose (the draft)',
  ])
  const items = momentsOf(beats)
  assert.equal(placeMustSay([{ beat: 'ko', say: 'x' }], items).lost[0].why, 'the beat is silent on purpose')
})

test('slots: a silent beat takes none; its old live versions go under --replace live, other versions block', () => {
  n = 0
  const beats = [beat('a', 4), beat('ko', 3, [], { silent: 'D34' }), beat('c', 4)]
  const items = momentsOf(beats)
  const live = (id, span) => ({ id, text: 't', template: 'live', bank: 'live', facts: [], span })
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [live('1a', ['a'])] }, { label: 'ko', versions: [live('2a', ['ko', 'c'])] }, { label: 'c', versions: [] }] }
  let plan = planSlots(draft, momentList(items), { silent: silentList(items) })
  assert.match(plan.problems[0], /"ko" is silent on purpose \(D34\), and it still has 1 version: --replace live/)
  plan = planSlots(draft, momentList(items), { replace: 'live', silent: silentList(items) })
  assert.deepEqual([plan.problems, plan.clear, plan.slots.map((s) => [s.label, s.id])], [[], ['ko'], [['a', '1a'], ['c', '3a']]])
  draft.beats[1].picked = '2a'
  draft.beats[1].words = 'ok'
  assert.match(planSlots(draft, momentList(items), { replace: 'live', silent: silentList(items) }).problems[0], /has a pick/)
})

const stand = () => {
  const calls = []
  const call = async ({ system, user }) => {
    calls.push({ system, user })
    if (system.startsWith('You are the narrator')) return `Line ${calls.filter((c) => c.system.startsWith('You are the narrator')).length}.`
    if (system.startsWith('You turn a planned')) return user.replace(/^Rewrite this:\n\n/, '')
    if (system.startsWith('You check')) return '{"problems":[]}'
    if (system.startsWith('You are a first-time viewer')) return '{"issues":[]}'
    return 'yes'
  }
  return { call, calls }
}

test('the run writes nothing on a silent beat, and the draft keeps it as a silent entry; an old span\'s leftover entry goes', async () => {
  n = 0
  const beats = [beat('a', 4, [fact('f1', 'x')]), beat('b', 4), beat('ko', 3, [], { silent: 'D34' }), beat('c', 4, [fact('f2', 'y')]), beat('d', 4)]
  const s = stand()
  const r = await liveRun({ beats, facts: { a: [fact('f1', 'x')], c: [fact('f2', 'y')], silent: [{ beat: 'ko', source: 'D34' }] }, style, call: s.call, today: '2026-12-09', about: 'x' })
  assert.equal(s.calls.filter((c) => c.system.startsWith('You are the narrator')).length, 2)
  assert.deepEqual(r.pieces.map((p) => [p.label, p.span]), [['a', ['a', 'b']], ['c', ['c', 'd']]])
  assert.ok(s.calls.every((c) => !c.user.includes('[ko]')), 'no piece is labelled with the silent beat')
  // the old draft had one live line over a, b, ko (and an empty entry for each): ko is silent now, b is under the new span
  const old = { id: '1a', text: 'Old.', template: 'live', bank: 'live', facts: ['f1'], span: ['a', 'b', 'ko', 'c'] }
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [old] }, { label: 'b', versions: [] }, { label: 'ko', versions: [] }, { label: 'c', versions: [] }, { label: 'gone-after', versions: [] }] }
  const { slots, clear } = planSlots(draft, momentList(r.items), { replace: 'live', silent: silentList(r.items) })
  const { draft: out } = withLive(draft, r, slots, { clear })
  assert.deepEqual(out.beats.map((b) => [b.label, b.versions.map((v) => v.span)]), [['a', [['a', 'b']]], ['b', []], ['ko', []], ['c', [['c', 'd']]], ['gone-after', []], ['d', []]])
  assert.deepEqual(validate('voice-draft', out), [])
  assert.deepEqual(draftProblems(out), [])
  assert.deepEqual([...draftSilent(out)], ['ko', 'gone-after'], 'an entry no old span ran over stays the owner\'s')
  // a leftover entry an old span ran over, that nothing covers now, is dropped
  const d2 = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [{ ...old, span: ['a', 'b', 'ko'] }] }, { label: 'b', versions: [] }, { label: 'ko', versions: [] }, { label: 'x', versions: [] }] }
  d2.beats[0].versions[0].span = ['a', 'x']
  const r2 = { ...r, pieces: [{ ...r.pieces[0], span: ['a'], version: { ...r.pieces[0].version, span: ['a'] } }], items: r.items }
  const out2 = withLive(d2, r2, [{ label: 'a', id: '1a', replaces: true }]).draft
  assert.deepEqual(out2.beats.map((b) => b.label), ['a', 'b', 'ko'], 'x was only under the replaced span')
})

test('lint, the picks and the pick page read a silent beat as silent; a line or a span on one is a warning', () => {
  n = 0
  const beats = [beat('a', 4, [fact('f1', 'x')]), beat('ko', 3, [], { silent: 'D34' }), beat('c', 4, [fact('f2', 'y')])]
  const v = (id, text, span) => ({ id, text, template: 'live', bank: 'live', facts: [id === '1a' ? 'f1' : 'f2'], ...(span ? { span } : {}) })
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [v('1a', 'Rex built it.', ['a'])] }, { label: 'ko', versions: [] }, { label: 'c', versions: [v('3a', 'Max won.', ['c'])] }] }
  const found = lintDraft({ draft, beats, bank: null })
  assert.deepEqual(found.filter((x) => !['bank-missing'].includes(x.id)).map((x) => x.id), [])
  // no draft entry at all for the silent beat: still not missing
  assert.ok(!lintDraft({ draft: { ...draft, beats: [draft.beats[0], draft.beats[2]] }, beats, bank: null }).some((x) => x.id === 'beat-missing'))
  const bad = { ...draft, beats: [{ label: 'a', versions: [v('1a', 'Rex built it.', ['a', 'ko'])] }, { label: 'ko', versions: [v('2a', 'Boom.')] }, draft.beats[2]] }
  assert.deepEqual(lintDraft({ draft: bad, beats, bank: null }).filter((x) => /silent/.test(x.id)).map((x) => [x.id, x.beat]), [['span-silent', 'a'], ['silent-line', 'ko']])
  // picks: a silent beat needs none; a span over one, or a pick on one, is a problem
  const picked = structuredClone(draft)
  picked.beats[0].picked = '1a'
  picked.beats[0].words = 'ok'
  assert.deepEqual(pickedCutLines(picked, beats), { lines: [{ label: 'a', voice: 'Rex built it.' }], problems: [] })
  const over = structuredClone(bad)
  Object.assign(over.beats[0], { picked: '1a', words: 'ok' })
  Object.assign(over.beats[1], { picked: '2a', words: 'ok' })
  assert.deepEqual(pickedCutLines(over, beats).problems, ['"a": its span runs over "ko", which is silent on purpose (D34)', '"ko" is silent on purpose (D34), and it has a picked line'])
  // the page shows it as silent, with where it was decided
  const tiles = pickView(draft, beats)
  assert.deepEqual(tiles.map((t) => [t.label, t.silent, t.silentBy]), [['a', false, null], ['ko', true, 'D34'], ['c', false, null]])
  const own = pickView({ ...draft, beats: [...draft.beats, { label: 'q', versions: [] }] }, [...beats, beat('q', 2)])
  assert.equal(own.at(-1).silentBy, 'the draft')
})

// the CLI, end to end in a temp video folder
const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
const FAKE = fileURLToPath(new URL('./fixtures/fake-model.mjs', import.meta.url))
const FACTS = { a: ['Rex built a power plant'], b: ['Max built a barracks'], c: [], d: ['Max lost the barracks'], e: ['Rex won the round'] }

function folder({ silent = [{ beat: 'c', source: 'D34' }], mustSay = null, draft = null } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-silent-')))
  const root = path.join(dir, 'video')
  const fake = path.join(dir, 'fake')
  fs.mkdirSync(root)
  fs.mkdirSync(fake)
  const put = (f, x) => fs.writeFileSync(path.join(root, f), typeof x === 'string' ? x : JSON.stringify(x))
  const labels = Object.keys(FACTS)
  put('video.json', { slug: 'v', title: 'Rex vs Max', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode: 'lines', style: 'building-games' }, models: { scriptWriter: 'default', factcheck: 'default' } })
  put('cut.json', { name: 'T', fps: 60, width: 1920, height: 1080, beats: labels.map((label) => ({ scene: 'S01', label, note: `${label} is on screen`, placeholder: 5 })) })
  put('voice-facts.json', { ...Object.fromEntries(labels.filter((l) => FACTS[l].length).map((l) => [l, FACTS[l].map((text, i) => ({ id: `${l}${i + 1}`, text, source: 'log' }))])), ...(silent ? { silent } : {}), ...(mustSay ? { mustSay } : {}) })
  if (draft) put('voice-draft.json', draft)
  const d = path.join(dir, 'Movies', 'voice-styles', 'building-games')
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, 'passages.json'), JSON.stringify({ version: 1, passages: [{ id: 'p001', situation: 'setup', channel: 'A', t: '1:00', sec: 30, words: 100, text: 'Plain real talk one, and so on.' }] }))
  const run = (...args) => {
    const r = spawnSync(process.execPath, [VOICE, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_MODEL_BIN: FAKE, FAKE_DIR: fake } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const calls = () => (fs.existsSync(path.join(fake, 'calls.jsonl')) ? fs.readFileSync(path.join(fake, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'))
  return { root, fake, put, run, calls, read }
}

test('--plan shows the silent beat and the moments split around it, calls nothing and writes nothing', () => {
  const f = folder()
  const r = f.run('live', '--plan')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /a: 2 beats, 10\.0 s, about 28 words \(cap 31\), 2 facts, takes 1a/)
  assert.match(r.out, /c: silent \(D34\), 5\.0 s, no words/)
  assert.match(r.out, /d: 2 beats, 10\.0 s, .*takes 4a/)
  assert.match(r.out, /2 moments over 4 beats, 1 silent; nothing was called/)
  assert.equal(f.calls().length, 0)
  assert.ok(!fs.existsSync(path.join(f.root, 'voice-draft.json')))
})

test('a run writes no words on the silent beat, no span crosses it, and lint, factcheck and picks accept it', () => {
  const f = folder()
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /live draft: 2 moments written to voice-draft\.json \(\d+ model calls\), 1 beat left silent/)
  const d = f.read('voice-draft.json')
  assert.deepEqual(d.beats.map((b) => [b.label, b.versions.map((v) => v.span)]), [['a', [['a', 'b']]], ['b', []], ['d', [['d', 'e']]], ['e', []], ['c', []]])
  assert.equal(f.calls().filter((c) => c.args[c.args.indexOf('--system-prompt') + 1].startsWith('You are the narrator')).length, 2)
  assert.ok(f.calls().every((c) => !c.user.includes('[c]')))
  assert.match(fs.readFileSync(path.join(f.root, 'voice-draft.live.md'), 'utf8'), /## Silent beats \(1\)[^]*- c, 5\.0 s \(D34\)/)
  const lint = f.run('lint')
  assert.equal(lint.code, 0, lint.err)
  assert.doesNotMatch(lint.out + lint.err, /beat-missing|silent|not a beat/)
  assert.equal(f.run('factcheck').code, 0)
  d.beats[0].picked = '1a'
  d.beats[0].words = 'ok'
  d.beats[2].picked = '4a'
  d.beats[2].words = 'ok'
  f.put('voice-draft.json', d)
  const picks = f.run('picks')
  assert.equal(picks.code, 0, picks.err)
  assert.deepEqual(JSON.parse(picks.out).lines.map((l) => [l.label, l.voiceSpan]), [['a', 1], ['d', 1]])
  assert.equal(picks.err, '')
  // the next run honours the draft's own silent entry even with the facts' list gone
  f.put('voice-facts.json', { a: [fact('a1', 'Rex built a power plant')], b: [fact('b1', 'Max built a barracks')], d: [fact('d1', 'Max lost the barracks')], e: [fact('e1', 'Rex won the round')] })
  const again = f.run('live', '--replace', 'live', '--plan')
  assert.equal(again.code, 0, again.err)
  assert.match(again.out, /c: silent \(the draft\), 5\.0 s, no words/)
})

test('a must-say line on a silent beat is refused before any call', () => {
  const f = folder({ mustSay: [{ beat: 'c', say: 'Boom.', exact: true, source: 'D25' }] })
  for (const args of [['live'], ['live', '--plan']]) {
    const r = f.run(...args)
    assert.equal(r.code, 1)
    assert.match(r.err, /a must-say line for "c", which is silent on purpose/)
  }
  assert.equal(f.calls().length, 0)
  assert.ok(!fs.existsSync(path.join(f.root, 'voice-draft.json')))
})

test('a silent entry already in the draft, with no facts list, is honoured', () => {
  const f = folder({ silent: null, draft: { version: 1, bankRead: [], beats: [{ label: 'c', versions: [] }] } })
  const r = f.run('live', '--plan')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /c: silent \(the draft\), 5\.0 s, no words/)
  assert.match(r.out, /2 moments over 4 beats, 1 silent/)
})

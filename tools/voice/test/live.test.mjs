// The live method (lib/live.mjs): moments, prompts, word targets, the run with a stand-in model, the slots in the draft. Never the real model.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { validate } from '../../core/lib/validate.mjs'
import { draftProblems } from '../lib/draft.mjs'
import { FIX_SYSTEM } from '../lib/factcheck.mjs'
import { FUNNY_SYSTEM, CAP_TOLERANCE, ISSUE_KINDS, MAX_MOMENT_BEATS, MUST_CHECK_SYSTEM, RESTORE_SYSTEM, TRIM_SYSTEM, capFor, coldFixPrompt, coldSystem, STORY_KINDS, coldPrompt, hasExact, normSay, placeMustSay, examplesOf, namePairs, saysName, stripMeta, liveReport, liveRun, momentList, momentPrompt, momentsOf, parseTalk, planSlots, readIssues, wordTargets, wordsFor, withLive, writerSystem } from '../lib/live.mjs'

const fact = (id, text, kind) => ({ id, text, source: 's', ...(kind ? { kind } : {}) })
let n = 0
const beat = (label, len, facts = [], extra = {}) => ({ beat: ++n, label, start: 0, sec: len, len, maxWords: Math.floor(len * 2.3), scene: '', note: `${label} on screen`, picture: label, voice: '', ownSound: false, covered: false, facts, ...extra })
const cut = () => {
  n = 0
  return [beat('a', 4, [fact('f1', 'Rex built a power plant')]), beat('b', 4, [fact('f2', 'Max built a barracks'), fact('f3', 'it took a minute')]), beat('c', 3, [fact('f4', 'Rex sent five tanks')]), beat('d', 4), beat('e', 12, [fact('f5', 'Max lost the barracks')])]
}
const style = { wpm: { min: 150, max: 170 } }

test('moments of about 10 s: a new one starts once the current one reaches 10 s, and each holds ALL the facts of its beats', () => {
  const items = momentsOf(cut())
  assert.deepEqual(items.map((i) => [i.label, i.span, i.secs]), [['a', ['a', 'b', 'c'], 11], ['d', ['d', 'e'], 16]])
  assert.deepEqual(items[0].facts.map((f) => f.id), ['f1', 'f2', 'f3', 'f4'])
  assert.deepEqual(items[0].notes, ['a on screen', 'b on screen', 'c on screen'])
  assert.equal(items[0].beat, 1)
})

test('a moment holds at most 9 beats, so its span is one a voiceSpan can run over', () => {
  n = 0
  const beats = Array.from({ length: 12 }, (_, i) => beat(`s${i}`, 0.5))
  assert.deepEqual(momentsOf(beats).map((i) => i.span.length), [MAX_MOMENT_BEATS, 3])
})

test('own sound, a covered beat, a line in the cut and a pick end a moment and are left alone; a line stays in the story as fixed', () => {
  n = 0
  const beats = [beat('a', 3, [fact('f1', 'x')]), beat('snd', 3, [], { ownSound: true }), beat('b', 3, [fact('f2', 'y')]), beat('hook', 3, [fact('f3', 'z')], { voice: 'The cut has this.' }), beat('cov', 3, [], { covered: true }), beat('p', 3, [fact('f4', 'w')]), beat('c', 3)]
  const items = momentsOf(beats, { picked: new Map([['p', 'The owner picked this.']]) })
  assert.deepEqual(items.map((i) => [i.kind, i.label]), [['moment', 'a'], ['moment', 'b'], ['fixed', 'hook'], ['fixed', 'p'], ['moment', 'c']])
  assert.equal(items[3].text, 'The owner picked this.')
  assert.equal(momentList(items).length, 3)
})

test('the writer reads the owner sample and about 5 passages that are not held out, never a held-out one', () => {
  const real = (i, extra = {}) => ({ id: `p${String(i).padStart(3, '0')}`, situation: 'build', channel: 'A', text: `${i === 3 ? 'oh wait look ' : ''}real talk number ${i}`, ...extra })
  const passages = [...Array.from({ length: 10 }, (_, i) => real(i + 1, i % 3 === 1 ? { holdout: true } : {})), { id: 'p011', situation: 'setup', channel: 'owner', owner: true, text: 'Honestly I tried it.' }]
  const ex = examplesOf(passages, 'The sample said aloud.')
  assert.equal(ex[0], 'The sample said aloud.')
  assert.ok(ex.includes('Honestly I tried it.'))
  assert.ok(ex.length <= 7 && ex.length >= 6)
  assert.equal(ex.filter((t) => /real talk/.test(t)).length, 5)
  assert.ok(ex.some((t) => /oh wait look/.test(t)), 'the most reacting one comes first')
  for (const held of [2, 5, 8]) assert.ok(!ex.some((t) => t.includes(`number ${held}`)), `p${held} is held out`)
  assert.match(writerSystem({ about: 'A video', examples: ex, rules: 'Rule: short.' }), /Rule: short\./)
})

test('words for a moment: its seconds at the style rate, never fewer than 4', () => {
  assert.equal(wordsFor(10, 160 / 60), 27)
  assert.equal(wordsFor(0.5, 2.6), 4)
})

test('the moment prompt carries every fact of the moment, the last 10 earlier facts, what was said, the notes and the length', () => {
  const [m1, m2] = momentsOf(cut())
  const earlier = { kind: 'moment', facts: Array.from({ length: 14 }, (_, i) => fact(`e${i}`, `earlier fact ${i}`)) }
  const p = momentPrompt({ item: m1, before: [earlier], said: ['First line.', 'Second line.'], words: 27 })
  for (const f of m1.facts) assert.ok(p.includes(f.text), f.text)
  assert.ok(p.includes('earlier fact 13') && p.includes('earlier fact 4') && !p.includes('earlier fact 3;'))
  assert.match(p, /don't tell these again as new/)
  assert.match(p, /First line\. Second line\./)
  assert.match(p, /Say about 27 words\./)
  assert.match(p, /a on screen \| b on screen/)
  assert.match(momentPrompt({ item: { ...m2, facts: [] }, before: [], said: [], words: 5 }), /none, just react to the picture/)
  assert.match(momentPrompt({ item: { ...m1, facts: [fact('f9', 'make it fly', 'owner')] }, before: [], said: [], words: 5 }), /\(your own message\) make it fly/)
})

test('word targets: 0.6x to 1.4x the field rate for the talk\'s length, from passages that are not held out', () => {
  const body = 'and so but just like really and so but and the thing is a lot of it\'s that '.repeat(60)
  const passages = [{ id: 'p1', text: body }, { id: 'p2', holdout: true, text: 'honestly '.repeat(5000) }]
  const t = wordTargets({ passages, words: 1000 })
  assert.match(t, /"and": \d+-\d+/)
  assert.match(t, /"a lot": \d+-\d+/)
  assert.match(t, /"honestly": at most 1/, 'a held-out passage is not counted')
  const and = t.match(/"and": (\d+)-(\d+)/)
  const rate = (1000 * 180) / (body.split(/\s+/).length - 0)
  assert.ok(Math.abs(Number(and[1]) - Math.round(rate * 0.6)) <= 4 && Math.abs(Number(and[2]) - Math.round(rate * 1.4)) <= 8, t)
  assert.equal(wordTargets({ passages: [{ id: 'p', text: 'few words' }], words: 100 }), '')
  assert.match(wordTargets({ passages: [], lexicon: { markers: { x: { so: 12.8, 'kind of': 1.7 } } }, words: 1000 }), /"so": 8-18, "kind of": 1-2/)
})

test('a talk read back by label; a lost or changed label gives null', () => {
  assert.deepEqual([...parseTalk('[a] One thing, then\nmore.\n[b] "Two."', ['a', 'b'])], [['a', 'One thing, then more.'], ['b', 'Two.']])
  assert.equal(parseTalk('[a] One.', ['a', 'b']), null)
  assert.equal(parseTalk('[a] One.\n[bb] Two.', ['a', 'b']), null)
  assert.deepEqual([...parseTalk('[R1 00:37 build /2] Two.\n[R1 00:37 build] One.', ['R1 00:37 build', 'R1 00:37 build /2'])], [['R1 00:37 build', 'One.'], ['R1 00:37 build /2', 'Two.']])
})

test('the cold reader\'s issues: a kind it does not know is odd; the kinds are the ones asked for', () => {
  assert.deepEqual(readIssues({ issues: [{ label: 'a', text: 't', kind: 'repeat', why: 'w' }, { label: 'b', text: 't', kind: 'weird', why: 'w' }, null] }).map((i) => i.kind), ['repeat', 'odd'])
  assert.deepEqual(readIssues({}), [])
  assert.deepEqual(ISSUE_KINDS, ['confusing', 'repeat', 'contradiction', 'jump', 'dull', 'dense', 'odd', 'order', 'merged', 'swapped', 'result', 'names', 'unclear'])
})

test('the cold reader reads an unclear line: the kind is kept, the prompt asks for it, and it goes to the wording fix', () => {
  const [i] = readIssues({ issues: [{ label: 'a', text: 'the showdown slot', kind: 'unclear', why: 'a project word nobody told you' }] })
  assert.equal(i.kind, 'unclear')
  assert.match(coldSystem('a test'), /unclear: shorthand, a project word nobody told you/)
  assert.match(coldSystem('a test'), /names\|unclear"/)
  assert.ok(!STORY_KINDS.includes('unclear'))
  const u = coldFixPrompt({ piece: { text: 'The showdown slot.', notes: [] }, facts: [], issues: [i] })
  assert.match(u, /project word nobody told you/)
})

test('the cold reader sees the whole talk in order with a screen note under each line, and the match log of every beat with facts', () => {
  const beats = cut()
  const facts = Object.fromEntries(beats.map((b) => [b.label, b.facts]))
  const [m1, m2] = momentsOf(beats)
  const text = coldPrompt({ pieces: [{ ...m1, text: 'First.' }, { ...m2, text: 'Second.' }], beats, facts })
  assert.ok(text.indexOf('[a] First.') < text.indexOf('[d] Second.'))
  assert.match(text, /\(on screen: a on screen \| b on screen \| c on screen\)/)
  assert.match(text, /\[b\] Max built a barracks \| it took a minute/)
  assert.doesNotMatch(text, /\[d\] \s*$/m)
})

// a stand-in for the model: answers by the kind of call, keeps every call
function stand({ cold = [], check = [], rewrite = null, writer: write = null, yesno = () => 'yes', restore = () => 'restored line', trim = () => 'Short now.', fix = () => 'Fixed piece.' } = {}) {
  const calls = []
  let writer = 0
  let checks = 0
  let colds = 0
  const call = async ({ system, user, model, effort }) => {
    calls.push({ system, user, model, effort })
    if (system.startsWith('You are the narrator')) return write ? write(++writer, user) : `Live line ${++writer} about it.`
    if (system.startsWith('You answer yes or no')) return yesno(user)
    if (system.startsWith('You put lines')) return restore(user)
    if (system.startsWith('You shorten')) return trim(user)
    if (system.startsWith('You turn a planned')) return rewrite ? rewrite(user) : user.replace(/^Rewrite this:\n\n/, '').replaceAll('Live line', 'Okay so line')
    if (system.startsWith('You are a first-time viewer')) return JSON.stringify({ issues: cold[colds++] ?? [] })
    if (system.startsWith('You check')) return JSON.stringify({ problems: check[checks++] ?? [] })
    if (system === FIX_SYSTEM) return fix(user)
    throw new Error(`unexpected call: ${system.slice(0, 30)}`)
  }
  return { call, calls }
}
const run = (s, { mustSay = null, ...over } = {}) => {
  const beats = cut()
  return liveRun({ beats, facts: { ...Object.fromEntries(beats.map((b) => [b.label, b.facts])), ...(mustSay ? { mustSay } : {}) }, style, call: s.call, today: '2026-12-09', about: '"Test video"', sample: 'Honestly I built it.', passages: [{ id: 'p1', text: 'a held out secret passage', holdout: true }, { id: 'p2', text: 'plain real talk and so on' }], rules: 'Short rules.', ...over })
}

test('the run: one writer call per moment in order, a rewrite, a check, a cold reader; held-out passages reach no call', async () => {
  const s = stand()
  const r = await run(s)
  const kinds = s.calls.map((c) => c.system.slice(0, 18))
  assert.deepEqual(kinds, ['You are the narrat', 'You are the narrat', 'You turn a planned', 'You check a voice-', 'You are a first-ti'])
  assert.ok(s.calls.every((c) => !c.system.includes('held out secret') && !c.user.includes('held out secret')))
  assert.match(s.calls[0].system, /Honestly I built it\./)
  assert.match(s.calls[0].system, /Short rules\./)
  assert.match(s.calls[1].user, /Live line 1 about it\./, 'the second moment knows what the first said')
  assert.match(s.calls[1].user, /Already happened earlier[^]*Rex sent five tanks/, 'and the facts it used')
  assert.deepEqual(r.pieces.map((p) => p.text), ['Okay so line 1 about it.', 'Okay so line 2 about it.'])
  assert.equal(r.rewrite.applied, true)
  assert.ok(s.calls.every((c) => c.model && c.effort))
  assert.match(s.calls[3].system, /score said more than once a minute/)
  assert.equal(r.calls, 5)
})

test('the rewrite keeps the first pass when it loses a label', async () => {
  const r = await run(stand({ rewrite: () => 'no labels here' }))
  assert.equal(r.rewrite.applied, false)
  assert.match(r.rewrite.why, /label/)
  assert.deepEqual(r.pieces.map((p) => p.text), ['Live line 1 about it.', 'Live line 2 about it.'])
})

test('the fact check fixes a flagged piece (at most 3 rounds) and the cold reader\'s wording kinds are fixed, jump and dull are not', async () => {
  const s = stand({
    check: [[{ label: 'a', id: 'm1', text: 'line 1', why: 'not in the facts' }], [], []],
    cold: [[
      { label: 'd', text: 'line 2', kind: 'confusing', why: 'who is it' },
      { label: 'a', text: 'line 1', kind: 'jump', why: 'no setup for the first fight' },
      { label: 'd', text: 'about', kind: 'dull', why: 'a flat stretch' },
      { label: 'nope', text: 'x', kind: 'odd', why: 'not a piece' },
    ]],
  })
  const r = await run(s)
  const fixCalls = s.calls.filter((c) => c.system === FIX_SYSTEM)
  assert.equal(fixCalls.length, 2, 'one for the fact check problem, one for the confusing line; none for jump or dull')
  assert.match(fixCalls[1].user, /A first-time viewer flagged/)
  assert.match(fixCalls[1].user, /who is it/)
  assert.doesNotMatch(fixCalls[1].user, /flat stretch|no setup/)
  assert.match(fixCalls[1].user, /Max lost the barracks/, 'its facts')
  assert.match(fixCalls[1].user, /d on screen/, 'its screen notes')
  assert.equal(r.coldFixed.length, 1)
  assert.deepEqual(r.story.map((i) => [i.label, i.kind]), [['a', 'jump'], ['d', 'dull']])
  assert.equal(r.cold.unmatched.length, 1)
  assert.equal(r.pieces[1].text, 'Fixed piece.')
  assert.match(r.pieces[0].version.note, /Story question: jump, no setup/)
  assert.equal(s.calls.filter((c) => c.system.startsWith('You check')).length, 3, 'a check, the check after its fix, and the check again after the viewer\'s fixes')
})

test('an unfixable check problem ends after 3 fix rounds and is reported', async () => {
  const bad = [{ label: 'a', id: 'm1', text: 'Fixed piece.', why: 'still wrong' }]
  const s = stand({ check: [bad, bad, bad, bad] })
  const r = await run(s)
  assert.equal(r.check.rounds, 3)
  assert.equal(r.check.last.length, 1)
})

test('a number the lint dislikes is fixed too', async () => {
  const s = stand({ rewrite: (u) => u.replace(/^Rewrite this:\n\n/, '').replace('Live line 1 about it.', 'It had two hundred twelve tanks.') })
  const r = await run(s)
  assert.equal(s.calls.filter((c) => c.system === FIX_SYSTEM).length >= 1, true)
  assert.equal(r.pieces[0].text, 'Fixed piece.')
})

test('nothing to write when every beat has a line', async () => {
  const s = stand()
  await assert.rejects(run(s, { picked: new Map(cut().map((b) => [b.label, 'x'])) }), /nothing to write/)
})

test('slots: the first free id of the beat, a full beat blocks, replace names a version, a pick is never touched', () => {
  n = 0
  const moments = momentList(momentsOf(cut()))
  const v = (id, bank = 'b001') => ({ id, text: 't', template: 't', bank, facts: ['f1'] })
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [v('1a'), v('1b'), v('1c', 'live')] }, { label: 'd', versions: [v('4a')] }] }
  let plan = planSlots(draft, moments)
  assert.match(plan.problems[0], /"a" already has 3 versions/)
  assert.deepEqual(plan.slots, [{ label: 'd', id: '4b', replaces: false }])
  plan = planSlots(draft, moments, { replace: new Set(['1b']) })
  assert.deepEqual(plan.slots, [{ label: 'a', id: '1b', replaces: true }, { label: 'd', id: '4b', replaces: false }])
  plan = planSlots(draft, moments, { replace: 'live' })
  assert.deepEqual(plan.slots.map((s) => [s.label, s.id, s.replaces]), [['a', '1c', true], ['d', '4b', false]])
  draft.beats[1].picked = '4a'
  assert.match(planSlots(draft, moments, { replace: 'live' }).problems[0], /"d" has a pick/)
  assert.deepEqual(planSlots({ version: 1, bankRead: [], beats: [] }, moments).slots.map((s) => s.id), ['1a', '4a'])
})

test('the live lines go in as versions with a span, silent entries for the beats they cover; bank versions and picks stay', async () => {
  const r = await run(stand())
  const v = (id) => ({ id, text: 'Bank line.', template: 't', bank: 'b001', facts: ['f1'] })
  const draft = { version: 1, bankRead: ['x'], beats: [{ label: 'a', versions: [v('1a'), v('1c')] }, { label: 'b', picked: '2a', words: 'ok', versions: [v('2a'), v('2b')] }] }
  const { slots } = planSlots(draft, momentList(r.items))
  const { draft: out, put } = withLive(draft, r, slots)
  assert.deepEqual(put, [{ label: 'a', id: '1b' }, { label: 'd', id: '4a' }])
  const a = out.beats.find((b) => b.label === 'a')
  assert.deepEqual(a.versions.map((x) => x.id), ['1a', '1b', '1c'])
  assert.deepEqual(a.versions[1], { id: '1b', text: 'Okay so line 1 about it.', template: 'live', bank: 'live', method: 'live', facts: ['f1', 'f2', 'f3', 'f4'], span: ['a', 'b', 'c'] })
  assert.equal(out.beats.find((b) => b.label === 'b').picked, '2a')
  assert.deepEqual(out.beats.find((b) => b.label === 'c'), { label: 'c', versions: [] })
  assert.deepEqual(out.beats.map((b) => b.label), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(validate('voice-draft', out), [])
  assert.deepEqual(draftProblems(out), [])
  assert.deepEqual(draft.beats.length, 2, 'the draft given is not changed')
})

test('the report names the fact check, the viewer and the story questions for the owner', async () => {
  const r = await run(stand({ cold: [[{ label: 'a', text: 'line 1', kind: 'jump', why: 'no setup' }]] }))
  const slots = [{ label: 'a', id: '1a' }, { label: 'd', id: '4a' }]
  const t = liveReport(r, { file: 'voice-draft.json', today: '2026-12-09', model: 'm', style: 's', slots, replaced: [] })
  assert.match(t, /## Story questions for the owner \(1\)/)
  assert.match(t, /a \(jump\): "line 1" \(no setup\)/)
  assert.match(t, /Nothing was changed for them/)
  assert.match(t, /## Fact check/)
  assert.match(t, /1a a \(\+2 beats\), 11\.0 s/)
})

// must-say lines (voice-facts.json "mustSay"), the word cap, the wording lint and the names the viewer flags

const said = (r) => r.pieces.map((p) => p.text)
const of = (s, start) => s.calls.filter((c) => c.system.startsWith(start))

test('an exact must-say line: compared without case, punctuation or apostrophes', () => {
  assert.equal(normSay("Nobody touches the controls, I built the bot!"), ' nobody touches the controls i built the bot ')
  assert.ok(hasExact('So yeah. nobody touches the controls; I built the BOT, okay', 'Nobody touches the controls, I built the bot.'))
  assert.ok(hasExact("it's fine", 'Its fine'))
  assert.ok(!hasExact('Nobody touches it. I built the bot.', 'Nobody touches the controls, I built the bot.'))
  assert.ok(!hasExact('a botany', 'bot'), 'whole words only')
})

test('must-say lines land on the moment whose span holds their beat; a beat with a line is checked, one in no moment is lost', () => {
  n = 0
  const beats = [beat('a', 3), beat('b', 3), beat('hook', 3, [], { voice: 'I built the bot.' }), beat('snd', 3, [], { ownSound: true })]
  const items = momentsOf(beats)
  const must = [{ beat: 'b', say: 'x', exact: true, source: 'D1' }, { beat: 'hook', say: 'I built the bot', exact: true, source: 'D2' }, { beat: 'snd', say: 'y', exact: false, source: 'D3' }]
  const p = placeMustSay(must, items)
  assert.deepEqual([...p.at].map(([l, ms]) => [l, ms.map((m) => m.say)]), [['a', ['x']]])
  assert.deepEqual(p.fixed.map((m) => [m.beat, m.text]), [['hook', 'I built the bot.']])
  assert.deepEqual(p.lost.map((m) => m.beat), ['snd'])
})

test('the writer is told the must-say line word for word, the rewrite keeps it, and a pass that drops it gets a put-back call', async () => {
  const line = 'Nobody touches the controls, I built the bot.'
  const s = stand({
    writer: (i) => (i === 1 ? `Okay. ${line} Rex built a power plant.` : `Live line ${i} about it.`),
    rewrite: (u) => u.replace(/^Rewrite this:\n\n/, '').replace(line, 'Nobody plays.'),
    restore: (u) => {
      assert.match(u, /word for word: "Nobody touches the controls, I built the bot\."/)
      assert.match(u, /At most 34 words\./)
      return `Okay. ${line} Rex built a power plant.`
    },
  })
  const r = await run(s, { mustSay: [{ beat: 'b', say: line, exact: true, source: 'D25' }] })
  assert.match(of(s, 'You are the narrator')[0].user, /You must say this here[^]*word for word: "Nobody touches the controls, I built the bot\."/)
  assert.doesNotMatch(of(s, 'You are the narrator')[1].user, /You must say/)
  assert.match(of(s, 'You turn a planned')[0].system, /- a: word for word, "Nobody touches the controls, I built the bot\."/)
  assert.match(of(s, 'You turn a planned')[0].system, /No piece runs over its word cap: a 34; d 49\./)
  assert.equal(of(s, 'You put lines').length, 1)
  assert.ok(said(r)[0].includes(line))
  assert.equal(r.pieces[0].version.text, said(r)[0], 'the version has it too')
  assert.deepEqual(r.must.lines.map((l) => [l.beat, l.piece, l.state, l.stage]), [['b', 'a', 'restored', 'rewrite']])
  assert.deepEqual(r.must.failed, [])
  assert.equal(of(s, 'You answer yes or no').length, 0, 'an exact line needs no model to check')
  // the fact check holds it as the owner's approved words, and its fix is told to keep it
  assert.match(of(s, 'You check')[0].user, /the owner approved this to be said: Nobody touches the controls/)
})

test('a fix that drops a must-say line puts it back; the fix call is told to keep it', async () => {
  const line = 'I built the bot.'
  const s = stand({
    writer: (i) => (i === 1 ? `Rex built it. ${line}` : `Live line ${i} about it.`),
    check: [[{ label: 'a', id: 'm1', text: 'Rex built it', why: 'not in the facts' }], [], []],
    fix: () => 'Rex built a power plant.',
    restore: () => `Rex built a power plant. ${line}`,
  })
  const r = await run(s, { mustSay: [{ beat: 'a', say: line, exact: true, source: 'D25' }] })
  assert.match(s.calls.find((c) => c.system === FIX_SYSTEM).user, /Keep these in the piece:\n- word for word: "I built the bot\."/)
  assert.equal(r.must.lines[0].state, 'restored')
  assert.equal(r.must.lines[0].stage, 'fact check')
  assert.ok(said(r)[0].endsWith(line))
})

test('a must-say line still missing after the put-back is a failure, in the report as MISSING', async () => {
  const s = stand({ restore: () => 'Still not there.' })
  const r = await run(s, { mustSay: [{ beat: 'e', say: 'Max is done.', exact: true, source: 'D9' }, { beat: 'gone', say: 'x', exact: true, source: 'D10' }] })
  assert.deepEqual(r.must.failed.map((l) => [l.beat, l.stage]), [['e', 'fact check'], ['gone', 'placing']], 'lost at the last hold that ran')
  assert.equal(of(s, 'You put lines').length, 3, 'a put-back after the live pass, the rewrite and the fact check')
  assert.equal(r.must.failed.find((l) => l.beat === 'e').state, 'missing')
  const t = liveReport(r, { file: 'voice-draft.json', today: '2026-12-09', model: 'm', style: 's', slots: [], replaced: [] })
  assert.match(t, /## Must-say lines \(2, 2 MISSING\)/)
  assert.match(t, /- e \(in d\), exact, D9: "Max is done\.": MISSING \(lost at the/)
  assert.match(t, /- gone, exact, D10: "x": MISSING \(lost at the placing: the beat is in no moment/)
})

test('a must-say point is checked by a yes-or-no call, once per text, and put back on a no', async () => {
  let asked = 0
  const s = stand({
    yesno: (u) => {
      asked++
      assert.match(u, /^Point: the bot was built by me/)
      return /restored line/.test(u) ? 'Yes.' : 'no'
    },
  })
  const r = await run(s, { mustSay: [{ beat: 'c', say: 'the bot was built by me', source: 'D25' }] })
  assert.ok(of(s, 'You answer yes or no').every((c) => c.system === MUST_CHECK_SYSTEM))
  assert.equal(of(s, 'You put lines').length, 1, 'the writer missed it, then it stays once put back')
  assert.equal(of(s, 'You put lines')[0].system, RESTORE_SYSTEM)
  assert.match(of(s, 'You put lines')[0].user, /- the point: the bot was built by me/)
  assert.equal(r.must.lines[0].exact, false)
  assert.equal(r.must.lines[0].state, 'restored')
  assert.deepEqual(r.must.failed, [])
  assert.equal(asked, 2, 'the same text is not asked twice')
})

test('a must-say line on a beat that has a picked line counts when that line says it, with no call', async () => {
  const s = stand()
  const r = await run(s, { picked: new Map([['d', 'Max lost it. I built the bot.']]), mustSay: [{ beat: 'd', say: 'I built the bot', exact: true, source: 'D1' }] })
  assert.deepEqual(r.must.lines.map((l) => [l.beat, l.state]), [['d', 'said']])
  assert.equal(of(s, 'You put lines').length, 0)
})

test('the word cap: seconds at the style top speed plus 10%', () => {
  assert.equal(CAP_TOLERANCE, 0.1)
  assert.equal(capFor(11.5, { wpm: { min: 150, max: 170 } }), 35)
  assert.equal(capFor(10, { wpm: { min: 150, max: 170 } }), 31)
  assert.equal(capFor(0.5, { wpm: { min: 150, max: 170 } }), 4)
})

test('the writer is told the cap; a piece over it is trimmed last, keeping its must-say line; one still over is listed', async () => {
  const long = (k) => Array.from({ length: k }, (_, i) => `w${i}`).join(' ')
  const s = stand({
    writer: (i) => (i === 1 ? `${long(60)} I built the bot.` : long(80)),
    trim: (u) => (/Piece \(\d+ words\): w0/.test(u) && /I built the bot/.test(u) && !/w79/.test(u) ? 'Short now, I built the bot.' : long(70)),
  })
  const r = await run(s, { mustSay: [{ beat: 'a', say: 'I built the bot', exact: true, source: 'D25' }] })
  assert.match(of(s, 'You are the narrator')[0].user, /Aim for about 29 words and never more than 34/)
  const trims = of(s, 'You shorten')
  assert.ok(trims.every((c) => c.system === TRIM_SYSTEM))
  assert.match(trims[0].user, /word for word: "I built the bot"/)
  assert.match(trims[0].user, /At most 34 words\./)
  assert.equal(said(r)[0], 'Short now, I built the bot.')
  assert.deepEqual(r.caps.trimmed.map((t) => [t.label, t.cap]), [['a', 34], ['d', 49]])
  assert.deepEqual(r.caps.over, [], 'what the trims leave over is cut at the cap')
  assert.deepEqual(r.caps.hardTrimmed.map((o) => [o.label, o.cap]), [['d', 49]])
  assert.equal(trims.length, 3, 'a and d once, d again: two rounds at most')
  assert.deepEqual(r.must.failed, [])
  const t = liveReport(r, { file: 'voice-draft.json', today: '2026-12-09', model: 'm', style: 's', slots: [], replaced: [] })
  assert.match(t, /## Word caps \(2 trimmed, 0 still over\)/)
})

test('a name twice in a sentence and talk about the edit go through the fix, with a reason that says "it"', async () => {
  const s = stand({ rewrite: (u) => u.replace(/^Rewrite this:\n\n/, '').replace('Live line 1 about it.', "Max sends Max's tanks.").replace('Live line 2 about it.', "We're slowing it down here for the ending.") })
  const r = await run(s)
  const fixes = s.calls.filter((c) => c.system === FIX_SYSTEM)
  assert.equal(fixes.length, 2)
  assert.match(fixes.map((c) => c.user).join('\n'), /"Max" twice in one sentence; name it once, then say "it" or "its"/)
  assert.match(fixes.map((c) => c.user).join('\n'), /"slowing it down" talks about the edit/)
  assert.match(FIX_SYSTEM, /never about the edit/)
  assert.deepEqual(said(r), ['Fixed piece.', 'Fixed piece.'])
  assert.deepEqual(r.lint, [])
})

test('the writer and the viewer fix are told: name once, then it; no talk about the edit', () => {
  const sys = writerSystem({ about: 'A video', examples: [] })
  assert.match(sys, /never the same name twice in one sentence/)
  assert.match(sys, /never describe the editing \("we're slowing it down", "slow motion"/)
  const [m] = momentsOf(cut())
  const u = coldFixPrompt({ piece: { ...m, text: 'Rex x.' }, facts: [], issues: [{ text: 'laser tower', why: 'a sentry gun before', kind: 'names', use: 'sentry gun' }] })
  assert.match(u, /"laser tower": a sentry gun before \(call it "sentry gun", the name the facts use\)/)
  assert.match(u, /name each AI once in a sentence and say "it" or "its" after/)
})

test('the viewer lists a thing named two ways as names, with the name to use; it is fixed, not a story question', async () => {
  assert.deepEqual(readIssues({ issues: [{ label: 'd', text: 'laser tower', kind: 'names', why: 'w', use: 'sentry gun' }] }), [{ label: 'd', text: 'laser tower', kind: 'names', why: 'w', use: 'sentry gun' }])
  const s = stand({ cold: [[{ label: 'd', text: 'laser tower', kind: 'names', why: 'a sentry gun earlier', use: 'sentry gun' }]] })
  const r = await run(s)
  assert.match(of(s, 'You are a first-time viewer')[0].system, /"sentry gun" in one line and a "laser tower" in another \(names/)
  assert.match(s.calls.find((c) => c.system === FIX_SYSTEM).user, /call it "sentry gun"/)
  assert.equal(r.coldFixed.length, 1)
  assert.deepEqual(r.story, [])
})

test('the video\'s voice.terms are held in the fact check\'s lint, and the run takes them', async () => {
  const s = stand({ rewrite: (u) => u.replace(/^Rewrite this:\n\n/, '').replace('Live line 1 about it.', 'Rex lost the laser tower.') })
  await run(s, { terms: [{ say: 'sentry gun', not: ['laser tower'] }] })
  assert.match(s.calls.find((c) => c.system === FIX_SYSTEM).user, /"laser tower" is "sentry gun" in this video/)
})

test('a rewrite reply with a note keeps the piece before it; the run lists every reply it threw out', async () => {
  const s = stand({ rewrite: (u) => u.replace(/^Rewrite this:\n\n/, '').replace('Live line 1 about it.', 'Okay so line 1. [Note: kept short]') })
  const r = await run(s)
  assert.equal(r.pieces[0].text, 'Live line 1 about it.')
  assert.equal(r.pieces[1].text, 'Live line 2 about it.')
  assert.deepEqual(r.rejected.map((x) => [x.label, x.stage]), [['a', 'rewrite']])
  assert.match(liveReport(r, { file: 'voice-draft.json', today: '2026-12-09', model: 'm', style: 's', slots: [], replaced: [] }), /## Model replies thrown out \(1\)\n[^]*- a, rewrite: holds "\[Note: kept short\]"/)
})

test('name pairs from the viewer: "not" or a short text; a name inside the other is not counted', () => {
  assert.deepEqual(namePairs([
    { label: 'c', kind: 'names', text: 'It pulls back under the Laser tower.', use: 'sentry gun', not: 'Laser tower' },
    { label: 'd', kind: 'names', text: 'laser tower', use: 'sentry gun' },
    { label: 'e', kind: 'names', text: 'a long sentence with no other name in it', use: 'sentry gun' },
    { label: 'f', kind: 'odd', text: 'x', use: 'y' },
  ]), [{ use: 'sentry gun', not: 'Laser tower', labels: ['c', 'd'] }])
  assert.equal(saysName('the sentry gun falls', 'gun', 'sentry gun'), false)
  assert.equal(saysName('two sentry guns', 'sentry gun'), true)
  assert.equal(stripMeta('Rex won. [Note: 3 words] (Note: kept)'), 'Rex won.')
})

// ---- the funny pass ----------------------------------------------------------------------------------------------------

const framed = () => {
  const root = mkdtempSync(join(tmpdir(), 'yt-funny-'))
  const src = ['s', 'm', 'e'].map((x) => `${x}.png`)
  for (const f of src) writeFileSync(join(root, f), 'x')
  return { root, src }
}
const funnyRun = async ({ funnyText = 'The tank just sits there, proud of itself.', over = {}, withFrames = true } = {}) => {
  const { root, src } = framed()
  const s = stand()
  const call = async (o) => {
    if (o.system === FUNNY_SYSTEM) {
      s.calls.push({ ...o, funny: true })
      return typeof funnyText === 'function' ? funnyText(o) : funnyText
    }
    return s.call(o)
  }
  const beats = cut()
  const facts = Object.fromEntries(beats.map((b) => [b.label, b.facts]))
  if (withFrames) beats[0].facts = facts.a = [...facts.a, { id: 'p1', text: 'a tank in a field', source: src, kind: 'picture' }]
  const r = await liveRun({ beats, facts, style, call, today: '2026-12-15', about: '"Test video"', root, ...over })
  return { r, s, beats }
}

test('the funny pass: one call per moment with frames, with the images, the line and the facts; the version joins the beat and the main line stays', async () => {
  const { r, s } = await funnyRun()
  const fc = s.calls.filter((c) => c.funny)
  assert.equal(fc.length, 1, 'only the moment that has frames is asked')
  assert.equal(fc[0].images.length, 3)
  assert.match(fc[0].user, /The line now: Okay so line 1 about it\./)
  assert.match(fc[0].user, /Max built a barracks/)
  assert.equal(r.pieces[0].text, 'Okay so line 1 about it.', 'it never replaces the main line')
  assert.deepEqual(r.funnies.map((f) => [f.label, f.version.text]), [['a', 'The tank just sits there, proud of itself.']])
  const draft = { version: 1, bankRead: ['x'], beats: [{ label: 'a', versions: [] }] }
  const { slots } = planSlots(draft, momentList(r.items))
  const { draft: out, put } = withLive(draft, r, slots)
  assert.deepEqual(put, [{ label: 'a', id: '1a' }, { label: 'd', id: '4a' }, { label: 'a', id: '1b', funny: true }])
  const a = out.beats.find((b) => b.label === 'a')
  assert.deepEqual(a.versions.map((x) => x.text), ['Okay so line 1 about it.', 'The tank just sits there, proud of itself.'])
  assert.match(a.versions[1].note, /Funny pass/)
  assert.deepEqual(validate('voice-draft', out), [])
})

test('the funny pass is off with funny: false, and skips a moment with no frames', async () => {
  const off = await funnyRun({ over: { funny: false } })
  assert.equal(off.s.calls.filter((c) => c.funny).length, 0)
  assert.deepEqual(off.r.funnies, [])
  const none = await funnyRun({ withFrames: false })
  assert.equal(none.s.calls.filter((c) => c.funny).length, 0)
})

test('the funny pass leaves out a reply that repeats the line, runs over the cap or holds a note; a full beat takes no funny version', async () => {
  assert.deepEqual((await funnyRun({ funnyText: 'Okay so line 1 about it.' })).r.funnies, [])
  const long = Array.from({ length: 80 }, () => 'word').join(' ')
  const l = await funnyRun({ funnyText: long })
  assert.deepEqual(l.r.funnies, [])
  assert.ok(l.r.rejected.some((x) => x.stage === 'funny pass'))
  assert.deepEqual((await funnyRun({ funnyText: 'Funny one [note: ha]' })).r.funnies, [])
  const { r } = await funnyRun()
  const v = (id) => ({ id, text: `Bank ${id}.`, template: 't', bank: 'b001', facts: ['f1'] })
  const draft = { version: 1, bankRead: ['x'], beats: [{ label: 'a', versions: [v('1a'), v('1c'), v('1d')] }] }
  const { slots } = planSlots(draft, momentList(r.items), { replace: new Set(['1a']) })
  const { draft: out } = withLive(draft, r, slots)
  assert.equal(out.beats.find((b) => b.label === 'a').versions.length, 3)
})

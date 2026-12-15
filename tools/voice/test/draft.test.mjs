// The lint of a voice draft: what it warns about, and what it leaves alone. Warnings only; the owner picks.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { validate } from '../../core/lib/validate.mjs'
import { draftProblems, lintDraft } from '../lib/draft.mjs'
import { bankParts } from '../lib/bank.mjs'

const OPENING = { bannedPhrases: ["it's worth noting"], bannedPatterns: [] }
const QUOTE = 'Why is your crafting table at the bottom? Oh boy. Very strategic.'
const facts = [{ id: 'f1', text: 'it broke', source: 's' }, { id: 'f2', text: 'x', source: 's' }, { id: 'f3', text: 'y', source: 's' }]
const beat = (label, i = 0, sec = 20) => ({ beat: i + 1, label, start: i * sec, sec, maxWords: Math.floor(sec * 2.3), ownSound: false, covered: false, voice: '', facts })
const version = (id, text, o = {}) => ({ id, text, template: 't', bank: 'b001', facts: ['f1'], ...o })

// a one-beat, 20 s draft with two versions; only version a is under test
function one(text, o = {}) {
  const bank = o.bank === null ? null : [{ key: 'b001', situation: 'x', quote: o.quote ?? QUOTE }]
  const bankRead = o.bankRead ?? (bank ? bankParts(bank).map((p) => p.code) : [])
  const a = version('1a', text, { ...(o.facts ? { facts: o.facts } : {}), ...(o.key ? { bank: o.key } : {}) })
  return {
    draft: { version: 1, bankRead, beats: [{ label: o.label ?? 'a', versions: [a, version('1b', 'The flap is gone.')], ...(o.picked ? { picked: '1a', words: 'yes' } : {}), ...(o.edited ? { edited: o.edited } : {}) }] },
    beats: [beat('a')], bank, opening: OPENING,
  }
}
const run = (text, o = {}) => lintDraft(one(text, o)).map((w) => w.id)
function many(n, text) {
  const beats = Array.from({ length: n }, (_, i) => beat(`l${i}`, i))
  return { beats, bank: [{ key: 'b001', situation: 'x', quote: QUOTE }], opening: OPENING, draft: { version: 1, bankRead: bankParts([{ key: 'b001', situation: 'x', quote: QUOTE }]).map((p) => p.code), beats: beats.map((b, i) => ({ label: b.label, versions: [version(`${i + 1}a`, text(i)), version(`${i + 1}b`, 'The flap is gone.')] })) } }
}

test('a clean line has no warnings', () => assert.deepEqual(run('It broke, and the flap is gone.'), []))

test('a short sentence lifted from the bank', () => assert.ok(run('Only down. Very strategic.').includes('copied-sentence')))

test('a comma does not hide a lifted sentence', () => {
  assert.ok(run('Only down, very strategic.').includes('copied-sentence'))
  assert.ok(!run('Only down, very strategic move.').includes('copied-sentence'))
})

test('one common word as a sentence is not a copy', () => assert.deepEqual(run('Right. It broke.', { quote: 'Right. And then it went.' }), []))

test('eight words in a row from one quote', () => {
  assert.ok(run('so why is your crafting table at the bottom', {}).includes('copied-words'))
  assert.ok(!run('why is your crafting table at the top', {}).includes('copied-words'))
})

test('curly quotes and case do not hide a copy', () => assert.ok(run('DON’T stop me now I am going home, again', { quote: "don't stop me now i am going home" }).includes('copied-words')))

test('a bank key that does not exist', () => assert.ok(run('It broke.', { key: 'b999' }).includes('unknown-bank')))

test('a line with no fact', () => assert.ok(run('It broke.', { facts: [] }).includes('no-fact')))

test('a fact id that is not on the beat', () => assert.ok(run('It broke.', { facts: ['f9'] }).includes('unknown-fact')))

test('47 words in 20 s is too fast, 46 is not', () => {
  assert.ok(run(Array(47).fill('a').join(' ')).includes('too-fast'))
  assert.ok(!run(Array(46).fill('a').join(' ')).includes('too-fast'))
})

test('the third look in ten beats, and not the second', () => {
  const openers = (n) => lintDraft(many(10, (i) => (i < n ? 'And look at it.' : 'It broke.'))).filter((w) => w.id === 'opener').length
  assert.equal(openers(3), 1)
  assert.equal(openers(2), 0)
})

test('openers are counted in the lines the owner picked or edited, across letters', () => {
  const d = many(6, () => 'It broke.')
  d.draft.beats.forEach((b, i) => {
    const v = b.versions[i % 2]
    v.text = 'Look at it.'
    Object.assign(b, { picked: v.id, words: 'yes' })
  })
  d.draft.beats.forEach((b, i) => { if (i > 1 && i % 2) b.versions[1].text = 'It broke.' })
  d.draft.beats.forEach((b, i) => { if (i > 1 && i % 2) b.edited = 'Look at it.' })
  const found = lintDraft(d).filter((w) => w.id === 'opener')
  assert.deepEqual(found.map((w) => w.beat), ['l2', 'l3', 'l4', 'l5'])
})

test('three looks further apart than ten beats are fine', () => assert.equal(lintDraft(many(21, (i) => (i % 10 === 0 ? 'Look at it.' : 'It broke.'))).filter((w) => w.id === 'opener').length, 0))

test('time words and clock times', () => {
  for (const t of ['It took a week.', 'Three hours later it broke.', 'At 21:45 it broke.', 'Yesterday it broke.', 'By 9 pm it broke.']) assert.ok(run(t).includes('time-word'), t)
  assert.ok(!run('It is daylight in there.').includes('time-word'))
})

test('a stock phrase and an em-dash', () => {
  assert.ok(run("It's worth noting it broke.").includes('stock'))
  assert.ok(run('It broke — again.').includes('em-dash'))
})

test('a placeholder warns only once it is picked', () => {
  assert.ok(!run('We dropped it because [why].').includes('placeholder'))
  assert.ok(run('We dropped it because [why].', { picked: true }).includes('placeholder'))
})

test('an owner edit is what gets checked for a placeholder, and it is free of the copy and fact checks', () => {
  assert.ok(!run('We dropped it because [why].', { picked: true, edited: 'We dropped it.' }).includes('placeholder'))
  assert.ok(!run('It broke.', { picked: true, edited: 'Very strategic.' }).includes('copied-sentence'))
})

test('a part code that was not handed back', () => assert.ok(run('It broke.', { bankRead: [] }).includes('bank-not-read')))

test('no bank still lints the rest', () => {
  assert.deepEqual(run('It broke.', { bank: null }), ['bank-missing'])
  assert.deepEqual(run('It took a week.', { bank: null }).sort(), ['bank-missing', 'time-word'])
})

test('a beat the cut no longer has, and a beat the draft lacks', () => assert.deepEqual(run('It broke.', { label: 'old' }).sort(), ['beat-gone', 'beat-missing']))

test('own-sound and covered beats, and beats left silent on purpose, are not missing', () => {
  const d = one('It broke.')
  d.beats.push({ ...beat('b', 1), ownSound: true }, { ...beat('c', 2), covered: true }, beat('d', 3))
  d.draft.beats.push({ label: 'd', versions: [] })
  assert.deepEqual(lintDraft(d), [])
})

test('every warning names its beat and version', () => {
  const [w] = lintDraft(one('It took a week.'))
  assert.deepEqual([w.beat, w.version, w.id], ['a', '1a', 'time-word'])
  assert.match(w.detail, /week/)
})

test('the schema takes a good draft and refuses a pick without the owner\'s words', () => {
  assert.deepEqual(validate('voice-draft', one('It broke.').draft), [])
  assert.deepEqual(validate('voice-draft', one('It broke.', { picked: true }).draft), [])
  const d = one('It broke.', { picked: true }).draft
  delete d.beats[0].words
  assert.ok(validate('voice-draft', d).length)
  const single = one('It broke.').draft
  single.beats[0].versions.pop()
  assert.ok(validate('voice-draft', single).length)
})

test('a pick that is not one of the versions, and a label twice, are problems', () => {
  const d = one('It broke.', { picked: true }).draft
  d.beats[0].picked = '9z'
  assert.deepEqual(draftProblems(d), ['beat "a": picked "9z" is not one of its versions'])
  const twice = one('It broke.').draft
  twice.beats.push(structuredClone(twice.beats[0]))
  assert.ok(draftProblems(twice).includes('two beats are labelled "a"'))
})

test('a version id may come back on another beat, not on its own', () => {
  const d = one('It broke.').draft
  d.beats.push({ label: 'b', versions: structuredClone(d.beats[0].versions) })
  assert.deepEqual(draftProblems(d), [])
  d.beats[1].versions[1].id = '1a'
  assert.deepEqual(draftProblems(d), ['beat "b": version id "1a" is used twice'])
})

test('the facts schema takes a good file and refuses a fact with no source', () => {
  assert.deepEqual(validate('voice-facts', { a: [{ id: 'f1', text: 'x', source: 's', kind: 'owner' }] }), [])
  assert.ok(validate('voice-facts', { a: [{ id: 'f1', text: 'x' }] }).length)
})

test('a version with the id of the line picked for another beat is named; the pick itself is not', () => {
  const d = many(2, () => 'It broke.')
  d.draft.beats[0].picked = '1a'
  d.draft.beats[1].versions[0].id = '1a'
  assert.deepEqual(lintDraft(d).filter((w) => w.id === 'old-pick-id').map((w) => [w.beat, w.version]), [['l1', '1a']])
  d.draft.beats[1].picked = '1a'
  assert.deepEqual(lintDraft(d).filter((w) => w.id === 'old-pick-id'), [])
})

test('by ear: a version with a gapped gag list or a verbless piece is warned about, a whole sentence is not', async () => {
  const { lintLines } = await import('../lib/draft.mjs')
  const ear = { fragmentPctMax: 20, fragmentMinSentences: 10, gagSubjectsMin: 3 }
  const ids = (text) => lintDraft({ ...one(text), ear }).map((w) => w.id)
  const gag = ids('You tape your mouse to a fan, he brings a woodpecker, and she, a drill.')
  assert.ok(gag.includes('gag-list') && gag.includes('gapped-clause'))
  assert.ok(!ids('Day one. No work got done.').includes('fragment'), 'one fragment in a line never fails it')
  assert.ok(!ids('Day one. Two hands. Round three.').includes('fragment'), 'even a line of only fragments')
  assert.ok(ids('Hers waves on a string.').includes('bare-possessive'))
  const clean = ids('By lunch the new guy has taped his mouse to a desk fan.')
  for (const id of ['fragments', 'gag-list', 'gapped-clause', 'bare-possessive']) assert.ok(!clean.includes(id), id)
  // a guide lines file: the track as a whole, and the pace of each line over its slot
  const found = lintLines([
    { n: 1, slug: 'S1', text: 'Hers waves on a string, his is a mannequin, and yours holds real coffee.', slotStart: 0, slotEnd: 6 },
    { n: 2, slug: 'S2', text: 'One two three four five six seven eight nine ten eleven twelve thirteen.', slotStart: 6, slotEnd: 8 },
  ], { ear, maxWpm: 180 })
  assert.deepEqual(found.map((w) => [w.id, w.slug]), [['gag-list', 'S1'], ['bare-possessive', 'S1'], ['squeeze', 'S2']])
})

test('scripted words come from the channel\'s list, and none with no list', () => {
  const speech = { scripted: ['^so now\\b', '\\bturns out\\b'] }
  const o = one('So now it broke, turns out.')
  assert.deepEqual(lintDraft({ ...o, speech }).filter((w) => w.id === 'scripted').map((w) => w.detail), ['"So now", "turns out"'])
  assert.deepEqual(lintDraft(o).map((w) => w.id), [])
})

test('one name per thing: the right name is not read as the wrong one inside it', () => {
  const terms = [{ say: 'special attack', not: ['special', 'specials'], thing: true }]
  const ids = (t) => lintDraft({ ...one(t), terms }).filter((w) => w.version === '1a').map((w) => w.id)
  assert.deepEqual(ids('It has a special.'), ['term'])
  assert.deepEqual(ids('The special attacks broke.'), ['not-shown'])
  const o = one('The special attack broke.')
  o.beats[0].picture = 'a special attack, close'
  assert.deepEqual(lintDraft({ ...o, terms }).map((w) => w.id), [])
})

test('a line that opens on the same joining word as the line before', () => {
  const o = many(3, (i) => ['So it broke.', 'So did this.', 'The rest is fine.'][i])
  assert.deepEqual(lintDraft(o).filter((w) => w.id === 'repeat-opener').map((w) => [w.beat, w.version]), [['l1', '2a']])
})

// The shape of the whole talk (tools/voice/lib/talk-shape.mjs). Numbers: the ep2 draft the owner approved passes, the
// one-short-sentence-a-beat draft for the RA2 video warns. A version's span is the list of labels it covers, its own first.
const LONG = 'The first ones are just boxes and lines, then Blue draws the sheets, and here is the same weapon cut out of one sheet.'
const SENTENCES = ['The flap is gone now.', 'Red fixes the arena size.', 'Kin carries three weapons.', 'The enemies come from below.', 'Blue draws the sheets.', 'The aim works at last.', 'The bars drop all the time.', 'Glints fill the second bar.']
const wordsOf = (n) => Array(n).fill('word').join(' ') + '.'
// span[i]: how many beats after beat i its line covers
function talk(texts, o = {}) {
  const sec = o.sec ?? 10
  const beats = texts.map((_, i) => beat(`t${i}`, i, sec))
  const bank = [{ key: 'b001', situation: 'x', quote: QUOTE }]
  const versions = (t, i) => (t === null ? [] : [version(`${i + 1}a`, t, o.span?.[i] ? { span: beats.slice(i, i + 1 + o.span[i]).map((b) => b.label) } : {}), version(`${i + 1}b`, 'The flap is gone.')])
  return { beats, bank, opening: OPENING, draft: { version: 1, bankRead: bankParts(bank).map((p) => p.code), beats: beats.map((b, i) => ({ label: b.label, versions: versions(texts[i], i) })) } }
}
const ids = (d) => lintDraft(d).map((w) => w.id)

test('caption-like: a row of one short sentence a beat warns, a few of them do not, a line that runs on over beats is not one', () => {
  assert.ok(ids(talk(SENTENCES)).includes('caption-like'))
  const mixed = [LONG, LONG + ' ' + LONG, SENTENCES[0], LONG, LONG + ' And it fell.', SENTENCES[1], LONG, LONG + ' Then it worked.']
  assert.ok(!ids(talk(mixed)).includes('caption-like'))
  const spanned = talk(SENTENCES.map((s, i) => (i % 2 ? null : s)), { sec: 4, span: SENTENCES.map(() => 1) })
  assert.ok(!ids(spanned).includes('caption-like'))
  assert.ok(!ids(talk(SENTENCES.slice(0, 5))).includes('caption-like'), 'under 6 lines nothing to judge')
})

test('caption-like: exactly half of the lines is fine, more than half warns', () => {
  const half = [SENTENCES[0], SENTENCES[1], SENTENCES[2], LONG, LONG, LONG]
  assert.ok(!ids(talk(half)).includes('caption-like'))
  assert.ok(ids(talk([...half.slice(0, 4), SENTENCES[3], LONG])).includes('caption-like'))
})

test('caption-like: a threshold in the config is honoured', () => {
  const d = talk(SENTENCES)
  assert.ok(!lintDraft({ ...d, ear: { captionPctMax: 100 } }).some((w) => w.id === 'caption-like'))
})

test('thin-talk: words a minute over the beats the draft speaks for', () => {
  assert.ok(!ids(talk(Array(6).fill(wordsOf(15)))).includes('thin-talk'))
  const thin = lintDraft(talk(Array(6).fill(wordsOf(14)))).filter((w) => w.id === 'thin-talk')
  assert.equal(thin.length, 1)
  assert.match(thin[0].detail, /84 words a minute, under 90/)
})

test('thin-talk: a silent run over 30 s names where it starts, 30 s is fine', () => {
  const fill = (n) => [wordsOf(40), ...Array(n).fill(null), wordsOf(40)]
  const run = (n) => lintDraft(talk(fill(n))).filter((w) => w.id === 'thin-talk' && w.beat)
  assert.equal(run(4).length, 1)
  assert.equal(run(4)[0].beat, 't1')
  assert.equal(run(3).length, 0)
})

test('thin-talk: beats the draft never mentions and own-sound beats do not count against it', () => {
  const d = talk([LONG, LONG, LONG])
  d.beats.push(...[3, 4, 5, 6].map((i) => ({ ...beat(`t${i}`, i, 10), ownSound: i === 3 })))
  assert.ok(!ids(d).includes('thin-talk'))
})

test('thin-talk: the beats under a line\'s span are voiced, not a silent run', () => {
  // six lines of 40 words, each over 3 beats of 10 s: 80 wpm over the 18 beats would be thin, 6 beats of 10 s with 40 words is 240 wpm
  const d = talk([wordsOf(60), null, null, wordsOf(60), null, null, wordsOf(60), null, null, wordsOf(60), null, null, wordsOf(60), null, null, wordsOf(60), null, null], { span: Array(18).fill(2).map((n, i) => (i % 3 ? 0 : n)) })
  assert.deepEqual(lintDraft(d).filter((w) => w.id === 'thin-talk'), [])
})

test('repeat-line: the same readout with other numbers is a repeat, a new thing to say is not', () => {
  const d = talk(['Red has 12 refineries and Blue has 9 refineries.', 'The tanks roll out of the war factory.', 'Red has 14 refineries and Blue has 11 refineries.', 'Blue builds a wall around the base.'])
  const found = lintDraft(d).filter((w) => w.id === 'repeat-line')
  assert.deepEqual(found.map((w) => w.beat), ['t2'])
  assert.match(found[0].detail, /"t0"/)
})

test('repeat-line: short lines and lines with different content are left alone', () => {
  assert.ok(!ids(talk(['Red has the lead.', 'Red has the lead.', 'The tanks roll out.'])).includes('repeat-line'))
  assert.ok(!ids(talk(SENTENCES)).includes('repeat-line'))
})

test('a project word in a line is a project-word warning, with its plain name', async () => {
  const { lineWarnings } = await import('../lib/draft.mjs')
  const { termsOf } = await import('../../core/lib/speech.mjs')
  const terms = termsOf({ projectWords: [{ word: 'showdown', plain: 'final round' }] })
  const w = lineWarnings('Then the showdown begins.', { terms })
  assert.equal(w.length, 1)
  assert.equal(w[0].id, 'project-word')
  assert.match(w[0].detail, /say "final round"/)
  assert.deepEqual(lineWarnings('Then the final round begins.', { terms }), [])
})

test('a name no earlier line sets up is an unintroduced-name warning, once', () => {
  const d = many(3, (i) => (i < 2 ? 'Rex builds a tank.' : 'It rolls out.'))
  d.draft.beats[0].versions[0].text = 'Then Rex builds a tank.'
  d.draft.beats[1].versions[0].text = 'Rex rolls out.'
  const w = lintDraft(d).filter((x) => x.id === 'unintroduced-name')
  assert.equal(w.length, 1)
  assert.match(w[0].detail, /"Rex"/)
})

test('fragments are checked across a stretch of the script, 25% ceiling, and never on the owner\'s own lines', async () => {
  const { fragmentFindings } = await import('../lib/draft.mjs')
  const mk = (beat, text, own = false) => ({ label: `b${beat}`, beat, version: `${beat}a`, text, own })
  const fine = 'He builds a tower today.'
  const frag = 'Round three.'
  const lines = (nFrag, own = false) => Array.from({ length: 10 }, (_, i) => mk(i, i < nFrag ? frag : fine, own))
  assert.deepEqual(fragmentFindings(lines(2)), [], '2 of 10 is 20%')
  assert.deepEqual(fragmentFindings(lines(3)).map((w) => w.id), ['fragments'], '3 of 10 is 30%, over 25')
  assert.deepEqual(fragmentFindings(lines(10, true)), [], 'the owner\'s own lines are exempt')
  assert.deepEqual(fragmentFindings(lines(3), { fragmentPctMax: 40 }), [])
  assert.deepEqual(fragmentFindings([mk(0, frag), mk(1, fine)]), [], 'a short stretch stays quiet')
})

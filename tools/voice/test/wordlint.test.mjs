// The wording lint (lib/wordlint.mjs): a name twice in one sentence where "it" would do, and the voice talking about the edit.
// The must-say list in voice-facts.json: the schema and the checks that read the facts accept it.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { validate } from '../../core/lib/validate.mjs'
import { lintProblems } from '../lib/factcheck.mjs'
import { lintDraft } from '../lib/draft.mjs'
import { beatFacts, factProblems, mustSayOf } from '../lib/sheet.mjs'
import { EDIT_TALK, codeContext, codesIn, editTalkIn, metaIn, nameRepeats, wordFindings } from '../lib/wordlint.mjs'
import { codesOf } from '../lib/factcheck.mjs'

const names = (t) => nameRepeats(t).map((r) => r.name)

test('a name twice in one sentence is flagged when the second could be it or its', () => {
  assert.deepEqual(names("ChatGPT sends ChatGPT's infantry toward the enemy."), ['ChatGPT'])
  assert.deepEqual(names('A bit later, Gemini orders a dogs group Gemini never made.'), ['Gemini'])
  assert.deepEqual(names("When Gemini's base comes under attack, Gemini pulls everything back."), ['Gemini'])
  assert.deepEqual(names('Gemini sells the Construction Yard, and Gemini keeps the cash.'), ['Gemini'], 'a counted name between is not another actor')
})

test('not flagged: another name before it (it would be unclear), counted things, two sentences, I', () => {
  assert.deepEqual(names("ChatGPT wants to skip Gemini's army and raid Gemini's economy."), [])
  assert.deepEqual(names("At Middle, Gemini says ChatGPT's two Grizzlies are there with Gemini's riflemen."), [])
  assert.deepEqual(names('Two Rhinos hit the blob, then three Rhinos more.'), [])
  assert.deepEqual(names('Gemini builds. Gemini waits.'), [])
  assert.deepEqual(names('I think I like it, and I mean it.'), [])
  assert.deepEqual(names('Then it sells. Then it waits, then it dies.'), [], 'a capital at the start of a sentence is not a name by itself')
})

test('talk about the edit is flagged; the game itself is not', () => {
  const hit = (t) => editTalkIn(t).map((e) => e.text.toLowerCase())
  assert.deepEqual(hit("We're slowing it down here for the ending."), ['slowing it down'])
  assert.deepEqual(hit("We're in slow motion now."), ['slow motion'])
  assert.deepEqual(hit('And here we go, in the edit we cut to the base.'), ['here we go', 'in the edit', 'we cut to'])
  assert.deepEqual(hit('Speeding this up a bit, then a freeze-frame.'), ['speeding this up', 'freeze-frame'])
  assert.deepEqual(hit('The tanks slow down at the bridge and the harvesters cut through.'), [])
  assert.ok(EDIT_TALK.every((p) => new RegExp(p, 'i')))
})

test('both findings in one list, with a reason a fix call can act on', () => {
  assert.deepEqual(wordFindings("Rex sends Rex's tanks. Here we go.").map((f) => f.id), ['name-repeat', 'edit-talk'])
  assert.match(wordFindings("Rex sends Rex's tanks.")[0].detail, /name it once, then say "it" or "its"/)
  const p = lintProblems([{ label: 'a', id: '1a', text: "Rex sends Rex's tanks in slow motion." }])
  assert.deepEqual(p.map((x) => x.why.slice(0, 6)), ['"Rex" ', '"slow '])
  assert.ok(p.every((x) => x.by === 'lint'))
  assert.deepEqual(lintProblems([{ label: 'a', id: '1a', text: 'It lost the laser tower.' }], { terms: [{ say: 'sentry gun', not: ['laser tower'] }] }).map((x) => x.text), ['laser tower'])
})

test('yt voice lint warns name-repeat and edit-talk on a line', () => {
  const beats = [{ beat: 1, label: 'a', start: 0, sec: 8, len: 8, maxWords: 30, picture: 'a', facts: [{ id: 'f1', text: 'x', source: 's' }] }]
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [{ id: '1a', text: "Rex sends Rex's tanks, here we go.", template: 'live', bank: 'live', facts: ['f1'] }] }] }
  const ids = lintDraft({ draft, beats, bank: null }).map((w) => w.id)
  assert.ok(ids.includes('name-repeat') && ids.includes('edit-talk'), ids.join(','))
})

test('voice-facts.json takes a mustSay list: the schema, the beat facts without it, and a must-say for a beat the cut lacks', () => {
  const facts = { a: [{ id: 'f1', text: 'x', source: 's' }], mustSay: [{ beat: 'a', say: 'I built the bot.', exact: true, source: 'D25' }, { beat: 'zz', say: 'a point', source: 'D26' }] }
  assert.deepEqual(validate('voice-facts', facts), [])
  assert.notDeepEqual(validate('voice-facts', { mustSay: [{ beat: 'a' }] }), [])
  assert.notDeepEqual(validate('voice-facts', { mustSay: [{ beat: 'a', say: 'x', source: 's', loud: true }] }), [])
  assert.deepEqual(Object.keys(beatFacts(facts)), ['a'])
  assert.deepEqual(mustSayOf(facts).map((m) => m.exact), [true, false])
  assert.deepEqual(factProblems(facts, ['a']), ['a must-say line for "zz", which is not a beat'])
  assert.match(factProblems({}, ['mustSay']).join(), /a beat is labelled "mustSay"/)
})

test('game codes: all-caps ids the facts only quote or put in parentheses; words, AI, RTS, API, voice.terms and the facts\' own words pass', () => {
  const facts = [
    'Gemini ordered "train ADOG x1"; the bot threw out "you have no ADOG"',
    'Round 2, a second refinery and a sentry gun (NALASR)',
    'Round 2, Gemini: "under the Laser tower" (the Laser tower is the sentry gun, NALASR)',
    'Round 1, Gemini sees its first enemy harvester (CMIN)',
    'The bot plays through Chrono Divide\'s open bot API, and the owner calls it the BOTAPI',
  ]
  const ctx = codeContext(facts, [{ say: 'GDI base', not: ['NOD'] }])
  assert.equal(ctx.names.get('NALASR'), 'sentry gun')
  assert.equal(ctx.names.get('CMIN'), 'harvester')
  assert.ok(ctx.allow.has('BOTAPI') && !ctx.allow.has('ADOG'))
  const codes = (t) => codesIn(t, ctx).map((c) => [c.code, c.name])
  assert.deepEqual(codes('Gemini trains an ADOG, and the bot says you have no ADOG.'), [['ADOG', null]])
  assert.deepEqual(codes('no HTNK, no MTNKs, under the NALASR'), [['HTNK', null], ['MTNK', null], ['NALASR', 'sentry gun']])
  assert.deepEqual(codes('The RTS from 2000, the AI and the API, WAIT what, NOOO, the BOTAPI, GDI base, NOD.'), [])
  assert.deepEqual(codes('ChatGPT and Gemini, R2 and E2, OK.'), [])
  const f = wordFindings('You have no HTNK.', { codes: ctx })
  assert.deepEqual(f.map((x) => x.id), ['game-code'])
  assert.match(f[0].detail, /"HTNK" is a game code a viewer can't read; say the plain name \("you have no dogs", not "you have no ADOG"\)/)
  assert.match(wordFindings('Under the NALASR.', { codes: ctx })[0].detail, /say the plain name, "sentry gun"/)
  // from a facts file: the beats' facts and the owner's must-say lines
  const file = { a: [{ id: 'a1', text: 'a sentry gun (NALASR)', source: 's' }], mustSay: [{ beat: 'a', say: 'The OBS scene is live.', exact: true, source: 'D1' }] }
  const fromFile = codesOf(file)
  assert.equal(fromFile.names.get('NALASR'), 'sentry gun')
  assert.ok(fromFile.allow.has('OBS'))
  assert.deepEqual(lintProblems([{ label: 'a', id: '1a', text: 'The NALASR falls.' }], { codes: fromFile }).map((x) => [x.kind, x.text]), [['game-code', 'NALASR']])
})

test('meta text in a model reply: a bracketed note, a word count, talk about the piece; plain talk passes', () => {
  assert.equal(metaIn('So ChatGPT wins. [Note, not for voice-over: 23 words]'), '[Note, not for voice-over: 23 words]')
  assert.ok(metaIn('Rex won. (Note: shortened to fit.)'))
  assert.ok(metaIn('Rex won, in 13 words.'))
  assert.ok(metaIn('Here is the shorter piece: Rex won.'))
  assert.ok(metaIn('This line must stay as it is.'))
  assert.ok(metaIn('Rex won.\nNote: kept the must-say line.'))
  assert.ok(metaIn('Keep the voice-over short.'))
  for (const ok of ['Gemini loses ten units to ChatGPT\'s two.', 'It sells the refinery (for cash) and waits.', 'Two words: no group.', 'So ChatGPT wins two to one.']) assert.equal(metaIn(ok), null, ok)
})

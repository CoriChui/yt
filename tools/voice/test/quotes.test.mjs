// yt voice quotes: mining, ranking and the direct-speech exception, with the model calls mocked.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { lintDraft } from '../lib/draft.mjs'
import { extractCandidates, heat, loadAllowed, norm, pickPool, proseOf, rankQuotes, runIdsIn, sentencesOf, withoutRecordQuotes, quotesMd } from '../lib/quotes.mjs'
import { findRuns, mineQuotes, packetOf, parseArgs, readRun, runQuotes } from '../quotes.mjs'

const reply = (o) => JSON.stringify(o)
const row = (side, gameSeconds, o) => ({ side, model: `${side}-model`, gameSeconds, reply: typeof o === 'string' ? o : reply(o) })
const rows = (...r) => r.map((row, i) => ({ line: i + 1, row }))

test('proseOf takes thinking and plan, never the orders', () => {
  const p = proseOf(reply({ thinking: 'A.', plan: 'B.', orders: ['build barracks at Base'] }))
  assert.deepEqual(p.map((x) => x.field), ['thinking', 'plan'])
  assert.deepEqual(proseOf('plain words'), [{ field: 'reply', text: 'plain words' }])
  assert.deepEqual(proseOf(''), [])
})

test('sentencesOf keeps 4.5k and 4:30 whole and splits sentences', () => {
  assert.deepEqual(sentencesOf('I have 4.5k credits. Hold until 4:30! Then go.'), ['I have 4.5k credits.', 'Hold until 4:30!', 'Then go.'])
})

test('extractCandidates: first sighting wins, repeats are counted, length is bounded, line and time are kept', () => {
  const c = extractCandidates(rows(
    row('Red', 10, { thinking: 'The enemy will surely never find my hidden barracks.', plan: 'Go.', orders: ['attack Base'] }),
    row('Red', 70, { thinking: 'The enemy will surely never find my hidden barracks. Another sentence that is long enough.' }),
    row('Blue', 80, { thinking: 'The enemy will surely never find my hidden barracks.' }),
  ), { round: 'r1', file: '/x/decisions.jsonl' })
  const red = c.filter((x) => x.side === 'Red')
  assert.equal(red.length, 2)
  assert.equal(red[0].line, 1)
  assert.equal(red[0].gameSeconds, 10)
  assert.equal(red[0].repeats, 2)
  assert.equal(red[0].file, '/x/decisions.jsonl')
  assert.equal(c.filter((x) => x.side === 'Blue').length, 1, 'the same words on the other side are their own sentence')
  assert.ok(!c.some((x) => x.text === 'Go.'), 'too short')
  assert.ok(!c.some((x) => /attack Base/.test(x.text)), 'orders are never read')
})

test('heat prefers plain talk over codes, and pickPool numbers the best', () => {
  assert.ok(heat('I think the enemy will never find my hidden base!') > heat('NAHAND = 4/9 GAPILL=2 group kirov = xall'))
  const p = pickPool([{ text: 'Build another power plant now please.' }, { text: 'Surely the enemy will never find this trap!' }], 1)
  assert.equal(p.length, 1)
  assert.equal(p[0].id, 'q1')
  assert.match(p[0].text, /Surely/)
})

const sc = (score, fails = []) => ({ score, fails, why: 'w' })
const panel = (t) => new Map(Object.entries(t).map(([j, m]) => [j, new Map(Object.entries(m))]))

test('rankQuotes: mean of the panel, a routine-order fail scores 0, allowed from the bar up', () => {
  const cands = [{ id: 'q1', text: 'A long funny plan.' }, { id: 'q2', text: 'Build barracks now.' }, { id: 'q3', text: 'Meh plan.' }]
  const r = rankQuotes(cands, panel({
    surprise: { q1: sc(9), q2: sc(8, ['routine order']), q3: sc(3) },
    humour: { q1: sc(8), q2: sc(2, ['routine order']), q3: sc(4, ['routine order']) },
    clarity: { q1: sc(10), q2: sc(9), q3: sc(5) },
  }), { min: 5 })
  assert.deepEqual(r.map((x) => x.id), ['q1', 'q3', 'q2'])
  assert.equal(r[0].score, 9)
  assert.equal(r[0].allowed, true)
  assert.equal(r[1].allowed, false)
  assert.equal(r[1].routine, false)
  const one = rankQuotes([{ id: 'q1', text: 'x y z w' }], panel({ a: { q1: sc(8, ['routine order']) }, b: { q1: sc(8) }, c: { q1: sc(8) } }))
  assert.equal(one[0].score, 8, 'one judge alone does not zero a sentence')
  const routine = r.find((x) => x.id === 'q2')
  assert.equal(routine.score, 0)
  assert.equal(routine.routine, true)
  assert.deepEqual(r.map((x) => x.rank), [1, 2, 3])
})

test('rankQuotes: a sentence no judge scored is 0', () => {
  const r = rankQuotes([{ id: 'q1', text: 'x y z w' }], panel({ a: {} }))
  assert.equal(r[0].score, 0)
  assert.equal(r[0].allowed, false)
})

test('runIdsIn finds the rounds a video names', () => {
  assert.deepEqual(runIdsIn(['see runs/2026-12-07-2134 and runs/2026-12-08-0017, runs/2026-12-07-2134', 'runs/*']), ['2026-12-07-2134', '2026-12-08-0017'])
})

const allowedOf = (...t) => new Map(t.map((x) => [norm(x), { text: x }]))

test('withoutRecordQuotes lets an exact quote of a mined sentence through, only that', () => {
  const a = allowedOf('The enemy will never find my hidden barracks.')
  assert.doesNotMatch(withoutRecordQuotes('Red says "The enemy will never find my hidden barracks."', a), /"/)
  assert.doesNotMatch(withoutRecordQuotes('It wrote: the enemy will never find my hidden barracks', a), /wrote: \S/)
  assert.match(withoutRecordQuotes('Red says "The enemy will never find my barracks."', a), /"/, 'a changed word is not a quote')
  assert.match(withoutRecordQuotes('Red says "go".', a), /"/)
  assert.match(withoutRecordQuotes('Red says "go".', null), /"/)
})

const draftOf = (text) => ({
  draft: { version: 1, bankRead: [], beats: [{ label: 'dogs', versions: [{ id: '1a', text, bank: 'live', template: 'live', facts: ['f1'] }] }] },
  beats: [{ label: 'dogs', beat: 1, start: 0, sec: 20, maxWords: 50, facts: [{ id: 'f1', text: 'the card announces a win' }] }],
  bank: null,
})
const speech = (text, quotes) => lintDraft({ ...draftOf(text), quotes }).filter((w) => w.id === 'direct-speech')

test('the direct-speech lint allows an exact record quote and still warns on everything else', () => {
  const q = allowedOf('The enemy will never find my hidden barracks.')
  assert.equal(speech('Red says "The enemy will never find my hidden barracks."', q).length, 0)
  assert.equal(speech('Then it wrote: The enemy will never find my hidden barracks.', q).length, 0)
  assert.equal(speech('Red says "The enemy will never see my hidden barracks."', q).length, 1)
  assert.equal(speech('Red says "go".', q).length, 1)
  assert.equal(speech('It just says: win.', q).length, 1)
  assert.equal(speech('Red says "The enemy will never find my hidden barracks."', null).length, 1, 'no quotes file: the old rule')
  assert.equal(speech('Red says "The enemy will never find my hidden barracks." and the card reads: dogs win.', q).length, 1, 'one exact quote does not excuse another')
})

function video() {
  const root = mkdtempSync(join(tmpdir(), 'yt-quotes-'))
  const bot = join(root, 'real-bot')
  const runs = join(bot, 'runs')
  const mk = (id, lines) => {
    mkdirSync(join(runs, id), { recursive: true })
    writeFileSync(join(runs, id, 'decisions.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`)
  }
  mk('2026-12-07-1111', [row('Red', 5, { thinking: 'Nobody will ever look behind my power plant, surely.', orders: ['build power'] }), row('Blue', 9, { thinking: 'Build another barracks near the base now.' })])
  mk('2026-12-08-2222', [row('Blue', 30, { thinking: 'I am sure the enemy forgot about my four hidden tanks!' })])
  mk('2026-12-09-3333', [row('Red', 1, { thinking: 'This round is not in the facts or the cut at all.' })])
  mkdirSync(join(root, 'vid'))
  symlinkSync(bot, join(root, 'vid', 'bot'))
  writeFileSync(join(root, 'vid', 'voice-facts.json'), '{"x":"runs/2026-12-07-1111"}')
  writeFileSync(join(root, 'vid', 'cut.json'), '{"y":"runs/2026-12-08-2222"}')
  return join(root, 'vid')
}

test('findRuns reads the rounds the facts and the cut name, through the bot link; --runs and --all-runs override', () => {
  const v = video()
  assert.deepEqual(findRuns(v).dirs.map((d) => d.id), ['2026-12-07-1111', '2026-12-08-2222'])
  assert.deepEqual(findRuns(v, { all: true }).dirs.map((d) => d.id).length, 3)
  assert.deepEqual(findRuns(v, { runs: ['2026-12-09-3333', 'nope'] }).dirs.map((d) => d.id), ['2026-12-09-3333'])
  assert.deepEqual(findRuns(v, { runs: ['nope'] }).missing, ['nope'])
})

test('mineQuotes with a mocked panel ranks, and runQuotes writes quotes.json and quotes.md that the lint then reads', async () => {
  const v = video()
  let packet = null
  const judge = async (items) => {
    packet = packetOf(items)
    const score = (c) => (/build/i.test(c.text) ? sc(7, ['routine order']) : sc(/power plant/.test(c.text) ? 9 : 7))
    return new Map(['surprise', 'humour', 'clarity'].map((j) => [j, new Map(items.map((c) => [c.id, score(c)]))]))
  }
  const logs = []
  const log = console.log
  console.log = (m) => logs.push(m)
  try {
    await runQuotes(['--top', '5'], { fail: (m) => { throw new Error(m) }, project: () => ({ root: v, config: {} }), deps: { judge } })
  } finally {
    console.log = log
  }
  assert.match(packet, /Nobody will ever look behind my power plant/)
  const doc = JSON.parse(readFileSync(join(v, 'quotes.json'), 'utf8'))
  assert.equal(doc.quotes[0].text, 'Nobody will ever look behind my power plant, surely.')
  assert.equal(doc.quotes[0].round, '2026-12-07-1111')
  assert.equal(doc.quotes[0].side, 'Red')
  assert.equal(doc.quotes[0].gameSeconds, 5)
  assert.equal(doc.quotes[0].line, 1)
  assert.match(doc.quotes[0].file, /2026-12-07-1111\/decisions\.jsonl$/)
  const routine = doc.quotes.find((q) => /Build another barracks/.test(q.text))
  assert.equal(routine.score, 0)
  assert.equal(routine.allowed, false)
  assert.ok(!doc.quotes.some((q) => /not in the facts/.test(q.text)), 'a round the video does not name is not read')
  const md = readFileSync(join(v, 'quotes.md'), 'utf8')
  assert.match(md, /1\. \[9\.0\] Red/)
  assert.match(md, /decisions\.jsonl:1/)
  assert.ok(logs.some((l) => /wrote quotes\.json/.test(l)))
  // the lint now lets that exact quote through
  const allowed = loadAllowed(v)
  assert.equal(speech('Red says "Nobody will ever look behind my power plant, surely."', allowed).length, 0)
  assert.equal(speech('Red says "Build another barracks near the base now."', allowed).length, 1, 'a routine order is never allowed')
})

test('a panel that answers nothing stops the run and writes nothing', async () => {
  const v = video()
  await assert.rejects(mineQuotes({ root: v, runs: findRuns(v).dirs, judge: async () => new Map(), opts: { pool: 10, min: 5 } }), /no judge answered/)
})

test('parseArgs', () => {
  const fail = (m) => { throw new Error(m) }
  assert.equal(parseArgs(['--top', '15'], fail).top, 15)
  assert.throws(() => parseArgs(['--top', '0'], fail), /whole number/)
  assert.throws(() => parseArgs(['--what'], fail), /usage/)
})

test('quotesMd lists rank, score, side, round, time, file and line', () => {
  const md = quotesMd({ at: 'now', runs: ['r1'], candidates: 3, scored: 1, judges: ['a'], quotes: [{ rank: 1, score: 8.5, side: 'Red', model: 'm', round: 'r1', gameSeconds: 125, text: 'Hello there friend.', file: '/f/decisions.jsonl', line: 7, field: 'thinking', repeats: 1, allowed: true, panel: [{ judge: 'a', score: 8.5 }] }] })
  assert.match(md, /1\. \[8\.5\] Red \(m\), round r1, game time 2:05/)
  assert.match(md, /"Hello there friend\."/)
  assert.match(md, /\/f\/decisions\.jsonl:7/)
})

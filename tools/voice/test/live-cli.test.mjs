// yt voice live, yt voice picks and the commands that read a live draft, end to end in a temp video folder with a fake model binary
// (fixtures/fake-model.mjs). Never the real model.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { runtimeName } from '../../core/lib/foundation.mjs'
const RT = runtimeName()
const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
const FAKE = fileURLToPath(new URL('./fixtures/fake-model.mjs', import.meta.url))
const FACTS = {
  a: ['Rex built a power plant'],
  b: ['Max built a barracks', 'it took a minute'],
  c: ['Rex sent five tanks'],
  d: ['Max lost the barracks'],
  e: ['Rex won the round'],
}

test('live plans count picture facts by beat label and live checks read their frames', () => {
  const f = folder()
  for (const name of ['start.jpg', 'middle.jpg', 'end.jpg']) f.put(name, 'image evidence')
  f.put('voice-facts.json', { a: [{ id: 'picture1', kind: 'picture', text: 'A red tower stands.', source: ['start.jpg', 'middle.jpg', 'end.jpg'] }] })
  const plan = f.run('live', '--plan')
  assert.equal(plan.code, 0, plan.err)
  assert.match(plan.out, /a: .*1 fact/)
  fs.writeFileSync(path.join(f.fake, 'cold-1.json'), JSON.stringify({ issues: [{ label: 'a', kind: 'confusing', text: 'live line 1', why: 'say what stands there' }] }))
  fs.writeFileSync(path.join(f.fake, 'fix.txt'), 'The tower stands.')
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  const visual = f.calls().filter((c) => c.args[c.args.indexOf('--tools') + 1] === 'Read')
  assert.ok(visual.length >= 2, 'both live fact checks inspect frames')
  assert.ok(visual.every((c) => /picture1: start = image 1/.test(c.user)))
  const writer = f.calls().find((c) => f.system(c).startsWith('You are the narrator'))
  assert.match(writer.user, /visible in sampled frames, no cause or intent implied/)
})

function folder({ draft = null, mustSay = null, facts = FACTS } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-live-')))
  const root = path.join(dir, 'video')
  const fake = path.join(dir, 'fake')
  fs.mkdirSync(root)
  fs.mkdirSync(fake)
  const put = (f, x) => fs.writeFileSync(path.join(root, f), typeof x === 'string' ? x : JSON.stringify(x))
  const labels = Object.keys(FACTS)
  const FACTS_ = facts
  put('video.json', { slug: 'v', title: 'Rex vs Max', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode: 'lines', style: 'building-games' }, models: { scriptWriter: 'default', factcheck: 'default' } })
  put('cut.json', { name: 'T', fps: 60, width: 1920, height: 1080, beats: labels.map((label) => ({ scene: 'S01', label, note: `${label} is on screen`, placeholder: 5 })) })
  put('voice-facts.json', { ...Object.fromEntries(labels.map((l) => [l, (FACTS_[l] ?? []).map((text, i) => ({ id: `${l}${i + 1}`, text, source: 'log' }))])), ...(mustSay ? { mustSay } : {}) })
  if (draft) put('voice-draft.json', draft)
  const body = 'and so but just like really and so but and then it is a lot of the thing that we see here and it works '.repeat(30)
  const list = [
    { id: 'p001', situation: 'setup', channel: 'A', t: '1:00', sec: 30, words: 100, text: `Plain real talk one. ${body}` },
    { id: 'p002', situation: 'build', channel: 'B', t: '2:00', sec: 30, words: 100, text: `Plain real talk two oh wait look. ${body}`, holdout: true },
    { id: 'p003', situation: 'failure', channel: 'C', t: '3:00', sec: 30, words: 100, text: `Plain real talk three. ${body}` },
    { id: 'p004', situation: 'setup', channel: 'owner', owner: true, sec: 20, words: 30, text: 'Honestly I tried it.' },
  ]
  const d = path.join(dir, 'Movies', 'voice-styles', 'building-games')
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, 'passages.json'), JSON.stringify({ version: 1, passages: list }))
  const run = (...args) => {
    const r = spawnSync(process.execPath, [VOICE, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_MODEL_BIN: FAKE, FAKE_DIR: fake } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const calls = () => (fs.existsSync(path.join(fake, 'calls.jsonl')) ? fs.readFileSync(path.join(fake, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const system = (c) => c.args[c.args.indexOf('--system-prompt') + 1]
  const arg = (c, flag) => c.args[c.args.indexOf(flag) + 1]
  const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'))
  const text = (f) => fs.readFileSync(path.join(root, f), 'utf8')
  return { dir, root, fake, put, run, calls, system, arg, read, text }
}

test('--plan lists the moments and the slots, and calls no model', () => {
  const f = folder()
  const r = f.run('live', '--plan')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /a: 2 beats, 10\.0 s, about 28 words \(cap 31\), 3 facts, takes 1a/)
  assert.match(r.out, /c: 2 beats, 10\.0 s, about 28 words \(cap 31\), 2 facts, takes 3a/)
  assert.match(r.out, /e: 1 beat, 5\.0 s, about 14 words \(cap 15\), 1 fact, takes 5a/)
  assert.match(r.out, /3 moments over 5 beats; nothing was called/)
  assert.equal(f.calls().length, 0)
  assert.ok(!fs.existsSync(path.join(f.root, 'voice-draft.json')))
})

test('a run writes one live version per moment on its first beat with a span, silent entries for the rest, a report and the talk file', () => {
  const f = folder()
  fs.writeFileSync(path.join(f.fake, 'live-1.txt'), '"Rex built a power plant, and Max built a barracks."')
  fs.writeFileSync(path.join(f.fake, 'cold-1.json'), JSON.stringify({ issues: [{ label: 'c', text: 'line 2', kind: 'jump', why: 'the fight starts with no setup' }] }))
  const r = f.run('live', '--about', 'Rex and Max command armies')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /live draft: 3 moments written to voice-draft\.json/)
  assert.match(r.out, /story questions for the owner: 1/)
  assert.match(r.out, /c \(jump\): the fight starts with no setup/)
  const d = f.read('voice-draft.json')
  assert.deepEqual(d.beats.map((b) => [b.label, b.versions.length]), [['a', 1], ['b', 0], ['c', 1], ['d', 0], ['e', 1]])
  const a = d.beats[0].versions[0]
  assert.deepEqual([a.id, a.template, a.bank, a.span, a.facts, a.text], ['1a', 'live', 'live', ['a', 'b'], ['a1', 'b1', 'b2'], 'Rex built a power plant, and Max built a barracks.'])
  assert.match(d.beats[2].versions[0].note, /Story question: jump, the fight starts with no setup/)
  assert.match(f.text('voice-draft.live.md'), /## Story questions for the owner \(1\)/)
  assert.match(f.text('voice-draft.live-talk.txt'), /^\[a\] Rex built a power plant/)
  assert.match(r.out, /yt voice judge pack --ours .*voice-draft\.live-talk\.txt/)
  // the order of calls: a writer call per moment, one rewrite, one check, one cold reader
  const kinds = f.calls().map((c) => f.system(c).slice(0, 14))
  assert.deepEqual(kinds, ['You are the na', 'You are the na', 'You are the na', 'You turn a pla', 'You check a vo', 'You are a firs'])
})

test('every call runs on the runtime login: no tools, no settings, the model and effort asked for; held-out passages reach no call', () => {
  const f = folder()
  assert.equal(f.run('live', '--model', 'some-model', '--effort', 'low').code, 0)
  for (const c of f.calls()) {
    assert.equal(f.arg(c, '--tools'), '')
    assert.equal(f.arg(c, '--setting-sources'), '')
    assert.equal(f.arg(c, '--model'), 'some-model')
    assert.equal(f.arg(c, '--effort'), 'low')
    assert.ok(!f.system(c).includes('oh wait look') && !c.user.includes('oh wait look'), 'p002 is held out')
  }
  const writer = f.calls()[0]
  assert.match(f.system(writer), /Plain real talk one/)
  assert.match(f.system(writer), /Honestly I tried it\./)
  assert.match(f.system(writer), /calm, plain-spoken non-native English speaker/)
  assert.match(f.system(writer), /The video: "Rex vs Max"/)
  assert.match(writer.user, /Rex built a power plant; Max built a barracks; it took a minute/, 'all the facts of the moment')
  assert.match(writer.user, /Aim for about 28 words and never more than 31/)
  const second = f.calls()[1]
  assert.match(second.user, /Already happened earlier[^]*it took a minute/)
  assert.match(second.user, /live line 1/)
  const rewrite = f.calls().find((c) => f.system(c).startsWith('You turn'))
  assert.match(f.system(rewrite), /Target counts for the whole talk: "and": \d/)
})

test('the bank versions already there stay, a pick is never touched and its beat ends a moment', () => {
  const v = (id, text) => ({ id, text, template: 't', bank: 'monologue', facts: ['a1'] })
  const f = folder({ draft: { version: 1, bankRead: [], beats: [{ label: 'a', versions: [v('1a', 'Old one.'), v('1b', 'Old two.')] }, { label: 'c', picked: '3a', words: 'ok', versions: [v('3a', 'Picked line.'), v('3b', 'Other.')] }] } })
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  const d = f.read('voice-draft.json')
  const a = d.beats.find((b) => b.label === 'a')
  assert.deepEqual(a.versions.map((x) => [x.id, x.bank]), [['1a', 'monologue'], ['1b', 'monologue'], ['1c', 'live']])
  const c = d.beats.find((b) => b.label === 'c')
  assert.deepEqual([c.picked, c.versions.map((x) => x.text)], ['3a', ['Picked line.', 'Other.']])
  assert.deepEqual(d.beats.find((b) => b.label === 'd').versions.map((x) => [x.id, x.span]), [['4a', ['d', 'e']]])
  const writer = f.calls().filter((c) => f.system(c).startsWith('You are the na'))
  assert.equal(writer.length, 2, 'a moment before the pick (a, b) and one after it (d, e); the pick between is not written')
  assert.match(writer[1].user, /Picked line\./, 'the later moment knows what the pick said')
  assert.match(writer[1].user, /Max lost the barracks; Rex won the round/)
})

test('a beat that already has three versions blocks the run before any call; --replace names a version, --replace live the live one', () => {
  const v = (id, bank = 'monologue') => ({ id, text: `Text ${id}.`, template: bank === 'live' ? 'live' : 't', bank, facts: ['a1'], ...(bank === 'live' ? { span: ['a', 'b'] } : {}) })
  const f = folder({ draft: { version: 1, bankRead: [], beats: [{ label: 'a', versions: [v('1a'), v('1b'), v('1c', 'live')] }] } })
  const r = f.run('live')
  assert.equal(r.code, 1)
  assert.match(r.err, /"a" already has 3 versions: --replace <id> names the one to replace, or --replace live/)
  assert.equal(f.calls().length, 0)
  assert.equal(f.run('live', '--replace', '1b').code, 0)
  let a = f.read('voice-draft.json').beats.find((b) => b.label === 'a')
  assert.deepEqual(a.versions.map((x) => [x.id, x.bank]), [['1a', 'monologue'], ['1b', 'live'], ['1c', 'live']])
  assert.equal(f.run('live', '--replace', 'live').code, 0)
  a = f.read('voice-draft.json').beats.find((b) => b.label === 'a')
  assert.deepEqual(a.versions.map((x) => x.id), ['1a', '1b', '1c'])
  assert.match(f.text('voice-draft.live.md'), /Replaced: a \/ 1b/)
})

test('lint, factcheck and picks read the live draft: no bank warnings, no false flags, a voiceSpan for the pick', () => {
  const f = folder()
  assert.equal(f.run('live').code, 0)
  const lint = f.run('lint')
  assert.equal(lint.code, 0, lint.err)
  assert.doesNotMatch(lint.out, /unknown-bank|bank-not-read|beat-missing|unknown-fact|too-fast/)
  fs.rmSync(path.join(f.fake, 'calls.jsonl'))
  const fc = f.run('factcheck')
  assert.equal(fc.code, 0, fc.err)
  const sent = f.calls()[0].user
  assert.match(sent, /a \(a line over 2 beats: a \| b\)/)
  assert.match(sent, /Max built a barracks/, 'the facts of the second beat in the span')
  // the owner picks the first live line
  const d = f.read('voice-draft.json')
  d.beats[0].picked = '1a'
  d.beats[0].words = 'ok'
  f.put('voice-draft.json', d)
  const picks = f.run('picks')
  assert.equal(picks.code, 0, picks.err)
  assert.deepEqual(JSON.parse(picks.out).lines, [{ label: 'a', voice: 'live line 1', voiceSpan: 1 }])
})

test('a must-say line the writer missed is put back, and lint and the plan read the facts file with it', () => {
  const f = folder({ mustSay: [{ beat: 'b', say: 'Nobody touches the controls.', exact: true, source: 'D25' }] })
  const plan = f.run('live', '--plan')
  assert.equal(plan.code, 0, plan.err)
  assert.match(plan.out, /a: 2 beats, .*, 1 must-say, takes 1a/)
  fs.writeFileSync(path.join(f.fake, 'restore-1.txt'), 'Rex built a power plant. Nobody touches the controls.')
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /must-say: 1 of 1 said/)
  assert.match(f.text('voice-draft.live.md'), /- b \(in a\), exact, D25: "Nobody touches the controls\.": put back after the live pass/)
  assert.match(f.read('voice-draft.json').beats[0].versions[0].text, /Nobody touches the controls\./)
  const writer = f.calls().find((c) => f.system(c).startsWith('You are the na'))
  assert.match(writer.user, /word for word: "Nobody touches the controls\."/)
  const lint = f.run('lint')
  assert.equal(lint.code, 0, lint.err)
  assert.doesNotMatch(lint.out + lint.err, /mustSay|not a beat/)
})

test('a must-say line still missing at the end: the draft and the report are written, and the run exits 1', () => {
  const f = folder({ mustSay: [{ beat: 'd', say: 'Max is done for.', exact: true, source: 'D30' }] })
  const r = f.run('live')
  assert.equal(r.code, 1)
  assert.match(r.err, /must-say missing on "d" \(lost at the fact check\): "Max is done for\."/)
  assert.match(r.err, /1 must-say line is missing from the live draft/)
  assert.match(f.text('voice-draft.live.md'), /## Must-say lines \(1, 1 MISSING\)/)
  assert.ok(fs.existsSync(path.join(f.root, 'voice-draft.json')))
})

test('a piece over its word cap is trimmed last and the report says so', () => {
  const f = folder()
  fs.writeFileSync(path.join(f.fake, 'live-1.txt'), Array.from({ length: 50 }, (_, i) => `w${i}`).join(' '))
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /word caps: 1 piece trimmed, 0 still over/)
  assert.equal(f.read('voice-draft.json').beats[0].versions[0].text, 'trimmed line')
  assert.match(f.text('voice-draft.live.md'), /## Word caps \(1 trimmed, 0 still over\)/)
})

const words = (k, w = 'w') => Array.from({ length: k }, (_, i) => `${w}${i}`).join(' ')
const put = (f, name, text) => fs.writeFileSync(path.join(f.fake, name), text)
const systems = (f, start) => f.calls().filter((c) => f.system(c).startsWith(start))

test('a must-say line longer than its piece is never trimmed and is reported; a trim reply with a note is thrown out', () => {
  const line = 'So Rex wins two to one, and Max destroyed more overall, but twice it sold its own last building and lost the round.'
  const f = folder({ mustSay: [{ beat: 'e', say: line, exact: true, source: 'D27' }] })
  put(f, 'live-1.txt', words(50))
  put(f, 'live-3.txt', line)
  put(f, 'trim-1.txt', 'w0 w1 w2. [Note, not for voice-over: this keeps 3 words]')
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /must-say line longer than its piece: "e", 23 words, cap 15: lengthen the shot or shorten the line/)
  const trims = systems(f, 'You shorten')
  assert.equal(trims.length, 2, 'piece a twice; e never')
  assert.ok(trims.every((c) => !c.user.includes('Rex wins two to one')))
  const d = f.read('voice-draft.json')
  assert.equal(d.beats.find((b) => b.label === 'e').versions[0].text, line)
  assert.equal(d.beats[0].versions[0].text, `${words(31)}.`, 'the reply with a note was thrown out, the trims left it over, so it is cut at the cap')
  assert.doesNotMatch(JSON.stringify(d) + f.text('voice-draft.live-talk.txt'), /\[Note|not for voice-over/)
  const rep = f.text('voice-draft.live.md')
  assert.match(rep, /- e: must-say line longer than its piece: 23 words, cap 15 \(5\.0 s\), lengthen the shot or shorten the line\. Not trimmed\./)
  assert.match(rep, /## Model replies thrown out \(2\)/)
  assert.match(rep, /- a, trim: holds "\[Note, not for voice-over: this keeps 3 words\]"/)
  assert.match(r.out, /model replies thrown out: 2/)
  assert.match(r.out, /word caps: 0 pieces trimmed, 0 still over/)
})

test('a fix, rewrite or put-back reply with a bracketed note is thrown out too; a writer reply keeps its words with the note cut', () => {
  const f = folder({ mustSay: [{ beat: 'c', say: 'Nobody touches the controls.', exact: true, source: 'D25' }] })
  put(f, 'live-1.txt', 'Rex built a power plant. (Note: 9 words, as asked.)')
  put(f, 'restore-1.txt', 'Rex sent tanks. Nobody touches the controls. [kept word for word]')
  put(f, 'cold-1.json', JSON.stringify({ issues: [{ label: 'e', text: 'live line 3', kind: 'confusing', why: 'who' }] }))
  put(f, 'fix-1.txt', 'Here is the fixed piece: Rex won.')
  const r = f.run('live')
  assert.equal(r.code, 1, 'the put-back was thrown out, so the must-say line is missing')
  const d = f.read('voice-draft.json')
  assert.equal(d.beats[0].versions[0].text, 'Rex built a power plant.')
  assert.equal(d.beats.find((b) => b.label === 'e').versions[0].text, 'live line 3')
  const rep = f.text('voice-draft.live.md')
  assert.match(rep, /- a, live pass: holds "\(Note: 9 words, as asked\.\)"/)
  assert.match(rep, /- c, put-back after the live pass: holds "\[kept word for word\]"/)
  assert.match(rep, /- e, viewer fix: holds "Here is the fixed piece"/)
})

test('a thing still called two names after the viewer fix gets one more fix; the writer is told to say the plain name, not the quote\'s', () => {
  const facts = { ...FACTS, c: ['Rex: "I pull back under the Laser tower" (the Laser tower is the sentry gun, NALASR)'], d: ['Rex loses its sentry gun right after'] }
  const f = folder({ facts })
  put(f, 'live-1.txt', 'Rex builds a sentry gun.')
  put(f, 'live-2.txt', 'Rex pulls back under the Laser tower.')
  put(f, 'live-3.txt', 'The Laser tower falls.')
  put(f, 'cold-1.json', JSON.stringify({ issues: [{ label: 'c', text: 'Rex pulls back under the Laser tower.', kind: 'names', why: 'a sentry gun before', use: 'sentry gun', not: 'Laser tower' }] }))
  put(f, 'fix-1.txt', 'Rex pulls back under the sentry gun.')
  put(f, 'fix-2.txt', 'The sentry gun falls.')
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  assert.match(f.system(systems(f, 'You are the na')[0]), /when a quote calls it something else[^]*say the facts' plain name, not the quote's/)
  assert.match(f.system(systems(f, 'You are a firs')[0]), /"not" the other name the line says/)
  const fixes = systems(f, 'You fix')
  assert.equal(fixes.length, 2, 'the viewer fix on c, then one more on e, the piece still saying the other name')
  assert.match(fixes[1].user, /This piece calls a thing "Laser tower", and the rest of the talk calls it "sentry gun"\. Say "sentry gun" every time/)
  assert.match(fixes[1].user, /Piece: The Laser tower falls\./)
  const talk = f.text('voice-draft.live-talk.txt')
  assert.doesNotMatch(talk, /Laser tower/)
  assert.match(f.text('voice-draft.live.md'), /## Names \(1 called two ways, 0 still both in the talk\)[^]*"Laser tower" for "sentry gun": one name now/)
})

test('both names still in the talk after the one more fix are reported', () => {
  const f = folder()
  put(f, 'live-1.txt', 'Rex builds a sentry gun.')
  put(f, 'live-2.txt', 'The laser tower falls.')
  put(f, 'cold-1.json', JSON.stringify({ issues: [{ label: 'c', text: 'laser tower', kind: 'names', why: 'two names', use: 'sentry gun' }] }))
  put(f, 'fix.txt', 'The laser tower falls hard.')
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /names: "laser tower" and "sentry gun" are both still in the talk \(c\)/)
  assert.match(f.text('voice-draft.live.md'), /"laser tower" for "sentry gun": STILL both, in c/)
})

test('a game code in the voice is a lint finding that names the plain one; the fix is told; API and the facts\' own words pass', () => {
  const facts = { ...FACTS, a: ['Rex ordered "train ADOG"; the bot said "you have no ADOG"', 'Chrono Divide has an open bot API'], c: ['Rex builds a sentry gun (NALASR)'] }
  const f = folder({ facts })
  put(f, 'live-1.txt', 'Rex trains an ADOG through the API, and the bot says you have no ADOG.')
  put(f, 'live-2.txt', 'Rex builds a NALASR in the RTS.')
  put(f, 'fix-1.txt', 'Rex trains a dog through the API, and the bot says you have no dogs.')
  put(f, 'fix-2.txt', 'Rex builds a sentry gun in the RTS.')
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  const fixes = systems(f, 'You fix').map((c) => c.user).join('\n')
  assert.match(fixes, /"ADOG" is a game code a viewer can't read; say the plain name \("you have no dogs", not "you have no ADOG"\)/)
  assert.match(fixes, /"NALASR" is a game code a viewer can't read; say the plain name, "sentry gun"/)
  assert.doesNotMatch(fixes, /"API"|"RTS"/)
  assert.doesNotMatch(f.text('voice-draft.live-talk.txt'), /ADOG|NALASR/)
  assert.match(f.text('voice-draft.live.md'), /## Lint left \(0\)/)
  // yt voice lint finds one too
  const d = f.read('voice-draft.json')
  d.beats[0].versions[0].text = 'Rex has no HTNK.'
  f.put('voice-draft.json', d)
  assert.match(f.run('lint').out, /game-code[^\n]*"HTNK" is a game code/)
})

test('a big number the trim leaves exact goes through the fix loop after the trim; one still there is listed', () => {
  const f = folder()
  put(f, 'live-1.txt', words(50))
  put(f, 'trim-1.txt', 'It ended sixty-one hundred to fifty-eight hundred.')
  put(f, 'fix.txt', 'It ended about sixty-one hundred to about fifty-eight hundred.')
  const r = f.run('live')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /lint fix after the trim: 1 piece/)
  assert.equal(f.read('voice-draft.json').beats[0].versions[0].text, 'It ended about sixty-one hundred to about fifty-eight hundred.')
  const fix = systems(f, 'You fix')[0]
  assert.match(fix.user, /"sixty-one hundred" is an exact big number/)
  const rep = f.text('voice-draft.live.md')
  assert.match(rep, /## Lint left \(0\)[^]*Fixed after the trim \(1\)/)
  assert.match(f.system(systems(f, 'You shorten')[0]), /A big number keeps its "about" or "like"/)

  const g = folder()
  put(g, 'live-1.txt', words(50))
  put(g, 'trim-1.txt', 'It ended sixty-one hundred to fifty-eight hundred.')
  put(g, 'fix.txt', 'It ended sixty-one hundred to fifty-eight hundred.')
  const r2 = g.run('live')
  assert.equal(r2.code, 0, r2.err)
  assert.equal(systems(g, 'You fix').length, 1, 'a fix that changes nothing ends the loop')
  assert.match(g.text('voice-draft.live.md'), /## Lint left \(2\)[^]*"sixty-one hundred"[^]*"fifty-eight hundred"/)
})

// yt voice live --restyle and --redo (owner, 2026-12-14: "update yt to always generate lines from the style programmatically enforce it")

const styled = (id, text, extra = {}) => ({ id, text, template: 'live', bank: 'live', method: 'live', style: 'building-games', facts: ['a1'], ...extra })
const restyleDraft = () => ({
  version: 1,
  bankRead: [],
  beats: [
    { label: 'a', picked: '1a', words: 'ok', versions: [{ id: '1a', text: 'Old live pick about the plant.', template: 'live', bank: 'live', facts: ['a1', 'b1'], span: ['a', 'b'] }, { id: '1b', text: 'Bank one.', template: 't', bank: 'b001', facts: ['a1'] }, { id: '1c', text: 'Bank two.', template: 't', bank: 'b001', facts: ['a1'] }] },
    { label: 'b', versions: [] },
    { label: 'c', picked: '3a', words: 'mine', edited: 'Owner words about the tanks.', versions: [{ id: '3a', text: 'Something else.', template: 't', bank: 'b001', facts: ['c1'] }, { id: '3b', text: 'Another.', template: 't', bank: 'b001', facts: ['c1'] }] },
    { label: 'e', picked: '5a', words: 'ok', versions: [styled('5a', 'Rex won it in style.')] },
  ],
})

test('--restyle rewrites only the off-style pick in the style: the pick stays, owner words pass through, a new stamped version keeps the span, the rest goes to the archive', () => {
  const f = folder({ draft: restyleDraft() })
  const before = f.read('voice-draft.json')
  const r = f.run('live', '--restyle')
  assert.equal(r.code, 0, r.err + r.out)
  assert.match(r.out, /restyle: 1 beat: a/)
  const kinds = f.calls().map((c) => f.system(c))
  assert.equal(kinds.filter((s) => s.startsWith('You are the narrator')).length, 0, 'no live pass: the lines the video has are the seed')
  const rewrite = f.calls().find((c) => f.system(c).startsWith('You turn'))
  assert.match(rewrite.user, /Old live pick about the plant\./)
  assert.doesNotMatch(rewrite.user, /Owner words about the tanks/, 'the owner words are never sent for a rewrite')
  const d = f.read('voice-draft.json')
  const a = d.beats.find((b) => b.label === 'a')
  assert.equal(a.picked, '1a')
  assert.equal(a.words, 'ok')
  assert.deepEqual(a.versions[0], before.beats[0].versions[0], 'the picked version is untouched')
  assert.equal(a.versions.length, 2)
  const v = a.versions[1]
  assert.deepEqual([v.method, v.style, v.restyle, v.span], ['live', 'building-games', true, ['a', 'b']])
  assert.notEqual(v.id, '1a')
  assert.deepEqual(d.beats.find((b) => b.label === 'c'), before.beats[2], 'the owner beat is untouched')
  assert.deepEqual(d.beats.find((b) => b.label === 'e'), before.beats[3], 'a pick in style is untouched')
  const arch = fs.readdirSync(f.root).filter((x) => /^voice-draft\.archive-redo-\d{4}-\d{2}-\d{2}\.json$/.test(x))
  assert.equal(arch.length, 1)
  const kept = JSON.parse(fs.readFileSync(path.join(f.root, arch[0]), 'utf8'))
  assert.deepEqual(kept.beats.map((b) => [b.label, b.versions]), [['a', before.beats[0].versions.slice(1)]], 'the off-style unpicked versions are kept unchanged')
  assert.match(kept.note, /--restyle/)
})

test('--redo --beats writes a fresh live line next to the pick, stamped with the style and no restyle mark', () => {
  const f = folder({ draft: restyleDraft() })
  const r = f.run('live', '--redo', '--beats', 'a')
  assert.equal(r.code, 0, r.err + r.out)
  assert.match(r.out, /redo: 1 beat: a/)
  assert.equal(f.calls().filter((c) => f.system(c).startsWith('You are the narrator')).length, 1, 'one moment written anew')
  const a = f.read('voice-draft.json').beats.find((b) => b.label === 'a')
  assert.equal(a.picked, '1a')
  const v = a.versions.at(-1)
  assert.deepEqual([v.method, v.style, v.restyle], ['live', 'building-games', undefined])
})

test('--restyle --plan names the beats and the archive and calls nothing; --beats needs a mode; nothing to redo when all is in style', () => {
  const f = folder({ draft: restyleDraft() })
  const plan = f.run('live', '--restyle', '--plan')
  assert.equal(plan.code, 0, plan.err)
  assert.match(plan.out, /restyle: 1 beat: a/)
  assert.match(plan.out, /archive: "a" 1b, 1c move to voice-draft\.archive-redo-/)
  assert.equal(f.calls().length, 0)
  assert.notEqual(f.run('live', '--beats', 'a').code, 0)
  assert.notEqual(f.run('live', '--redo', '--restyle').code, 0)
  const clean = restyleDraft()
  clean.beats = [clean.beats[2], clean.beats[3]]
  const g = folder({ draft: clean })
  const none = g.run('live', '--restyle')
  assert.equal(none.code, 0, none.err)
  assert.match(none.out, /nothing to redo/)
  assert.equal(g.calls().length, 0)
})

test('voice.critic and voice.rewriter add a critic pass over the new versions; --no-critic skips it', () => {
  const setup = () => {
    const f = folder()
    const v = f.read('video.json')
    f.put('video.json', { ...v, voice: { ...v.voice, critic: `${RT}:${RT}-opus-5-5@high`, rewriter: `${RT}:${RT}-sonnet-5-5@low` } })
    fs.writeFileSync(path.join(f.fake, 'live-1.txt'), '"Rex built a power plant, and Max built a barracks."')
    return f
  }
  const on = setup()
  const r = on.run('live', '--about', 'Rex and Max command armies')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, new RegExp(`critic ${RT}:${RT}-opus-5-5@high: flagged \\d+, rewrote \\d+ with ${RT}:${RT}-sonnet-5-5@low`))
  const critics = on.calls().filter((c) => /strict critic/.test(on.system(c)))
  assert.ok(critics.length >= 1)
  assert.equal(on.arg(critics[0], '--model'), `${RT}-opus-5-5`)
  assert.equal(on.arg(critics[0], '--effort'), 'high')
  const off = setup()
  const q = off.run('live', '--about', 'x', '--no-critic')
  assert.equal(q.code, 0, q.err)
  assert.doesNotMatch(q.out, new RegExp(`critic ${RT}:`))
  assert.equal(off.calls().filter((c) => /strict critic/.test(off.system(c))).length, 0)
})

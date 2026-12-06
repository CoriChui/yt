// The passes after the picks: the talk in order, a proposed change answered by the owner, a word swapped everywhere, and the
// answered lines put in the draft and the cut. No browser, no real video.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { validate } from '../../core/lib/validate.mjs'
import { startPass } from '../pass.mjs'
import { applyPass, passProblems, passView, swapIn, swapPass, withAnswer } from '../lib/pass.mjs'
import { aloudProblem, talkHash, talkLines, talkText } from '../lib/talk.mjs'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
const v = (id, text) => ({ id, text, template: 't', bank: 'b001', facts: ['f1'] })
const beat = (n, label, voice = '') => ({ beat: n, label, start: n * 5, sec: 5, maxWords: 11, voice, note: '', picture: label, facts: [] })
const beats = () => [beat(1, 'a', 'So it broke.'), beat(2, 'b', 'old'), beat(3, 'c'), beat(4, 'd', 'So we go on.')]
const draft = () => ({ version: 1, bankRead: [], beats: [
  { label: 'b', versions: [v('2a', 'So the special came.'), v('2b', 'x')], picked: '2a', words: 'yes' },
  { label: 'd', versions: [v('4a', 'y'), v('4b', 'z')], picked: 'now', edited: 'So we go on.', words: 'mine' },
] })
const raw = () => ({ name: 'T', beats: [{ label: 'a', voice: 'So it broke.' }, { label: 'b', voice: 'So the special came.' }, { label: 'c' }, { label: 'd', voice: 'So we go on.' }] })
const pass = (lines, kind = 'talk') => ({ version: 1, kind, lines })
const change = (label, from, to) => ({ label, from, to, why: 'w' })

test('the talk: the pick wins over the cut, a beat with no line is left out, the owner\'s own words are marked, repeats are named', () => {
  const got = talkLines(beats(), draft())
  assert.deepEqual(got.map((l) => [l.label, l.text, l.own]), [['a', 'So it broke.', false], ['b', 'So the special came.', false], ['d', 'So we go on.', true]])
  assert.deepEqual(got.map((l) => l.warnings.map((w) => w.id)), [[], ['repeat-opener'], ['repeat-opener']])
  assert.match(talkText(got), /So it broke\.\n\nSo the special came\./)
})

test('read aloud: none, then current, then a line changed', () => {
  const texts = ['one', 'two']
  assert.match(aloudProblem(texts, null), /nobody has said/)
  assert.equal(aloudProblem([' one', 'two'], { hash: talkHash(texts) }), null)
  assert.match(aloudProblem(['one', 'three'], { hash: talkHash(texts) }), /changed since/)
})

test('a pass that no longer fits is named, and the owner\'s own words come last', () => {
  const lines = talkLines(beats(), draft())
  const p = pass([change('d', 'So we go on.', 'We go on.'), change('a', 'So it broke.', 'It broke.'), change('b', 'older', 'x'), change('zz', 'q', 'r')])
  assert.deepEqual(validate('voice-pass', p), [])
  assert.deepEqual(passProblems(p, lines).map((x) => x.match(/^"(\w+)"/)[1]), ['b', 'zz'])
  assert.deepEqual(passView(p, lines, beats()).map((l) => l.label), ['a', 'b', 'zz', 'd'])
})

test('an answer is the owner\'s: nothing is applied without one, and an edit is kept', () => {
  const p = pass([change('a', 'So it broke.', 'It broke.'), change('b', 'So the special came.', 'The special came.')])
  assert.deepEqual(applyPass({ pass: p, draft: draft(), raw: raw() }).done, [])
  const q = withAnswer(withAnswer(p, { label: 'a', answer: 'new', seen: 'It broke.', line: 'It broke, again.', words: '' }), { label: 'b', answer: 'keep', seen: 'The special came.' })
  assert.deepEqual(validate('voice-pass', q), [])
  const r = applyPass({ pass: q, draft: draft(), raw: raw() })
  assert.deepEqual(r.done.map((d) => [d.label, d.to, d.where]), [['a', 'It broke, again.', ['the cut']]])
  assert.deepEqual([r.raw.beats[0].voice, r.draft], ['It broke, again.', draft()])
  assert.throws(() => withAnswer(p, { label: 'a', answer: 'new', seen: 'other' }), /changed since/)
  assert.equal(withAnswer(q, { label: 'b', answer: null, seen: 'The special came.' }).lines[1].answer, undefined)
})

test('a picked line gets the new wording as an edit, in the draft and the cut; a line changed since is left', () => {
  const p = pass([{ ...change('b', 'So the special came.', 'The special came.'), answer: 'new', words: 'ok' }])
  const r = applyPass({ pass: p, draft: draft(), raw: raw() })
  assert.deepEqual([r.draft.beats[0].edited, r.draft.beats[0].words, r.raw.beats[1].voice], ['The special came.', 'yes', 'The special came.'])
  assert.deepEqual(validate('voice-draft', r.draft), [])
  const d = draft()
  d.beats[0].edited = 'Something else.'
  assert.deepEqual(applyPass({ pass: p, draft: d, raw: raw() }).skipped.map((s) => s.label), ['b'])
})

test('a swap: whole words, the capital stays, the versions too, and a line the owner kept is left alone', () => {
  assert.equal(swapIn('Special specials, a special.', 'special', 'big attack'), 'Big attack specials, a big attack.')
  const p = swapPass(talkLines(beats(), draft()), 'special', 'big attack')
  assert.deepEqual(p.lines.map((l) => [l.label, l.to]), [['b', 'So the big attack came.']])
  const yes = { ...p, lines: p.lines.map((l) => ({ ...l, answer: 'new', words: 'yes' })) }
  const r = applyPass({ pass: yes, draft: draft(), raw: raw() })
  assert.deepEqual([r.draft.beats[0].versions[0].text, r.draft.beats[0].edited, r.raw.beats[1].voice], ['So the big attack came.', undefined, 'So the big attack came.'])
  const no = { ...p, lines: p.lines.map((l) => ({ ...l, answer: 'keep', words: 'no' })) }
  assert.deepEqual(applyPass({ pass: no, draft: draft(), raw: raw() }).draft, draft())
})

function folder(mode = 'lines') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-pass-')))
  const put = (f, x) => fs.writeFileSync(path.join(dir, f), JSON.stringify(x))
  put('video.json', { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode } })
  put('cut.json', { name: 'T', fps: 60, width: 1920, height: 1080, beats: [{ label: 'a', placeholder: 5, voice: 'The special broke.' }, { label: 'b', placeholder: 5, voice: 'It came back.' }] })
  const run = (...args) => {
    const r = spawnSync(process.execPath, [VOICE, ...args], { cwd: dir, encoding: 'utf8', timeout: 20000, env: { ...process.env, YT_PROJECT: '' } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  return { dir, put, run, read: (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }
}

test('the commands: talk, read aloud, swap, yes, apply; nothing changes before --write', () => {
  const f = folder()
  assert.match(f.run('talk').out, /2 lines/)
  assert.match(f.run('talk', '--aloud', 'read them all').out, /2 lines read aloud/)
  assert.equal(f.read('voice-aloud.json').words, 'read them all')
  assert.match(f.run('swap', 'nope', 'x').err, /no line says/)
  assert.match(f.run('swap', 'special', 'attack').out, /- The special broke\.\n {2}\+ The attack broke\.[\s\S]*Nothing has/)
  assert.match(f.run('swap', 'broke', 'x').err, /not applied yet/)
  assert.match(f.run('pass', 'apply', '--write').out, /no line to change/)
  assert.equal(f.run('pass', 'yes').code, 1)
  assert.match(f.run('pass', 'yes', '--words', 'yes do it').out, /1 of 1/)
  assert.match(f.run('pass', 'apply').out, /would change/)
  assert.equal(f.read('cut.json').beats[0].voice, 'The special broke.')
  assert.match(f.run('pass', 'apply', '--write').out, /1 line changed/)
  assert.equal(f.read('cut.json').beats[0].voice, 'The attack broke.')
  assert.match(f.run('pass', 'apply', '--write').err, /was applied/)
  assert.match(fs.readFileSync(path.join(f.dir, 'voice-passes.jsonl'), 'utf8'), /yes do it/)
  assert.match(folder('free').run('talk').err, /lines mode/)
})

test('the page: the state and one answer on disk', async (t) => {
  const f = folder()
  const passFile = path.join(f.dir, 'voice-pass.json')
  f.put('voice-pass.json', { ...pass([change('a', 'So it broke.', 'It broke.')]), open: [{ ask: 'which name?' }] })
  const s = await startPass({ config: { review: {} }, passFile, lines: () => talkLines(beats(), draft()), beats: beats() })
  t.after(() => s.close())
  assert.match(await (await fetch(s.url)).text(), /Before and after/)
  const st = await (await fetch(`${s.url}state`)).json()
  assert.deepEqual([st.lines[0].label, st.open[0].ask, st.problems], ['a', 'which name?', []])
  const post = (body) => fetch(`${s.url}answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await post({ label: 'a', answer: 'new', seen: 'It broke.', line: 'It broke.' })).status, 200)
  assert.deepEqual(JSON.parse(fs.readFileSync(passFile, 'utf8')).lines[0].answer, 'new')
  assert.equal((await post({ label: 'a', answer: 'maybe', seen: 'It broke.' })).status, 400)
})

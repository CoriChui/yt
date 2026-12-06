// yt voice pick: the owner's answers put into voice-draft.json, and the page's server. No browser, no real video.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { validate } from '../../core/lib/validate.mjs'
import { PICKED_ON_PAGE, pickCount, pickView, withPick } from '../lib/pick.mjs'
import { draftProblems } from '../lib/draft.mjs'
import { startPick } from '../pick.mjs'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
const v = (id, text) => ({ id, text, template: 't', bank: 'b001', facts: ['f1'] })
const draft = () => ({
  version: 1, bankRead: ['abc123'],
  beats: [
    { label: 'a', versions: [v('1a', 'It broke.'), v('1b', 'It broke, again.')] },
    { label: 'b', versions: [] },
    { label: 'old', versions: [v('3a', 'One [what]?'), v('3b', 'Two.')] },
  ],
})
const beats = [
  { beat: 1, label: 'b', start: 0, sec: 4, maxWords: 9, voice: '', note: '', facts: [] },
  { beat: 2, label: 'a', start: 4, sec: 4, maxWords: 9, voice: 'now', note: 'n', facts: [{ id: 'f1', text: 'it broke', source: 'log', kind: 'owner' }] },
]
const pick = (over = {}) => ({ label: 'a', picked: '1b', seen: 'It broke, again.', line: 'It broke, again.', words: '', ...over })

test('the view is in the order of the cut, with a silent beat, and a beat the cut lost last', () => {
  const got = pickView(draft(), beats, [{ id: 'opener', beat: 'a', version: '1b', detail: 'x' }])
  assert.deepEqual(got.map((b) => [b.label, b.silent, b.gone]), [['b', true, false], ['a', false, false], ['old', false, true]])
  assert.deepEqual(got[1].versions[1].warnings, ['opener: x'])
  assert.deepEqual(got[1].facts, [{ id: 'f1', text: 'it broke', owner: true }])
})

test('a pick writes picked and words; the line as it was is no edit', () => {
  const d = draft()
  const a = withPick(d, pick()).beats[0]
  assert.deepEqual([a.picked, a.words, 'edited' in a], ['1b', PICKED_ON_PAGE, false])
  assert.equal(d.beats[0].picked, undefined)
  assert.equal(pickView(withPick(d, pick()), beats)[1].words, '')
})

test('an edited line and the owner\'s words are kept as typed, and a take-back removes all three', () => {
  const d = withPick(draft(), pick({ line: ' It broke.\n Again. ', words: ' shorter ' }))
  assert.deepEqual([d.beats[0].edited, d.beats[0].words], ['It broke. Again.', 'shorter'])
  assert.deepEqual(validate('voice-draft', d), [])
  assert.deepEqual(withPick(d, { label: 'a', picked: null }).beats[0], draft().beats[0])
})

test('a pick that can\'t be written is refused: a changed version, an unknown one, an open [...], an empty line, an unknown beat', () => {
  for (const [over, re] of [
    [{ seen: 'older text' }, /draft changed/], [{ picked: '9a' }, /draft changed/], [{ line: 'It [what] broke' }, /open \[\.\.\.\]/],
    [{ line: '  ' }, /empty/], [{ label: 'zz' }, /no beat "zz"/], [{ picked: undefined }, /draft changed/],
  ]) assert.throws(() => withPick(draft(), pick(over)), re)
  assert.throws(() => withPick(draft(), pick({ label: 'b', picked: '1a' })), /draft changed/)
})

test('keep the cut\'s line: the full text goes in the draft, so a later change of the cut can\'t change what was picked', () => {
  const d = withPick(draft(), { label: 'a', picked: 'now', seen: 'now' }, beats)
  assert.deepEqual([d.beats[0].picked, d.beats[0].edited], ['now', 'now'])
  assert.deepEqual([validate('voice-draft', d), draftProblems(d)], [[], []])
  assert.throws(() => withPick(draft(), { label: 'a', picked: 'now', seen: 'older words' }, beats), /draft changed/)
  assert.throws(() => withPick(draft(), { label: 'b', picked: 'now', seen: '' }, beats), /draft changed/)
  const bare = draft()
  Object.assign(bare.beats[0], { picked: 'now', words: 'yes' })
  assert.match(draftProblems(bare)[0], /picked "now"/)
})

test('none: the comment and the exact switch are kept, a pick goes, and it is the writer\'s turn', () => {
  const d = withPick(withPick(draft(), pick()), { label: 'a', none: true, comment: ' I\'d say\n it broke ', exact: true })
  assert.deepEqual([d.beats[0].none, 'picked' in d.beats[0]], [{ comment: 'I\'d say it broke', exact: true }, false])
  assert.deepEqual(pickCount(d), { picked: 0, silent: 1, open: 1, none: 1 })
  d.beats[0].versions = [{ ...v('1c', 'I\'d say it broke.'), bank: 'owner', template: 'owner' }]
  d.beats[0].none.answered = true
  assert.deepEqual([validate('voice-draft', d), draftProblems(d)], [[], []])
  const after = withPick(d, { label: 'a', picked: '1c', seen: 'I\'d say it broke.' })
  assert.deepEqual([validate('voice-draft', after), after.beats[0].picked], [[], '1c'])
  d.beats[0].none.exact = false
  assert.notDeepEqual(validate('voice-draft', d), [])
})

test('the view marks the scripted words, the suggestion and a version\'s own warning', () => {
  const d = draft()
  d.beats[0].suggest = '1b'
  d.beats[0].versions[0].note = 'Names the net.'
  const got = pickView(d, beats, [], { speech: { scripted: ['^now\\b', 'again'] } })[1]
  assert.deepEqual([got.suggest, got.versions[0].note, got.nowMarks, got.versions[1].marks], ['1b', 'Names the net.', ['now'], ['again']])
})

test('the count', () => assert.deepEqual(pickCount(withPick(draft(), pick())), { picked: 1, silent: 1, open: 1, none: 0 }))

const folder = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-pick-'))
  const draftFile = path.join(dir, 'voice-draft.json')
  fs.writeFileSync(draftFile, JSON.stringify(draft()))
  return { dir, draftFile, config: { channel: { id: 'none' }, paths: { outputBase: dir }, voice: { bank: path.join(dir, 'no-bank.json') } } }
}

test('the page: state, a frame, a pick on disk, and a draft the writer changed meanwhile is not written over', async (t) => {
  const { dir, draftFile, config } = folder()
  const image = path.join(dir, 'x.jpg')
  fs.writeFileSync(image, 'jpg')
  const s = await startPick({ config, draftFile, beats, frames: new Map([['a', image]]), title: 'T' })
  t.after(() => s.close())
  assert.match(s.url, /^http:\/\/127\.0\.0\.1:/)
  const html = await (await fetch(s.url)).text()
  assert.match(html, /Pick the lines/)
  const st = await (await fetch(`${s.url}state`)).json()
  assert.deepEqual(st.beats.map((b) => b.image), [false, true, false])
  assert.equal(await (await fetch(`${s.url}frame?label=a`)).text(), 'jpg')
  assert.equal((await fetch(`${s.url}frame?label=${encodeURIComponent('../x')}`)).status, 404)
  const post = (body, type = 'application/json') => fetch(`${s.url}pick`, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) })
  const ok = await post(pick())
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).count.picked, 1)
  assert.equal(JSON.parse(fs.readFileSync(draftFile, 'utf8')).beats[0].picked, '1b')
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes('.part')), [])
  const changed = draft()
  changed.beats[0].versions[1].text = 'New words.'
  fs.writeFileSync(draftFile, JSON.stringify(changed))
  const no = await post(pick())
  assert.equal(no.status, 400)
  assert.match((await no.json()).error, /draft changed/)
  assert.deepEqual(JSON.parse(fs.readFileSync(draftFile, 'utf8')), changed)
  assert.equal((await post(pick(), 'text/plain')).status, 415)
  fs.writeFileSync(draftFile, '{')
  assert.equal((await post(pick())).status, 400)
  assert.equal(fs.readFileSync(draftFile, 'utf8'), '{')
})

test('the command refuses free mode, a missing draft and a bad port', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-pick-')))
  const run = (mode, ...args) => {
    fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode } }))
    const r = spawnSync(process.execPath, [VOICE, 'pick', ...args], { cwd: dir, encoding: 'utf8', timeout: 20000, env: { ...process.env, YT_PROJECT: '' } })
    assert.equal(r.status, 1)
    return r.stderr
  }
  assert.match(run('free'), /lines mode/)
  assert.match(run('lines'), /no voice draft at/)
  assert.match(run('lines', '--port', 'x'), /--port needs/)
  assert.match(run('lines', 'a', 'b'), /usage/)
})

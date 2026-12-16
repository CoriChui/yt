// Every voice line in lines mode is made by yt voice live in the video's own style (owner, 2026-12-14: "update yt to always
// generate lines from the style programmatically enforce it"): lint errors, the build gate and the pick page all say so.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { voiceStyleCountLine, voiceStyleGate } from '../../flow/lib/gates.mjs'
import { pickView } from '../lib/pick.mjs'
import { keepPicks, staleLines } from '../lib/provenance.mjs'
import { keptCutLines, keptOffStyle, offStyleVersions, restyleCommand, ruleIn, styleCheck } from '../lib/style-gate.mjs'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
const STYLE = 'building-games'
const live = (id, text, style = STYLE) => ({ id, text, template: 'live', bank: 'live', method: 'live', ...(style ? { style } : {}), facts: [] })
const bank = (id, text, more = {}) => ({ id, text, template: 't1', bank: 'b1', facts: [], ...more })
const CUT = { name: 'T', fps: 60, width: 1920, height: 1080, beats: [{ scene: 'S01', label: 'a', note: 'a', placeholder: 5 }, { scene: 'S01', label: 'b', note: 'b', placeholder: 5 }, { scene: 'S01', label: 'c', note: 'c', placeholder: 5 }] }

function folder(t, { voice = { mode: 'lines', style: STYLE }, draft, cut = CUT, facts } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-style-gate-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const root = path.join(dir, 'video')
  fs.mkdirSync(root)
  const put = (f, x) => fs.writeFileSync(path.join(root, f), JSON.stringify(x))
  put('video.json', { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice })
  put('cut.json', cut)
  put('voice-facts.json', facts ?? { a: [], b: [], c: [] })
  if (draft) put('voice-draft.json', draft)
  const run = (...args) => spawnSync(process.execPath, [VOICE, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  return { root, put, run, config: { voice, paths: { output: path.join(dir, 'out') } } }
}

test('a version not made by yt voice live in the style is out; the owner\'s own words never are', () => {
  const rule = { style: STYLE, method: 'live' }
  const draft = { beats: [
    { label: 'a', versions: [live('1a', 'In style.'), live('1b', 'Old style.', 'ai-battles'), live('1c', 'No stamp.', null), bank('1d', 'From the bank.')] },
    { label: 'b', versions: [bank('2a', 'My words.', { bank: 'owner', template: 'owner' })] },
    { label: 'c', versions: [bank('3a', 'Bank line.')], picked: '3a', edited: 'I changed it.' },
  ] }
  const off = offStyleVersions(draft, rule)
  assert.deepEqual(off.map((x) => x.id), ['1b', '1c', '1d'])
  assert.match(off[0].why, /in the style "ai-battles", not "building-games"/)
  assert.match(off[1].why, /before styles were stamped/)
  assert.match(off[2].why, /bank method, not by yt voice live/)
  assert.deepEqual(offStyleVersions(draft, { style: null, method: 'live' }), [], 'no style picked, nothing to hold it to')
  // the bank method: bank versions pass when they carry the style
  const banked = { beats: [{ label: 'a', versions: [bank('1a', 'x', { style: STYLE }), bank('1b', 'y')] }] }
  assert.deepEqual(offStyleVersions(banked, { style: STYLE, method: 'bank' }).map((x) => [x.id, x.why]), [['1b', 'a bank version with no style']])
  assert.equal(restyleCommand(['a', 'big fight', 'a']), 'yt voice live --restyle --beats a,"big fight"')
})

test('the rule comes from the video\'s own video.json, and free or wordless videos have none', (t) => {
  assert.deepEqual(ruleIn(folder(t).root, {}), { style: STYLE, method: 'live' })
  assert.deepEqual(ruleIn(folder(t, { voice: { mode: 'lines', style: STYLE, method: 'bank' } }).root, {}), { style: STYLE, method: 'bank' })
  assert.equal(ruleIn(folder(t, { voice: { mode: 'free', style: STYLE } }).root, {}).style, null)
  assert.equal(ruleIn(folder(t).root, { voice: { mode: 'none' } }).style, null)
  // a cut line is read through the draft; one no version holds has no known source
  const f = folder(t, { draft: { beats: [{ label: 'a', versions: [live('1a', 'In style.')] }, { label: 'b', versions: [bank('2a', 'Bank line.')] }] } })
  const raw = { beats: [{ label: 'a', voice: 'In style.' }, { label: 'b', voice: 'Bank line.' }, { label: 'c', voice: 'Typed by hand.' }] }
  const draft = JSON.parse(fs.readFileSync(path.join(f.root, 'voice-draft.json'), 'utf8'))
  assert.deepEqual(styleCheck({ root: f.root, config: {}, raw, draft }).lines.map((l) => l.label), ['b', 'c'])
  assert.deepEqual(styleCheck({ root: f.root, config: {}, raw, draft, owner: ['and then, typed by hand. really'] }).lines.map((l) => l.label), ['b'], 'the owner\'s words pass')
})

test('yt voice lint errors on each version not in style, naming the beat and the fix', (t) => {
  const own = { bank: 'owner', template: 'owner' }
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [live('1a', 'Rex builds a tank.')] }, { label: 'b', versions: [bank('2a', 'Rex builds a wall.'), bank('2b', 'Rex puts up a wall.')] }, { label: 'c', none: { comment: 'say I like it', exact: false }, versions: [bank('3a', 'I like it.', own), bank('3b', 'I love it.', own)] }] }
  const f = folder(t, { draft })
  const r = f.run('lint')
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stdout, /error: 0:05\.0 "b" 2a is written by the bank method, not by yt voice live; fix: yt voice live --restyle --beats b/)
  assert.doesNotMatch(r.stdout, /error:[^\n]*"(a|c)"/)
  assert.match(r.stdout, /2 errors: versions not in the style "building-games"; fix them all with yt voice live --restyle --beats b\n/)
  draft.beats[1].versions = [live('2a', 'Rex builds a wall.')]
  f.put('voice-draft.json', draft)
  const ok = f.run('lint')
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
  assert.doesNotMatch(ok.stdout, /error:/)
  // the bank method lets a bank version in, if it carries the style
  const g = folder(t, { voice: { mode: 'lines', style: STYLE, method: 'bank' }, draft: { version: 1, bankRead: [], beats: [{ label: 'a', versions: [bank('1a', 'Rex builds a tank.', { style: STYLE }), bank('1b', 'Rex makes a tank.', { style: STYLE })] }, { label: 'b', versions: [bank('2a', 'Rex builds a wall.'), bank('2b', 'Rex puts up a wall.', { style: STYLE })] }, { label: 'c', versions: [] }] } })
  const rb = g.run('lint')
  assert.equal(rb.status, 1)
  assert.match(rb.stdout, /"b" 2a is a bank version with no style/)
  assert.doesNotMatch(rb.stdout, /error:[^\n]*("a" 1a|2b)/)
})

test('a picked line not in style warns in a draft build and stops a final one', (t) => {
  const draft = { beats: [{ label: 'a', versions: [live('1a', 'In style.')], picked: '1a', words: 'yes' }, { label: 'b', versions: [bank('2a', 'Bank line.')], picked: '2a', words: 'yes' }, { label: 'c', versions: [bank('3a', 'Edited.')], picked: '3a', edited: 'My edit.', words: 'mine' }] }
  const f = folder(t, { draft })
  const raw = { ...CUT, beats: [{ ...CUT.beats[0], voice: 'In style.' }, { ...CUT.beats[1], voice: 'Bank line.' }, { ...CUT.beats[2], voice: 'My edit.' }] }
  const config = { ...f.config, timeline: { fps: 60 } }
  const fin = voiceStyleGate(f.root, raw, { config, final: true })
  assert.equal(fin.ok, false)
  assert.match(fin.message, /1 voice line is not in the style "building-games": [^\n]*"b": the pick 2a is written by the bank method/)
  assert.match(fin.message, /Fix: yt voice live --restyle --beats b$/)
  const dr = voiceStyleGate(f.root, raw, { config })
  assert.equal(dr.ok, true)
  assert.match(dr.message, /not in the style/)
  draft.beats[1].versions[0] = live('2a', 'Bank line.')
  f.put('voice-draft.json', draft)
  assert.deepEqual(voiceStyleGate(f.root, raw, { config, final: true }), { ok: true, message: null })
  assert.deepEqual(voiceStyleGate(folder(t, { voice: { mode: 'free', style: STYLE }, draft }).root, raw, { config: { voice: { mode: 'free' } }, final: true }), { ok: true, message: null })
})

test('the pick page marks a version not in style', () => {
  const draft = { beats: [{ label: 'a', versions: [live('1a', 'In style.'), bank('1b', 'Bank line.')] }, { label: 'b', versions: [bank('2a', 'x')], picked: '2a', edited: 'mine' }] }
  const beats = [{ label: 'a', beat: 0, start: 0, sec: 5 }, { label: 'b', beat: 1, start: 5, sec: 5 }]
  const view = pickView(draft, beats, [], { rule: { style: STYLE, method: 'live' } })
  assert.equal(view[0].versions[0].offStyle, undefined)
  assert.match(view[0].versions[1].offStyle, /bank method/)
  assert.equal(view[1].versions[0].offStyle, undefined, 'a beat the owner edited is theirs')
  assert.equal(pickView(draft, beats)[0].versions[1].offStyle, undefined, 'no rule, no mark')
  const page = fs.readFileSync(new URL('../lib/pick-page.html', import.meta.url), 'utf8')
  assert.match(page, /v\.offStyle/)
})

test('a project word in the cut warns in a draft build and stops a final one; the owner\'s own words and free mode pass', async (t) => {
  const { voiceClarityGate } = await import('../../flow/lib/gates.mjs')
  const voice = { mode: 'lines', style: STYLE, projectWords: [{ word: 'showdown', plain: 'final round' }, 'slot'] }
  const f = folder(t, { voice, facts: { a: [{ kind: 'owner', text: 'My showdown.' }], b: [], c: [] } })
  const raw = { ...CUT, beats: [{ ...CUT.beats[0], voice: 'My showdown.' }, { ...CUT.beats[1], voice: 'The showdown starts.' }, { ...CUT.beats[2], voice: 'The final round starts.' }] }
  const config = { ...f.config, timeline: { fps: 60 } }
  const fin = voiceClarityGate(f.root, raw, { config, final: true })
  assert.equal(fin.ok, false)
  assert.match(fin.message, /1 voice line says a project word[^\n]*"b": "showdown" is a project word[^\n]*say "final round"/)
  const dr = voiceClarityGate(f.root, raw, { config })
  assert.equal(dr.ok, true)
  assert.match(dr.message, /project word/)
  const clean = { ...CUT, beats: CUT.beats.map((b) => ({ ...b, voice: 'Plain words.' })) }
  assert.deepEqual(voiceClarityGate(f.root, clean, { config, final: true }), { ok: true, message: null })
  assert.deepEqual(voiceClarityGate(f.root, raw, { config: { voice: { ...voice, mode: 'free' } }, final: true }), { ok: true, message: null })
  assert.deepEqual(voiceClarityGate(f.root, raw, { config: { ...config, voice: { mode: 'lines' } }, final: true }), { ok: true, message: null })
})

test('the build opens with the count of lines not in style, and says nothing when none are', (t) => {
  const draft = { beats: [{ label: 'a', versions: [live('1a', 'In style.')], picked: '1a', words: 'yes' }, { label: 'b', versions: [bank('2a', 'Bank line.')], picked: '2a', words: 'yes' }, { label: 'c', versions: [bank('3a', 'Bank two.')], picked: '3a', words: 'yes' }] }
  const f = folder(t, { draft })
  const raw = { ...CUT, beats: [{ ...CUT.beats[0], voice: 'In style.' }, { ...CUT.beats[1], voice: 'Bank line.' }, { ...CUT.beats[2], voice: 'Bank two.' }] }
  const config = { ...f.config, timeline: { fps: 60 } }
  assert.equal(voiceStyleCountLine(f.root, raw, { config }), 'yt build: 2 voice lines not in style (yt voice live --restyle --beats b,c)')
  const clean = { ...raw, beats: [raw.beats[0]] }
  assert.equal(voiceStyleCountLine(f.root, clean, { config }), null)
})

test('an owner keep exempts the kept pick only, only while it is the pick', () => {
  const rule = { style: STYLE, method: 'live' }
  const mk = () => ({ beats: [
    { label: 'a', versions: [bank('1a', 'Old.'), bank('1b', 'Other old.')], picked: '1a' },
    { label: 'b', versions: [bank('2a', 'Old too.')], picked: '2a' },
  ] })
  const draft = mk()
  assert.deepEqual(offStyleVersions(draft, rule).map((x) => x.id), ['1a', '1b', '2a'])
  const done = keepPicks(draft, rule, { beats: ['a'], words: 'keep it', date: '2026-12-15' })
  assert.deepEqual(done, [{ label: 'a', version: '1a' }])
  assert.deepEqual(draft.beats[0].keep, { version: '1a', words: 'keep it', date: '2026-12-15' })
  assert.deepEqual(offStyleVersions(draft, rule).map((x) => x.id), ['1b', '2a'], 'unpicked off-style version on the kept beat still counts')
  assert.deepEqual(keptOffStyle(draft, rule).map((k) => k.label), ['a'])
  const beats = [{ label: 'a', voice: 'Old.' }, { label: 'b', voice: 'Old too.' }]
  assert.deepEqual(staleLines({ draft, beats, rule }).map((l) => l.label), ['b'])
  draft.beats[0].picked = '1b'
  assert.deepEqual(staleLines({ draft, beats, rule }).map((l) => l.label), ['a', 'b'], 'another pick drops the keep')
  assert.throws(() => keepPicks(mk(), rule, { words: '  ', date: 'd' }), /--words/)
})

test('yt voice keep writes the keep, needs --words, and lint reports it', (t) => {
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [bank('1a', 'Old line here.'), bank('1b', 'Older line.')], picked: '1a', words: 'ok' }, { label: 'b', versions: [bank('2a', 'Left out.'), bank('2b', 'Left too.')], picked: '2a', words: 'ok' }] }
  const f = folder(t, { draft })
  const no = f.run('keep', '--all-picked')
  assert.notEqual(no.status, 0)
  assert.match(no.stderr + no.stdout, /--words/)
  assert.notEqual(f.run('lint').status, 0)
  const ok = f.run('keep', '--all-picked', '--except', 'b', '--words', "let's keep it")
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /kept 1 off-style pick/)
  const lint = f.run('lint')
  assert.ok(lint.stdout, lint.stderr)
  assert.match(lint.stdout, /kept by the owner/)
  assert.match(lint.stdout, /error:[^\n]*"b" 2a is/)
  assert.doesNotMatch(lint.stdout, /error:[^\n]*"a" 1a is/)
  assert.match(lint.stdout, /error:[^\n]*"a" 1b is/, 'an unpicked off-style version on a kept beat still counts')
})

test('an owner keep on a cut line no draft version holds exempts it only while the line is word for word the same', () => {
  const rule = { style: STYLE, method: 'live' }
  const draft = { beats: [{ label: 'a', versions: [live('1a', 'In style.')] }] }
  const beats = [{ label: 'a', voice: 'Edited by hand, in cut.json.' }, { label: 'b', voice: 'Another hand edit.' }]
  assert.deepEqual(staleLines({ draft, beats, rule }).map((l) => l.label), ['a', 'b'])
  const done = keepPicks(draft, rule, { beats: ['a'], words: 'keep what is in the timeline', date: '2026-12-16', cut: beats })
  assert.deepEqual(done, [{ label: 'a', version: null }])
  assert.deepEqual(draft.cutKeeps, [{ label: 'a', text: 'Edited by hand, in cut.json.', words: 'keep what is in the timeline', date: '2026-12-16' }])
  assert.deepEqual(staleLines({ draft, beats, rule }).map((l) => l.label), ['b'], 'b was not kept')
  assert.deepEqual(keptCutLines(draft, rule).map((k) => k.label), ['a'])
  const same = [{ label: 'a', voice: 'edited by hand in cut.json' }, beats[1]]
  assert.deepEqual(staleLines({ draft, beats: same, rule }).map((l) => l.label), ['b'], 'case and punctuation do not change the words')
  const changed = [{ label: 'a', voice: 'Edited by hand, again.' }, beats[1]]
  assert.deepEqual(staleLines({ draft, beats: changed, rule }).map((l) => l.label), ['a', 'b'], 'a changed line drops the keep')
})

test('yt voice keep --beats keeps a cut line no draft version holds, and lint says kept by the owner', (t) => {
  const draft = { version: 1, bankRead: [], beats: [{ label: 'a', versions: [live('1a', 'In style.')], picked: '1a', words: 'ok' }] }
  const cut = { ...CUT, beats: [CUT.beats[0], { ...CUT.beats[1], voice: 'Typed straight into the cut.' }, CUT.beats[2]] }
  const f = folder(t, { draft, cut })
  const ok = f.run('keep', '--beats', 'b', '--words', 'keep what is already in the timeline')
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /kept 1 off-style/)
  const saved = JSON.parse(fs.readFileSync(path.join(f.root, 'voice-draft.json'), 'utf8'))
  assert.equal(saved.cutKeeps[0].text, 'Typed straight into the cut.')
  const lint = f.run('lint')
  assert.match(lint.stdout, /kept by the owner/)
})

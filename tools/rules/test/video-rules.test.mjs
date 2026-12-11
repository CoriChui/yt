import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { addVideoRule, checkVideoRules, loadVideoRules, localDate, makeRule, manualCount, parseSelector, ruleLine, unitsFromQa } from '../lib/video-rules.mjs'

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'rules.mjs')
const mk = (kind, params, id = 'v1') => makeRule(kind, params, { quote: 'owner words', date: '2026-12-12', id })
const unit = (beat, shot, extra = {}) => ({ beat, label: `b${beat}`, part: 'p1', len: 5, shot, raw: null, defaults: {}, ...extra })
const shot = (events, extra = {}) => ({ name: 's', composition: 'Scene', props: { seconds: 5, events, ...extra } })

test('parseSelector reads source and kinds and refuses a bad source', () => {
  assert.deepEqual(parseSelector('events:ping, ring'), { source: 'events', kinds: ['ping', 'ring'] })
  assert.deepEqual(parseSelector('overlay'), { source: 'overlay', kinds: [] })
  assert.throws(() => parseSelector('marks:x'), /source must be one of/)
  assert.throws(() => parseSelector(''), /empty/)
})

test('localDate is the local calendar date', () => {
  assert.equal(localDate(new Date(2026, 11, 12, 23, 59)), '2026-12-12')
})

test('makeRule needs the quote and the params of its kind', () => {
  assert.throws(() => makeRule('min-hold', { select: 'events:x', min: 1 }, { quote: '', date: 'd', id: 'v1' }), /owner's words/)
  assert.throws(() => mk('min-hold', { select: 'events:x' }), /--min/)
  assert.throws(() => mk('no-overlap', { a: 'events:x' }), /--b/)
  assert.throws(() => mk('max-count', { select: 'shots:C' }), /--max/)
  assert.throws(() => mk('manual', {}), /--why/)
  assert.throws(() => mk('nope', {}), /unknown kind/)
  assert.equal(mk('manual', { why: 'look at it' }).check, 'look at it')
})

test('min-hold flags a mark up for less than the minimum, and an open one lives to the shot end', () => {
  const r = mk('min-hold', { select: 'events:ping', min: 0.5 })
  const s = shot([{ k: 'ping', t: 1, end: 1.3 }, { k: 'ping', t: 2, end: 3 }, { k: 'ping', t: 4.9 }, { k: 'other', t: 1, end: 1.1 }])
  const f = checkVideoRules([r], [unit(3, s)])
  assert.equal(f.length, 2)
  assert.match(f[0].evidence, /up 0.3 s, at least 0.5 s/)
  assert.match(f[1].evidence, /up 0.1 s/)
  assert.equal(f[0].rule, 'video-rule')
  assert.equal(f[0].beat, 3)
  assert.match(f[0].evidence, /Owner, 2026-12-12: "owner words"/)
})

test('min-hold on cards reads props.at and props.out', () => {
  const r = mk('min-hold', { select: 'shots:Card', min: 2 })
  const quick = { name: 'c', composition: 'Card', props: { seconds: 6, at: 0.04, out: 1.5 } }
  const long = { name: 'd', composition: 'Card', props: { seconds: 6, at: 0.04, out: 3 } }
  assert.equal(checkVideoRules([r], [unit(1, quick), unit(2, long)]).length, 1)
})

test('ends-before-cut flags a mark across a cut, and one past its shot end', () => {
  const r = mk('ends-before-cut', { select: 'events:ping', cutProps: 'cutA' })
  const s = shot([{ k: 'ping', t: 1, end: 3 }, { k: 'ping', t: 4, end: 6 }, { k: 'ping', t: 0.2, end: 1 }], { cutA: 2, cuts: [4.5] })
  const f = checkVideoRules([r], [unit(1, s)])
  assert.equal(f.length, 2)
  assert.match(f[0].evidence, /across the cut at 2 s/)
  assert.match(f[1].evidence, /across the cut at 4.5 s/)
  const past = checkVideoRules([r], [unit(1, shot([{ k: 'ping', t: 4, end: 5.6 }]))])
  assert.match(past[0].evidence, /past the end of its shot/)
})

test('no-overlap flags big type that shares a frame with a mark, in the same beat only', () => {
  const r = mk('no-overlap', { a: 'shots:Big', b: 'events:ring,ping' })
  const big = { name: 'b', composition: 'Big', props: { seconds: 5, at: 1, out: 3, events: [{ k: 'ring', t: 2.5, end: 4 }] } }
  const clear = { name: 'b2', composition: 'Big', props: { seconds: 5, at: 1, out: 2, events: [{ k: 'ring', t: 2.5, end: 4 }] } }
  assert.equal(checkVideoRules([r], [unit(1, big)]).length, 1)
  assert.equal(checkVideoRules([r], [unit(1, clear)]).length, 0)
  // a mark in one beat and big type in another never share a frame
  assert.equal(checkVideoRules([r], [unit(1, { name: 'x', composition: 'Big', props: { seconds: 5 } }), unit(2, shot([{ k: 'ring', t: 0, end: 4 }]))]).length, 0)
})

test('no-overlap sees an overlay track from cut.json', () => {
  const r = mk('no-overlap', { a: 'overlay', b: 'events:ring' })
  const u = unit(1, shot([{ k: 'ring', t: 1, end: 2 }]), { raw: { overlay: { src: 'X', at: 1.5 } } })
  assert.equal(checkVideoRules([r], [u]).length, 1)
})

test('max-count counts per part, per beat or per video', () => {
  const card = (n) => ({ name: `c${n}`, composition: 'Big', props: { seconds: 3 } })
  const units = [unit(1, card(1)), unit(2, card(2)), unit(3, card(3), { part: 'p2' })]
  const part = checkVideoRules([mk('max-count', { select: 'shots:Big', max: 1 })], units)
  assert.equal(part.length, 1)
  assert.match(part[0].evidence, /2 Big in part p1, at most 1/)
  assert.equal(checkVideoRules([mk('max-count', { select: 'shots:Big', max: 1, per: 'beat' })], units).length, 0)
  assert.equal(checkVideoRules([mk('max-count', { select: 'shots:Big', max: 2, per: 'video' })], units).length, 1)
})

test('max-count alive counts what is on screen at once', () => {
  const r = mk('max-count', { select: 'events:x', max: 2, mode: 'alive', per: 'beat' })
  const s = shot([{ k: 'x', t: 0, end: 2 }, { k: 'x', t: 1, end: 3 }, { k: 'x', t: 1.5, end: 2.5 }, { k: 'x', t: 4, end: 4.5 }])
  const f = checkVideoRules([r], [unit(1, s)])
  assert.equal(f.length, 1)
  assert.match(f[0].evidence, /3 x alive at once/)
})

test('side-colour checks a colour map, per part or global, and consistency without one', () => {
  const ev = (side, colour) => ({ k: 'ring', t: 0, end: 1, side, colour })
  const bad = unit(1, shot([ev('a', '#FFD84A'), ev('b', '#00ff00')]))
  const map = mk('side-colour', { select: 'events:ring', colours: 'a=#ffd84a,b=#e8483a' })
  const f = checkVideoRules([map], [bad])
  assert.equal(f.length, 1)
  assert.match(f[0].evidence, /side "b" is #00ff00, the rule says #e8483a/)
  const perPart = mk('side-colour', { select: 'events:ring', colours: '{"p2":{"a":"#111111"}}' })
  assert.equal(checkVideoRules([perPart], [bad]).length, 0)
  const free = mk('side-colour', { select: 'events:ring' })
  const f2 = checkVideoRules([free], [unit(1, shot([ev('a', '#111111')])), unit(2, shot([ev('a', '#222222')]))])
  assert.equal(f2.length, 1)
  assert.match(f2[0].evidence, /earlier in part p1 \(beat 1\)/)
  // a different part may use another colour for the same side
  assert.equal(checkVideoRules([free], [unit(1, shot([ev('a', '#111111')])), unit(2, shot([ev('a', '#222222')]), { part: 'p2' })]).length, 0)
})

test('side-colour reads a card shot props.sides', () => {
  const card = { name: 'c', composition: 'Card', props: { seconds: 3, sides: { a: { colour: '#111' }, b: '#222' } } }
  const r = mk('side-colour', { select: 'shots:Card', colours: 'a=#111,b=#333' })
  assert.equal(checkVideoRules([r], [unit(1, card)]).length, 1)
})

test('manual rules fire nothing and are counted', () => {
  const rules = [mk('manual', { why: 'watch it' }, 'v1'), mk('min-hold', { select: 'events:x', min: 1 }, 'v2')]
  assert.deepEqual(checkVideoRules([rules[0]], [unit(1, shot([]))]), [])
  assert.deepEqual(manualCount(rules), { total: 2, manual: 1 })
})

test('a rule with a part only judges that part', () => {
  const r = mk('min-hold', { select: 'events:x', min: 1, part: 'p2' })
  assert.equal(checkVideoRules([r], [unit(1, shot([{ k: 'x', t: 0, end: 0.1 }]))]).length, 0)
})

test('severity error is carried to the flag', () => {
  const r = mk('min-hold', { select: 'events:x', min: 1, severity: 'error' })
  assert.equal(checkVideoRules([r], [unit(1, shot([{ k: 'x', t: 0, end: 0.1 }]))])[0].severity, 'error')
})

test('addVideoRule writes rules/video-rules.json with ids v1, v2 and loadVideoRules reads it back', () => {
  const root = mkdtempSync(join(tmpdir(), 'vr-'))
  const a = addVideoRule(root, 'min-hold', { select: 'events:x', min: 0.5 }, { quote: 'one', date: '2026-12-12' })
  const b = addVideoRule(root, 'manual', { why: 'w' }, { quote: 'two' })
  assert.equal(a.id, 'v1'); assert.equal(b.id, 'v2')
  assert.match(b.date, /^\d{4}-\d{2}-\d{2}$/)
  const { rules, problems } = loadVideoRules(root)
  assert.deepEqual(problems, [])
  assert.equal(rules.length, 2)
  assert.match(ruleLine(rules[0]), /^v1 min-hold 2026-12-12: events:x stays up at least 0.5 s/)
})

test('loadVideoRules reports a broken file and a missing quote', () => {
  const root = mkdtempSync(join(tmpdir(), 'vr-'))
  assert.deepEqual(loadVideoRules(root), { rules: [], problems: [] })
  addVideoRule(root, 'manual', { why: 'w' }, { quote: 'q' })
  const file = join(root, 'rules', 'video-rules.json')
  const doc = JSON.parse(readFileSync(file, 'utf8')); delete doc.rules[0].quote
  writeFileSync(file, JSON.stringify(doc))
  assert.match(loadVideoRules(root).problems[0], /no owner quote/)
  writeFileSync(file, '{nope')
  assert.match(loadVideoRules(root).problems[0], /cannot be read/)
})

test('unitsFromQa joins beats, motion shots and raw beats', () => {
  const s = shot([])
  const I = { beats: [{ n: 4, i: 0, label: 'L', len: 6 }], shotFor: new Map([[4, { ...s, part: 'pp' }]]), raw: { beats: [{ overlay: { at: 1 }, section: 'S' }] }, motion: { defaults: {} } }
  const [u] = unitsFromQa(I)
  assert.equal(u.part, 'pp'); assert.equal(u.beat, 4); assert.equal(u.raw.overlay.at, 1)
})

const run = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd, env: { ...process.env, YT_PROJECT: cwd } })

test('yt rules add-video and list-video work from a video folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'vr-cli-'))
  writeFileSync(join(root, 'video.json'), '{}')
  const add = run(['add-video', 'marks stay long enough', '--kind', 'min-hold', '--select', 'events:ping', '--min', '0.5'], root)
  assert.equal(add.status, 0, add.stderr)
  assert.match(add.stdout, /added v1 min-hold/)
  const man = run(['add-video', 'cards look designed', '--kind', 'manual', '--why', 'watch the cards'], root)
  assert.equal(man.status, 0, man.stderr)
  const list = run(['list-video'], root)
  assert.equal(list.status, 0, list.stderr)
  assert.match(list.stdout, /^v1 min-hold .*events:ping stays up at least 0.5 s/m)
  assert.match(list.stdout, /1 of 2 rules are manual \(not enforced\)/)
  assert.ok(existsSync(join(root, 'rules', 'video-rules.json')))
  const bad = run(['add-video', 'x', '--kind', 'min-hold'], root)
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /--select/)
  assert.equal(run(['add-video', '--kind', 'manual', '--why', 'w'], root).status, 1)
})

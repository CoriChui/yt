// skills/overnight/scripts/night.py: the night's state on disk.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const NIGHT = join(FOUNDATION_ROOT, 'skills', 'overnight', 'scripts', 'night.py')
const run = (...a) => spawnSync('python3', ['-I', NIGHT, ...a], { encoding: 'utf8' })
function night() {
  const d = mkdtempSync(join(tmpdir(), 'yt-night-'))
  assert.equal(run('init', d, '--beats', '1,2,17b', '--stop', '07:00', '--cap', '40').status, 0)
  return { d, state: () => JSON.parse(readFileSync(join(d, 'state.json'), 'utf8')), put: (f) => (writeFileSync(join(d, f), 'x'), join(d, f)) }
}

test('a night is made once, with every beat', () => {
  const n = night()
  assert.deepEqual(Object.keys(n.state().beats), ['1', '2', '17b'])
  assert.notEqual(run('init', n.d, '--beats', '1', '--stop', '07:00', '--cap', '1').status, 0)
})

test('a beat moves, an unknown beat or step does not, and a pass needs the frame file that was checked', () => {
  const n = night()
  assert.equal(run('set', n.d, '2', 'shot', 'done').status, 0)
  assert.equal(n.state().beats[2].shot.state, 'done')
  assert.notEqual(run('set', n.d, '99', 'shot', 'done').status, 0)
  assert.notEqual(run('set', n.d, '2', 'banana', 'done').status, 0)
  assert.notEqual(run('set', n.d, '2', 'look', 'pass').status, 0)
  assert.equal(run('set', n.d, '2', 'look', 'pass', '--file', n.put('f.jpg')).status, 0)
})

test('a stand-in needs its reason, can\'t pass look and is listed as not real', () => {
  const n = night()
  assert.notEqual(run('set', n.d, '2', 'shot', 'standin').status, 0)
  assert.equal(run('set', n.d, '2', 'shot', 'standin', '--why', 'scripted run').status, 0)
  assert.notEqual(run('set', n.d, '2', 'look', 'pass', '--file', n.put('f.jpg')).status, 0)
  assert.match(run('status', n.d).stdout, /^2 +NOT REAL/m)
})

test('a pick is logged with its undo, and what the owner must do is its own list', () => {
  const n = night()
  assert.notEqual(run('pick', n.d, 'which look?', 'B').status, 0)
  assert.equal(run('pick', n.d, 'which look?', 'B', '--why', 'reads faster', '--undo', 'use A').status, 0)
  assert.match(readFileSync(join(n.d, 'picks.md'), 'utf8'), /use A/)
  run('skip', n.d, 'the upload', '--why', 'owner only')
  assert.match(readFileSync(join(n.d, 'left-for-owner.md'), 'utf8'), /the upload/)
})

test('the check: ok, then a stuck file, then a stall, then simpler and placeholder after tries', () => {
  const n = night()
  assert.match(run('tick', n.d).stdout, /OK/)
  const f = n.put('out.mp4')
  run('watch', n.d, 'r', f)
  utimesSync(f, 1, 1)
  const t = run('tick', n.d)
  assert.equal(t.status, 2)
  assert.match(t.stdout, /STUCK FILE r/)
  run('unwatch', n.d, 'r')
  for (let i = 0; i < 2; i++) run('set', n.d, '1', 'shot', 'failed', '--why', 'x')
  assert.match(run('tick', n.d).stdout, /SIMPLER beat 1/)
  run('set', n.d, '1', 'shot', 'failed', '--why', 'x')
  assert.match(run('tick', n.d).stdout, /PLACEHOLDER beat 1/)
  writeFileSync(join(n.d, 'state.json'), JSON.stringify({ ...n.state(), progressAt: 1 }))
  assert.match(run('tick', n.d).stdout, /STALLED/)
  run('finish', n.d)
  assert.match(run('tick', n.d).stdout, /FINISHED/)
})

import { mkdirSync, symlinkSync, lstatSync } from 'node:fs'

function real() {
  const base = mkdtempSync(join(tmpdir(), 'yt-night-real-'))
  const src = join(base, 'video')
  mkdirSync(join(src, 'capture'), { recursive: true })
  mkdirSync(join(src, 'sub'))
  writeFileSync(join(src, 'capture', 'a.mp4'), 'clip')
  writeFileSync(join(src, 'paper-edit.md'), 'the real paper edit')
  writeFileSync(join(src, 'sub', 'x.json'), '{}')
  // a file in the real folder that is itself a link, as in the bug
  writeFileSync(join(base, 'elsewhere.md'), 'elsewhere')
  symlinkSync(join(base, 'elsewhere.md'), join(src, 'linked.md'))
  return { base, src }
}

test('night copy: plain files are copied, only the named read-only folders are linked', () => {
  const { base, src } = real()
  const dest = join(base, 'night', 'video')
  const r = run('copy', src, dest, '--link', 'capture')
  assert.equal(r.status, 0, r.stderr)
  assert.ok(lstatSync(join(dest, 'capture')).isSymbolicLink())
  for (const f of ['paper-edit.md', 'linked.md', join('sub', 'x.json')]) assert.ok(!lstatSync(join(dest, f)).isSymbolicLink(), `${f} is a plain file`)
  assert.ok(lstatSync(join(dest, 'sub')).isDirectory() && !lstatSync(join(dest, 'sub')).isSymbolicLink())
  // writing in the copy leaves the real file alone
  writeFileSync(join(dest, 'paper-edit.md'), 'draft overwrote it')
  assert.equal(readFileSync(join(src, 'paper-edit.md'), 'utf8'), 'the real paper edit')
  assert.equal(run('guard', dest).status, 0)
  assert.notEqual(run('copy', src, join(base, 'n2'), '--link', 'nope').status, 0)
})

test('night guard: a linked file, or a link nobody asked for, in the copy fails', () => {
  const { base, src } = real()
  const dest = join(base, 'night', 'video')
  run('copy', src, dest, '--link', 'capture')
  symlinkSync(join(src, 'paper-edit.md'), join(dest, 'peek.md'))
  const g = run('guard', dest)
  assert.notEqual(g.status, 0)
  assert.match(g.stderr, /peek\.md/)
  const dest2 = join(base, 'night', 'video2')
  run('copy', src, dest2)
  symlinkSync(join(src, 'sub'), join(dest2, 'sneaky'))
  assert.match(run('guard', dest2).stderr, /sneaky/)
})

test('a night command never writes through a link out of the night folder', () => {
  const n = night()
  const outside = join(mkdtempSync(join(tmpdir(), 'yt-night-out-')), 'picks.md')
  writeFileSync(outside, 'real file\n')
  symlinkSync(outside, join(n.d, 'picks.md'))
  const r = run('pick', n.d, 'which?', 'A', '--why', 'w', '--undo', 'u')
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /outside the night folder/)
  assert.equal(readFileSync(outside, 'utf8'), 'real file\n')
})

test('the night skill holds the look check to the slick bar and briefs the designer with a story, not a shot list', () => {
  const skill = readFileSync(join(FOUNDATION_ROOT, 'skills', 'overnight', 'SKILL.md'), 'utf8')
  const checks = skill.slice(skill.indexOf('## Checks'), skill.indexOf('## The 10-minute check'))
  assert.match(checks, /slick-motion-bar\.md/)
  for (const w of ['always moving', 'one hero', 'caused transitions', 'highlight on the named thing', 'slideshow']) assert.ok(checks.includes(w), w)
  assert.match(checks, /look fail/)
  const order = skill.slice(skill.indexOf('## Order'), skill.indexOf('## Checks'))
  assert.match(order, /story of the whole piece/)
  assert.match(order, /slick-motion-bar\.md/)
  assert.match(order, /Never a list of shots/)
})

// night todo: which order steps are already built and current, from yt's own dry runs (a fake yt stands in here).
function fakeYt(script) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-todo-'))
  mkdirSync(join(dir, 'video'))
  writeFileSync(join(dir, 'video', 'motion.json'), JSON.stringify({ shots: [{ name: 'a' }] }))
  const bin = join(dir, 'fake-yt')
  writeFileSync(bin, `#!/bin/sh\n${script}\n`)
  chmodSync(bin, 0o755)
  return { dir, bin }
}
const todo = (f) => spawnSync('python3', ['-I', NIGHT, 'todo', f.dir], { encoding: 'utf8', env: { ...process.env, YT_BIN: f.bin } }).stdout

test('night todo skips voice, music and effects that are built and current', () => {
  const f = fakeYt(`case "$*" in
"voice clone apply --dry-run") echo "dry run: 0 lines to make (0 characters), 115 cached";;
"audio music follow") echo "Every music cue is on its beats.";;
*) exit 0;; esac`)
  const out = todo(f)
  assert.match(out, /^SKIP voice /m)
  assert.match(out, /^SKIP music /m)
  assert.match(out, /^SKIP effects /m)
  assert.match(out, /^UNKNOWN renders 1 motion shots/m)
})

test('night todo says DO when lines are still to make or a pick names a gone beat', () => {
  const f = fakeYt(`case "$*" in
"voice clone apply --dry-run") echo "dry run: 12 lines to make (900 characters), 100 cached";;
"audio music follow") echo "Every music cue is on its beats.";;
"audio music apply") echo "yt audio: a music cue names beat 239, which is gone from the cut"; exit 1;;
"audio sfx apply") echo "yt audio: the cut was retimed; open the studio again"; exit 1;;
esac`)
  const out = todo(f)
  assert.match(out, /^DO voice 12 lines/m)
  assert.match(out, /^DO music .*beat 239/m)
  assert.match(out, /^DO effects .*retimed/m)
})

test('night todo says UNKNOWN when a check cannot run, and SKIP renders with no motion shots', () => {
  const f = fakeYt('echo "voice: no clone set"; exit 1')
  writeFileSync(join(f.dir, 'video', 'motion.json'), '{"shots":[]}')
  const out = todo(f)
  assert.match(out, /^UNKNOWN voice /m)
  assert.match(out, /^SKIP renders /m)
})

// final renders: the final-quality focus and motion renders are a step of their own, so a gate stop never leaves them undone.
function finalFixture({ cutAgeMin = 60, storyboard = false, shots = 1 } = {}) {
  const f = fakeYt('echo "$@" >> "$(dirname "$0")/calls.log"; exit 0')
  writeFileSync(join(f.dir, 'video', 'motion.json'), JSON.stringify({ shots: Array.from({ length: shots }, (_, i) => ({ name: 's' + i })) }))
  const cut = join(f.dir, 'video', 'cut.json')
  writeFileSync(cut, '{}')
  const t = Date.now() / 1000 - cutAgeMin * 60
  utimesSync(cut, t, t)
  if (storyboard) {
    mkdirSync(join(f.dir, 'video', 'storyboard'), { recursive: true })
    writeFileSync(join(f.dir, 'video', 'storyboard', 'approvals.jsonl'), '{}\n')
  }
  return f
}
const finalLine = (f) => todo(f).split('\n').find((l) => /final-renders/.test(l)) ?? ''

test('night todo says DO final-renders once the cut has been still for a while, or the storyboard is made', () => {
  assert.match(finalLine(finalFixture({ cutAgeMin: 60 })), /^DO final-renders /)
  assert.match(finalLine(finalFixture({ cutAgeMin: 1, storyboard: true })), /^DO final-renders /)
})

test('night todo says SKIP final-renders while the cut is still changing and no storyboard exists', () => {
  assert.match(finalLine(finalFixture({ cutAgeMin: 1 })), /^SKIP final-renders .*still changing/)
})

test('night final-renders renders focus and motion finals in the background, and todo then says SKIP until the cut changes', async () => {
  const f = finalFixture({ cutAgeMin: 60 })
  const r = spawnSync('python3', ['-I', NIGHT, 'final-renders', f.dir], { encoding: 'utf8', env: { ...process.env, YT_BIN: f.bin } })
  assert.equal(r.status, 0, r.stderr)
  const exitFile = join(f.dir, 'final-renders.exit')
  for (let i = 0; i < 100 && !existsSync(exitFile); i++) await new Promise((res) => setTimeout(res, 100))
  assert.equal(readFileSync(exitFile, 'utf8').trim(), '0')
  const calls = readFileSync(join(f.dir, 'calls.log'), 'utf8')
  assert.match(calls, /cut focus .*cut\.json --final/)
  assert.match(calls, /motion render .*motion\.json --final/)
  assert.match(finalLine(f), /^SKIP final-renders .*current/)
  const t = Date.now() / 1000 - 30 * 60 + 600
  utimesSync(join(f.dir, 'video', 'cut.json'), t, t)
  assert.match(finalLine(f), /^DO final-renders /)
})

test('night final-renders leaves motion out when the video has no motion shots', async () => {
  const f = finalFixture({ cutAgeMin: 60, shots: 0 })
  spawnSync('python3', ['-I', NIGHT, 'final-renders', f.dir], { encoding: 'utf8', env: { ...process.env, YT_BIN: f.bin } })
  const exitFile = join(f.dir, 'final-renders.exit')
  for (let i = 0; i < 100 && !existsSync(exitFile); i++) await new Promise((res) => setTimeout(res, 100))
  assert.doesNotMatch(readFileSync(join(f.dir, 'calls.log'), 'utf8'), /motion render/)
})

test('the night skill and morning report name the final renders step, and a gate stop never skips it', () => {
  const skill = readFileSync(join(FOUNDATION_ROOT, 'skills', 'overnight', 'SKILL.md'), 'utf8')
  assert.match(skill, /`night todo` says SKIP final-renders/)
  assert.match(skill, /night final-renders/)
  assert.match(skill, /gate stop/)
  const morning = readFileSync(join(FOUNDATION_ROOT, 'skills', 'overnight', 'morning.md'), 'utf8')
  assert.match(morning, /final renders/i)
})

test('the night skill tells every step to skip what night todo says is done, and re-fits picks instead of re-proposing', () => {
  const s = readFileSync(join(FOUNDATION_ROOT, 'skills', 'overnight', 'SKILL.md'), 'utf8')
  assert.match(s, /Skip it when `night todo` says SKIP voice/)
  assert.match(s, /Skip it when `night todo` says SKIP renders/)
  assert.match(s, /Skip music when `night todo` says SKIP music/)
  assert.match(s, /re-fit with `yt audio music follow --write`, never proposed again/)
})

test('the check says PREVIEW STALE when cut.json is over 20 min newer than the newest focused preview', () => {
  const n = night()
  const pdir = mkdtempSync(join(tmpdir(), 'yt-night-prev-'))
  mkdirSync(join(n.d, 'video'))
  const cut = join(n.d, 'video', 'cut.json')
  writeFileSync(cut, '{}')
  const prev = join(pdir, 'cut-focus.mp4')
  writeFileSync(prev, 'x')
  const env = { ...process.env, YT_NIGHT_PREVIEW_DIR: pdir }
  const tick = () => spawnSync('python3', ['-I', NIGHT, 'tick', n.d], { encoding: 'utf8', env }).stdout
  const t0 = Date.now() / 1000
  utimesSync(prev, t0, t0)
  utimesSync(cut, t0 + 19 * 60, t0 + 19 * 60)
  assert.doesNotMatch(tick(), /PREVIEW STALE/)
  utimesSync(cut, t0 + 25 * 60, t0 + 25 * 60)
  assert.match(tick(), /PREVIEW STALE 25: .*yt cut preview --focus --for-review/)
  utimesSync(prev, t0 + 30 * 60, t0 + 30 * 60)
  assert.doesNotMatch(tick(), /PREVIEW STALE/)
})

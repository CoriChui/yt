import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { cutHash } from '../../roughcut/lib/cut-hash.mjs'
import { approve, approvalStatus, clearApproval, storyboardGate } from '../lib/approval.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const sample = JSON.parse(readFileSync(join(here, '..', '..', '..', 'sample', 'cut.json'), 'utf8'))
const { config } = loadConfig(null)
const root = () => mkdtempSync(join(tmpdir(), 'yt-appr-'))
const now = () => new Date('2026-11-10T12:00:00.000Z')
// the storyboard the owner was shown: its sidecar record
const shown = (cut, motion = null) => ({ hash: cutHash(cut, { motion }), at: now().toISOString() })
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0

test('an approval holds while the cut stays the same, and goes stale with the beat that changed', () => {
  const r = root()
  approve(r, sample, 'looks right', { config, record: shown(sample), now })
  assert.equal(approvalStatus(r, sample, { config }).state, 'approved')
  const tidied = structuredClone(sample)
  tidied.beats[0].note = 'moved a note'
  assert.equal(approvalStatus(r, tidied, { config }).state, 'approved', 'notes and formatting do not count')
  const changed = structuredClone(sample)
  changed.beats[1].voice = 'A new line.'
  const s = approvalStatus(r, changed, { config })
  assert.equal(s.state, 'stale')
  assert.deepEqual(s.changed, ['beat 2 at 0:01.0'])
  const longer = { ...sample, beats: [...sample.beats, { label: 'More', placeholder: 2 }] }
  assert.deepEqual(approvalStatus(r, longer, { config }).changed, ['beat 4 at 0:08.0 is new'])
  const music = { ...sample, music: [{ src: 'A', from: 1 }] }
  assert.deepEqual(approvalStatus(r, music, { config }).changed, ['the music'])
})

test('clear voids the newest approval; with nothing to clear it writes nothing', () => {
  const r = root()
  assert.equal(clearApproval(r, { now }), null)
  assert.equal(existsSync(join(r, 'storyboard', 'approvals.jsonl')), false)
  approve(r, sample, 'yes', { config, record: shown(sample), now })
  assert.equal(clearApproval(r, { now }).words, 'yes')
  assert.equal(approvalStatus(r, sample, { config }).state, 'none')
})

test('an approval is refused for a cut nobody saw, a cut that does not read, or no beats', () => {
  const r = root()
  assert.throws(() => approve(r, sample, 'yes', { config, record: null, now }), /make the storyboard with yt storyboard and show it first/)
  const changed = structuredClone(sample)
  changed.beats[1].voice = 'A new line.'
  assert.throws(() => approve(r, changed, 'yes', { config, record: shown(sample), now }), /make the storyboard with yt storyboard and show it first/, 'the sheet shows another cut')
  const broken = structuredClone(sample)
  broken.beats[0].src = 'nope'
  assert.throws(() => approve(r, broken, 'yes', { config, record: shown(broken), now }), /the cut list has problems: run yt cut lint/)
  assert.throws(() => approve(r, { ...sample, beats: [] }, 'yes', { config, record: shown({ ...sample, beats: [] }), now }), /the cut list has no beats/)
  assert.equal(existsSync(join(r, 'storyboard', 'approvals.jsonl')), false, 'nothing recorded')
})

test('a cut list with problems never crashes status or the build gate', () => {
  const r = root()
  approve(r, sample, 'yes', { config, record: shown(sample), now })
  const broken = structuredClone(sample)
  broken.beats[0].src = 'nope'
  broken.beats[1].in = 'x:y'
  const s = approvalStatus(r, broken, { config })
  assert.equal(s.state, 'broken')
  assert.match(s.message, /the cut list has problems: run yt cut lint/)
  assert.deepEqual(storyboardGate(r, broken, { config, final: true }), { ok: true, message: null }, 'lint, the first step, stops the build and names the problems')
})

test('the gate: a final build needs a current approval, a rough build only warns', () => {
  const r = root()
  const none = storyboardGate(r, sample, { config, final: true })
  assert.equal(none.ok, false)
  assert.match(none.message, /the storyboard is not approved: run yt storyboard, show it to the owner, and record their yes/)
  const rough = storyboardGate(r, sample, { config, final: false })
  assert.equal(rough.ok, true)
  assert.match(rough.message, /not approved/)
  approve(r, sample, 'go', { config, record: shown(sample), now })
  const changed = structuredClone(sample)
  changed.beats[0].in = 0.5
  const stale = storyboardGate(r, changed, { config, final: true })
  assert.equal(stale.ok, false)
  assert.match(stale.message, /changed since the owner approved it: beat 1 at 0:00\.0/)
  assert.deepEqual(storyboardGate(r, sample, { config, final: true }), { ok: true, message: null })
})

const yt = join(here, '..', '..', 'yt', 'yt.mjs')
function video(cut = sample) {
  const dir = root()
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: join(dir, 'out'), outputBase: join(dir, 'base') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(cut))
  const run = (...a) => spawnSync(process.execPath, [yt, 'storyboard', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  return { dir, run }
}

test('approve needs the storyboard made first, prints its undo, and is kept out of up-arrow recall', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const { run } = video()
  assert.equal(run('approve').status, 2, 'approve needs the owner\'s words')
  const early = run('approve', '--words', 'looks right to me')
  assert.equal(early.status, 1)
  assert.match(early.stderr, /make the storyboard with yt storyboard and show it first/)
  const made = run()
  assert.equal(made.status, 0, made.stderr)
  const ok = run('approve', '--words', 'looks right to me')
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /undo: yt storyboard approve --clear/)
  assert.match(run('status').stdout, /approved .*"looks right to me"/)
  assert.match(run('approve', '--clear').stdout, /cleared/)
  assert.match(run('status').stdout, /not approved/)
  assert.ok(config.guard.noRecall.includes('yt storyboard approve*'))
})

test('the undo works on a broken cut, and a cut path before --clear is not mistaken for a flag value', () => {
  const r = root()
  approve(r, sample, 'yes', { config, record: shown(sample), now })
  const { dir, run } = video()
  mkdirSync(join(dir, 'storyboard'))
  writeFileSync(join(dir, 'storyboard', 'approvals.jsonl'), readFileSync(join(r, 'storyboard', 'approvals.jsonl')))
  writeFileSync(join(dir, 'cut.json'), '{ not json')
  const c = run('cut.json', '--clear')
  assert.equal(c.status, 2, 'approve comes first')
  const cleared = run('approve', 'cut.json', '--clear')
  assert.equal(cleared.status, 0, cleared.stderr)
  assert.match(cleared.stdout, /cleared the approval/)
})

test('status on a cut list with problems names yt cut lint, with no stack trace', () => {
  const broken = structuredClone(sample)
  broken.beats[0].src = 'nope'
  const { run } = video(broken)
  const s = run('status')
  assert.match(s.stdout + s.stderr, /the cut list has problems: run yt cut lint/)
  assert.doesNotMatch(s.stderr, /at .*\.mjs:\d+/)
})

test('status on an approval file that cannot be read is one plain line and a non-zero exit', () => {
  const { dir, run } = video()
  // a folder where the file should be: reading it throws EISDIR
  mkdirSync(join(dir, 'storyboard', 'approvals.jsonl'), { recursive: true })
  const s = run('status')
  assert.notEqual(s.status, 0)
  assert.equal(s.stdout, '')
  assert.equal(s.stderr.trim().split('\n').length, 1, s.stderr)
  assert.match(s.stderr, /^yt storyboard: .*approvals\.jsonl could not be read/)
  assert.doesNotMatch(s.stderr, /at .*\.mjs:\d+/)
})

test('yt storyboard takes no frames while OBS records, and the hooks hold it back; approve and status stay free', () => {
  const { dir, run } = video()
  mkdirSync(join(dir, 'base', 'other', 'state'), { recursive: true })
  writeFileSync(join(dir, 'base', 'other', 'state', 'recording.json'), '{}')
  const r = run()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /OBS is recording/)
  assert.equal(existsSync(join(dir, 'out', 'storyboard')), false, 'no frames taken')
  assert.match(run('status').stdout, /not approved yet/)
  const heavy = config.guard.heavyCommands.map(p => new RegExp(p))
  const blocked = (c) => heavy.some(re => re.test(c))
  for (const c of ['yt storyboard', 'yt storyboard cut.json', 'cd v && yt storyboard']) assert.ok(blocked(c), c)
  for (const c of ['yt storyboard approve --words "yes"', 'yt storyboard approve --clear', 'yt storyboard status']) assert.ok(!blocked(c), c)
})

// the sample's beat 3 carries the motion shot "title" (sample/motion.json: one Card with no engine)
const sampleMotion = JSON.parse(readFileSync(join(here, '..', '..', '..', 'sample', 'motion.json'), 'utf8'))
const onRemotion = () => { const m = structuredClone(sampleMotion); m.shots[0].engine = 'remotion'; return m }
// beat 3's fingerprint while Remotion drew the Card (recorded in an approval made then)
const REMOTION_BEAT_3 = 'ff81a0f8f2a57a92'
/** Makes the newest approval look as one made while Remotion drew beat 3: another cut hash, and the old fingerprint for that beat. */
function asBeforeRemotionWentAway(r) {
  const file = join(r, 'storyboard', 'approvals.jsonl')
  const e = JSON.parse(readFileSync(file, 'utf8').trim().split('\n').at(-1))
  e.hash = 'made-while-remotion-drew-beat-3'
  e.beats[2] = REMOTION_BEAT_3
  writeFileSync(file, `${JSON.stringify(e)}\n`)
}

test('an approval made while Remotion drew a shot reads as stale on that beat, never as approved, whatever the shot says now', () => {
  const r = root()
  approve(r, sample, 'looks right', { config, motion: sampleMotion, record: shown(sample, sampleMotion), now })
  asBeforeRemotionWentAway(r)
  for (const motion of [sampleMotion, onRemotion()]) {
    const s = approvalStatus(r, sample, { config, motion })
    assert.equal(s.state, 'stale')
    assert.deepEqual(s.changed, ['beat 3 at 0:05.0'], 'only the beat whose picture changed, the footage beats stay as approved')
    assert.equal(storyboardGate(r, sample, { config, final: true, motion }).ok, false, 'a final build is stopped')
    assert.match(storyboardGate(r, sample, { config, final: true, motion }).message, /changed since the owner approved it: beat 3/)
  }
})

test('an approval made on the current engine stays current for a shot with no engine, one that says hyperframes and one that still says remotion', () => {
  const r = root()
  approve(r, sample, 'yes', { config, motion: sampleMotion, record: shown(sample, sampleMotion), now })
  assert.equal(approvalStatus(r, sample, { config, motion: sampleMotion }).state, 'approved')
  const hf = structuredClone(sampleMotion)
  hf.shots[0].engine = 'hyperframes'
  assert.equal(approvalStatus(r, sample, { config, motion: hf }).state, 'approved', 'writing the default out changes nothing')
  assert.equal(approvalStatus(r, sample, { config, motion: onRemotion() }).state, 'approved', 'a shot that says remotion is drawn the same way')
})

test('a night approval needs the owner\'s own first, passes a final with a note, and the owner\'s next one replaces it', () => {
  const r = root()
  const changed = structuredClone(sample)
  changed.beats[1].voice = 'A night line.'
  assert.throws(() => approve(r, changed, 'standing words', { config, record: shown(changed), night: '/n', now }), /owner's own storyboard approval first/)
  approve(r, sample, 'looks right', { config, record: shown(sample), now })
  assert.equal(storyboardGate(r, changed, { config, final: true }).ok, false)
  approve(r, changed, 'standing words', { config, record: shown(changed), night: '/n', now })
  const g = storyboardGate(r, changed, { config, final: true })
  assert.equal(g.ok, true)
  assert.match(g.message, /overnight build/)
  approve(r, changed, 'yes', { config, record: shown(changed), now })
  assert.deepEqual(storyboardGate(r, changed, { config, final: true }), { ok: true, message: null })
  clearApproval(r)
  clearApproval(r)
  assert.equal(approvalStatus(r, sample, { config }).state, 'approved', 'clearing the night one goes back to the owner\'s')
})

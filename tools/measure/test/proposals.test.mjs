// yt measure propose: one video's dip is a note; the same kind of dip in two videos is one proposal that
// names both by timeline time; the tool never changes config. yt doctor fails until analytics is connected
// and the reach report job exists, since the reach reports only reach back 30 days from the job.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { checkAnalytics } from '../../doctor/lib/checks.mjs'
import { findingsOf, mergeNotes, proposalsFrom } from '../lib/proposals.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const { config } = loadConfig(null)

// plain footage under narration (no push-in), 8 s from 1:04 to 1:12 in one video and 5.5 s in another
const cutWith = (before, plainSec) => ({
  name: 'P', fps: 30, media: { A: '/m/a.mp4' },
  beats: [
    { label: 'Open', placeholder: before, shows: 'artifact' },
    { label: 'Long log', src: 'A', in: 0, dur: plainSec, shows: 'process', voice: 'Then it ran the tests, one by one, for a while.' },
    { label: 'Rings', placeholder: 60, shows: 'artifact', peak: 'reveal' },
  ],
})
const reading = (label, dipSec, beat) => ({ label, takenAt: '2026-11-10T10:00:00Z', dips: [{ at: fmt(dipSec), sec: dipSec, beat, points: 6.1 }], replays: [] })
const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`

test('a dip at plain footage under narration is a plain-footage finding with the beat length', () => {
  const f = findingsOf(reading('48h', 66, 2), { video: 'timer', raw: cutWith(64, 8), config })
  assert.equal(f.length, 1)
  assert.deepEqual({ ...f[0], takenAt: undefined }, { video: 'timer', label: '48h', takenAt: undefined, type: 'dip', kind: 'plain-footage', at: '1:06.0', beat: 2, beatLabel: 'Long log', shows: 'process', peak: null, lengthSec: 8, intoSec: 2, points: 6.1 })
})

test('one video\'s dip is a note, not a proposal', () => {
  const notes = findingsOf(reading('48h', 66, 2), { video: 'timer', raw: cutWith(64, 8), config })
  assert.deepEqual(proposalsFrom(notes, config), [])
})

test('two videos with the same kind of dip give one proposal naming both', () => {
  const a = findingsOf(reading('48h', 66, 2), { video: 'timer', raw: cutWith(64, 8), config })
  const b = findingsOf(reading('7d', 48, 2), { video: 'clock', raw: cutWith(45, 5.5), config })
  // the same video measured twice still counts once
  const a7 = findingsOf(reading('7d', 66, 2), { video: 'timer', raw: cutWith(64, 8), config })
  const p = proposalsFrom([...a, ...a7, ...b], config)
  assert.equal(p.length, 1)
  assert.deepEqual(p[0].change, { key: 'story.thresholds.plainFootageSec', from: 6, to: 5 })
  assert.equal(p[0].text, 'story.thresholds.plainFootageSec 6 -> 5: dips at plain footage over 5 s in timer 1:06.0 and clock 0:48.0')
})

test('re-reading the same video and label replaces its notes instead of adding to them', () => {
  const a = findingsOf(reading('48h', 66, 2), { video: 'timer', raw: cutWith(64, 8), config })
  const once = mergeNotes('', a, { video: 'timer', label: '48h' })
  const twice = mergeNotes(once, a, { video: 'timer', label: '48h' })
  assert.equal(twice.trim().split('\n').length, 1)
  const other = mergeNotes(twice, findingsOf(reading('7d', 66, 2), { video: 'timer', raw: cutWith(64, 8), config }), { video: 'timer', label: '7d' })
  assert.equal(other.trim().split('\n').length, 2)
})

const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')

test('yt measure propose prints and writes the proposals and never changes config', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-propose-'))
  const root = join(dir, 'video')
  mkdirSync(root)
  const base = join(dir, 'Movies')
  mkdirSync(base, { recursive: true })
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'timer', title: 'T', pitch: { id: 'p1' }, paths: { outputBase: base } }))
  writeFileSync(join(root, 'cut.json'), JSON.stringify(cutWith(64, 8)))
  const notes = [
    ...findingsOf(reading('48h', 66, 2), { video: 'timer', raw: cutWith(64, 8), config }),
    ...findingsOf(reading('7d', 48, 2), { video: 'clock', raw: cutWith(45, 5.5), config }),
  ]
  writeFileSync(join(base, 'measure-notes.jsonl'), notes.map((n) => JSON.stringify(n)).join('\n') + '\n')
  const before = [sha(join(FOUNDATION_ROOT, 'config', 'defaults.json')), sha(join(root, 'video.json'))]
  const r = spawnSync(process.execPath, [yt, 'measure', 'propose'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /story\.thresholds\.plainFootageSec 6 -> 5: dips at plain footage over 5 s in timer 1:06\.0 and clock 0:48\.0/)
  assert.match(r.stdout, /config is not changed/)
  assert.ok(existsSync(join(root, 'measure', 'proposals.md')))
  assert.match(readFileSync(join(root, 'measure', 'proposals.md'), 'utf8'), /plainFootageSec 6 -> 5/)
  assert.deepEqual([sha(join(FOUNDATION_ROOT, 'config', 'defaults.json')), sha(join(root, 'video.json'))], before)
})

test('doctor fails until analytics is connected and the reach report job exists', () => {
  assert.equal(checkAnalytics({ analytics_status: 'ok', reach_job_id: 'job1' }).level, 'ok')
  const noJob = checkAnalytics({ analytics_status: 'ok', reach_job_id: null })
  assert.equal(noJob.level, 'warn', 'a warning: it matters before the first upload, not for recording or building')
  assert.match(noJob.detail, /no reach report job/)
  assert.match(noJob.fix, /yt scout --channel agent-devlog auth-youtube/)
  assert.match(checkAnalytics({ analytics_status: 'ok', reach_job_id: null }, 'story').fix, /yt scout --channel story auth-youtube/)
  assert.equal(checkAnalytics({ analytics_status: 'not connected', reach_job_id: null }).level, 'warn')
  assert.equal(checkAnalytics(null).level, 'warn')
  assert.match(checkAnalytics(null).detail, /no scout database/)
  assert.match(checkAnalytics({ analytics_status: 'Google said no', reach_job_id: 'job1' }).detail, /Google said no/)
})

test('a re-read that finds nothing clears that video and label\'s earlier findings', () => {
  const a = findingsOf(reading('48h', 66, 2), { video: 'timer', raw: cutWith(64, 8), config })
  const b = findingsOf(reading('48h', 48, 2), { video: 'clock', raw: cutWith(45, 5.5), config })
  const before = mergeNotes(mergeNotes('', a, { video: 'timer', label: '48h' }), b, { video: 'clock', label: '48h' })
  const after = mergeNotes(before, [], { video: 'timer', label: '48h' })
  assert.deepEqual(after.trim().split('\n').map((l) => JSON.parse(l).video), ['clock'])
})

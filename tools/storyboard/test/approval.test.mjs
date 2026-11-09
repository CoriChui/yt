import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { approve, approvalStatus, clearApproval, storyboardGate } from '../lib/approval.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const sample = JSON.parse(readFileSync(join(here, '..', '..', '..', 'sample', 'cut.json'), 'utf8'))
const { config } = loadConfig(null)
const root = () => mkdtempSync(join(tmpdir(), 'yt-appr-'))
const now = () => new Date('2026-11-10T12:00:00.000Z')

test('an approval holds while the cut stays the same, and goes stale with the beat that changed', () => {
  const r = root()
  approve(r, sample, 'looks right', { config, now })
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
})

test('clear voids the newest approval; with nothing to clear it writes nothing', () => {
  const r = root()
  assert.equal(clearApproval(r, { now }), null)
  assert.equal(existsSync(join(r, 'storyboard', 'approvals.jsonl')), false)
  approve(r, sample, 'yes', { config, now })
  assert.equal(clearApproval(r, { now }).words, 'yes')
  assert.equal(approvalStatus(r, sample, { config }).state, 'none')
})

test('the gate: a final build needs a current approval, a rough build only warns', () => {
  const r = root()
  const none = storyboardGate(r, sample, { config, final: true })
  assert.equal(none.ok, false)
  assert.match(none.message, /the storyboard is not approved: run yt storyboard, show it to the owner, and record their yes/)
  const rough = storyboardGate(r, sample, { config, final: false })
  assert.equal(rough.ok, true)
  assert.match(rough.message, /not approved/)
  approve(r, sample, 'go', { config, now })
  const changed = structuredClone(sample)
  changed.beats[0].in = 0.5
  const stale = storyboardGate(r, changed, { config, final: true })
  assert.equal(stale.ok, false)
  assert.match(stale.message, /changed since the owner approved it: beat 1 at 0:00\.0/)
  assert.deepEqual(storyboardGate(r, sample, { config, final: true }), { ok: true, message: null })
})

test('approve prints its undo, and is kept out of up-arrow recall', () => {
  const yt = join(here, '..', '..', 'yt', 'yt.mjs')
  const dir = root()
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: join(dir, 'out') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(sample))
  const run = (...a) => spawnSync(process.execPath, [yt, 'storyboard', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  assert.equal(run('approve').status, 2, 'approve needs the owner\'s words')
  const ok = run('approve', '--words', 'looks right to me')
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /undo: yt storyboard approve --clear/)
  assert.match(run('status').stdout, /approved .*"looks right to me"/)
  assert.match(run('approve', '--clear').stdout, /cleared/)
  assert.match(run('status').stdout, /not approved/)
  assert.ok(config.guard.noRecall.includes('yt storyboard approve*'))
})

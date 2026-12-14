// yt voice clone apply holds the beats it is about to read to the video's voice style (owner, 2026-12-15, C339). --dry-run
// stands in for the read where a line passes, so no voice service is called.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { offStyleToRead } from '../lib/style-gate.mjs'

const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
const STYLE = 'building-games'
const live = (id, text) => ({ id, text, template: 'live', bank: 'live', method: 'live', style: STYLE, facts: [] })
const bank = (id, text) => ({ id, text, template: 't1', bank: 'b1', facts: [] })

function folder(t, { owner = false } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-clone-style-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const root = path.join(dir, 'video')
  const out = path.join(dir, 'out')
  fs.mkdirSync(root)
  const put = (f, x) => fs.writeFileSync(path.join(root, f), JSON.stringify(x))
  put('video.json', { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: out }, voice: { mode: 'lines', style: STYLE, clone: { voiceId: 'owner-clone', cache: path.join(dir, 'cache') } } })
  put('cut.json', { name: 'T', fps: 30, width: 320, height: 180, media: { A: path.join(root, 'clip.mp4') }, beats: [
    { label: 'a', src: 'A', in: 0, dur: 2, voice: 'In style.' },
    { label: 'b', src: 'A', in: 2, dur: 2, voice: 'Bank line.' },
    { label: 'c', src: 'A', in: 4, dur: 2, voice: 'Typed by hand.' },
  ] })
  put('voice-draft.json', { beats: [
    { label: 'a', versions: [live('1a', 'In style.')], picked: '1a', words: 'yes' },
    { label: 'b', versions: [bank('2a', 'Bank line.')], picked: '2a', words: 'yes' },
    { label: 'c', versions: [bank('3a', 'x')], picked: '3a', edited: 'Typed by hand.', words: 'mine' },
  ] })
  const run = (...args) => spawnSync(process.execPath, [yt, 'voice', 'clone', 'apply', ...args], { cwd: root, encoding: 'utf8', timeout: 30000, env: { ...process.env, YT_PROJECT: '' } })
  return { root, out, run, owner }
}

test('apply refuses an off-style beat, names the fix, and reads nothing', (t) => {
  const f = folder(t)
  const r = f.run('--dry-run')
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stderr, /1 line is not in the style "building-games", nothing was read/)
  assert.match(r.stderr, /\n {2}b: /)
  assert.match(r.stderr, /Fix: yt voice live --restyle --beats b\n/)
  assert.doesNotMatch(r.stderr, /\n {2}(a|c): /, 'in-style and owner-edited lines pass')
})

test('beats not being read are not checked', (t) => {
  const f = folder(t)
  const r = f.run('--beats', '1,3', '--dry-run')
  assert.doesNotMatch(r.stderr, /not in the style/)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(f.run('--beats', '2', '--dry-run').status, 1)
})

test('--allow-off-style needs --why, and with it goes on and logs the why', (t) => {
  const f = folder(t)
  const no = f.run('--allow-off-style', '--dry-run')
  assert.equal(no.status, 1)
  assert.match(no.stderr, /needs --why/)
  const ok = f.run('--allow-off-style', '--why', 'owner: keep the bank line', '--dry-run')
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
  assert.match(ok.stdout, /not in the style "building-games" \(--allow-off-style, why: owner: keep the bank line\)/)
  const log = fs.readdirSync(f.out, { recursive: true }).filter((n) => String(n).endsWith('timings.jsonl'))
  assert.ok(log.length, 'a timings log was written')
  assert.match(fs.readFileSync(path.join(f.out, log[0]), 'utf8'), /"kind":"override"[^\n]*"allowedBy":"owner: keep the bank line"/)
})

test('offStyleToRead only checks the numbered beats', (t) => {
  const f = folder(t)
  const raw = JSON.parse(fs.readFileSync(path.join(f.root, 'cut.json'), 'utf8'))
  assert.deepEqual(offStyleToRead({ root: f.root, config: {}, raw }).off.map((o) => o.label), ['b'])
  assert.deepEqual(offStyleToRead({ root: f.root, config: {}, raw, beats: new Set([1, 3]) }).off, [])
})

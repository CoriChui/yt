// Shared media keys and shot id clashes (lib/media-share.mjs), and yt cut src (lib/cut-src.mjs). The fixture beats come
// from a real animated story (what-if-boss-ai, night of 2026-12-08): three beats on key S0201 in three states.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { findBeat, freeKey, pointBeat } from '../lib/cut-src.mjs'
import { lint } from '../lib/lint.mjs'
import { fileShot, labelShot, reuseOf, sharedKeyWarnings, shotClashWarnings } from '../lib/media-share.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const fixture = () => JSON.parse(readFileSync(join(here, 'fixtures', 'shared-key-cut.json'), 'utf8'))
const where = (i) => `beat ${i + 1}`
const { config } = loadConfig(null)

test('shot ids from labels and file names; a reuse from the field or the note', () => {
  assert.equal(labelShot('S02-01 F-DESK'), 'S02-01')
  assert.equal(labelShot('Opening'), null)
  assert.equal(fileShot('/x/shots/S02-01.mp4'), 'S02-01')
  assert.equal(fileShot('/x/standins/office@4x.png'), null)
  assert.equal(reuseOf({ reuse: 'S02-01' }), 'S02-01')
  assert.equal(reuseOf({ note: 'S03-01 at 1:24.1. EDITED (stand-in). built clip S02-01, planned change: ...' }), 'S02-01')
  assert.equal(reuseOf({ note: 'NEW (stand-in).' }), null)
})

test('a key shared by beats in different states warns once, naming each beat and its state', () => {
  const w = sharedKeyWarnings(fixture(), where)
  assert.equal(w.length, 1)
  assert.match(w[0], /media key "S0201" \(S02-01\.mp4\)/)
  assert.match(w[0], /beat 2 \(standin: new shot not built yet\); beat 3 \(standin: built clip shown/)
  assert.match(w[0], /yt cut src <beat> <file>/)
  // the same state on every beat is a plain reuse: no warning
  const same = { media: { A: '/a.mp4' }, beats: [{ label: 'a', src: 'A' }, { label: 'b', src: 'A' }] }
  assert.deepEqual(sharedKeyWarnings(same, where), [])
})

test('a beat playing another shot\'s clip with no reuse mark warns; a marked reuse does not', () => {
  const cut = fixture()
  // as written, both beats on S02-01.mp4 under another id say so in their notes ("built clip S02-01")
  assert.deepEqual(shotClashWarnings(cut, where), [])
  // S05-08 without its "Stand-in frame: built clip S02-01" line is a new shot on another shot's clip
  cut.beats[3].note = cut.beats[3].note.replace(/ Stand-in frame:.*$/, '')
  const w = shotClashWarnings(cut, where)
  assert.equal(w.length, 1)
  assert.match(w[0], /^beat 4 plays S02-01\.mp4, the clip of shot S02-01/)
  assert.match(w[0], /yt cut src 4 <file>/)
  cut.beats[3].reuse = 'S02-01'
  assert.deepEqual(shotClashWarnings(cut, where), [])
})

test('yt cut lint says both, as warnings', () => {
  const cut = fixture()
  cut.beats[3].note = cut.beats[3].note.replace(/ Stand-in frame:.*$/, '')
  const r = lint(cut, { config })
  assert.ok(r.warnings.some((x) => /media key "S0201"/.test(x)))
  assert.ok(r.warnings.some((x) => /S05-08 F-SCREEN.*plays S02-01\.mp4/.test(x)))
})

test('a beat is found by number, label or shot id', () => {
  const { beats } = fixture()
  assert.equal(findBeat(beats, '3'), 2)
  assert.equal(findBeat(beats, 'S03-01 F-SCREEN'), 2)
  assert.equal(findBeat(beats, 'S05-08'), 3)
  assert.throws(() => findBeat(beats, '9'), /there is no beat 9/)
  assert.throws(() => findBeat(beats, 'S99-01'), /no beat is labelled/)
  assert.equal(freeKey({ A: 1, 'A-2': 1 }, 'A'), 'A-3')
})

test('a shared key: the beat gets its own key and the other beats keep theirs', () => {
  const cut = fixture()
  const r = pointBeat(cut, 'S05-08', '/new/S05-08.mp4', { inSec: 0 })
  assert.equal(r.created, true)
  assert.equal(r.key, 'S05-08')
  assert.deepEqual(r.others, [2, 3])
  assert.equal(r.raw.beats[3].src, 'S05-08')
  assert.equal(r.raw.beats[3].in, 0)
  assert.equal(r.raw.media['S05-08'], '/new/S05-08.mp4')
  assert.equal(r.raw.media.S0201, cut.media.S0201, 'the shared key is unchanged')
  assert.equal(cut.beats[3].src, 'S0201', 'the input is not changed')
  // the new key is free: a second repoint of another beat gets its own
  const r2 = pointBeat(r.raw, '2', '/new/S02-01.mp4')
  assert.equal(r2.key, 'S02-01')
})

test('a key used by one beat only is repointed in place', () => {
  const r = pointBeat(fixture(), '1', '/new/S01-05.mp4')
  assert.equal(r.created, false)
  assert.equal(r.key, 'S0105')
  assert.equal(r.raw.media.S0105, '/new/S01-05.mp4')
})

test('yt cut src writes the cut list and says what changed', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-cut-src-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'v', pitch: { id: 'p1' }, paths: { outputBase: join(dir, 'Movies') } }))
  writeFileSync(join(dir, 'cut.json'), `${JSON.stringify(fixture(), null, 2)}\n`)
  const clip = join(dir, 'S05-08.mp4')
  writeFileSync(clip, 'x')
  const cli = join(here, '..', 'cut.mjs')
  const r = spawnSync(process.execPath, [cli, 'src', '4', clip, '--in', '1.5'], { cwd: dir, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /now plays .*S05-08\.mp4 under its own key "S05-08"; key "S0201" is unchanged for beats 2, 3/)
  const after = JSON.parse(readFileSync(join(dir, 'cut.json'), 'utf8'))
  assert.equal(after.beats[3].src, 'S05-08')
  assert.equal(after.beats[3].in, 1.5)
  const missing = spawnSync(process.execPath, [cli, 'src', '4', join(dir, 'nope.mp4')], { cwd: dir, encoding: 'utf8' })
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /does not exist/)
})

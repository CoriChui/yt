// Every derived file of a cut says which cut list it came from, and a stale one is refused.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { cutHash } from '../lib/cut-hash.mjs'
import { checkStamp, cutStamp, readStamp, stampPath, writeStamp } from '../lib/stamp.mjs'
import { importFile, importFileName } from '../lib/resolve.mjs'
import { checkHandoff, readHandoffText } from '../build.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-stamp-'))
const raw = { media: { A: '/m/a.mp4' }, beats: [{ label: 'a', src: 'A', in: 0, dur: 2 }] }

test('the stamp is the cut fingerprint, so tidying labels leaves it alone and moving a beat changes it', () => {
  const s = cutStamp(raw)
  assert.equal(s, cutHash(raw))
  assert.equal(cutStamp({ ...raw, beats: [{ ...raw.beats[0], label: 'renamed', note: 'x' }] }), s)
  assert.notEqual(cutStamp({ ...raw, beats: [{ ...raw.beats[0], dur: 3 }] }), s)
})

test('a stamp is written beside the file and read back', () => {
  const f = path.join(tmp(), 'cut-focus.mp4')
  fs.writeFileSync(f, 'x')
  writeStamp(f, 'abc123', { cut: '/v/cut.json' })
  assert.equal(stampPath(f), `${f}.cut-stamp.json`)
  assert.equal(readStamp(f).cutHash, 'abc123')
  assert.equal(readStamp(path.join(tmp(), 'none.mp4')), null)
})

test('checkStamp passes a match and names the fix for a missing or different stamp', () => {
  const f = path.join(tmp(), 'cut-focus.mp4')
  fs.writeFileSync(f, 'x')
  assert.match(checkStamp(f, 'abc123', { fix: 'yt cut preview --focus' }), /no cut stamp.*yt cut preview --focus/)
  writeStamp(f, 'abc123', { cut: 'cut.json' })
  assert.equal(checkStamp(f, 'abc123', { fix: 'x' }), null)
  assert.match(checkStamp(f, 'def456', { fix: 'yt cut preview --focus', what: 'the preview' }), /the preview .*different cut list.*abc123.*def456.*yt cut preview --focus/)
})

test('only the video\'s main cut writes the main import file; any other list writes its own', () => {
  assert.equal(importFileName('/v/cut.json', '/v'), 'next-import.lua')
  assert.equal(importFileName('/v/options.json', '/v'), 'next-import-options.lua')
  assert.equal(importFileName('/v/sub/cut.json', '/v'), 'next-import-cut.lua', 'a cut.json elsewhere is not the main cut')
  assert.equal(importFileName('/v/cut.json', null), 'next-import.lua', 'no root known: by file name')
})

test('the Lua hand-off carries the stamp and the build reads it back', () => {
  const text = importFile({ fcpxml: '/o/cut.fcpxml', timelineName: 'T', project: 'p', markers: [], report: '/o/r.txt', cutHash: 'abc123' })
  assert.match(text, /cutHash = "abc123"/)
  assert.equal(readHandoffText(text).cutHash, 'abc123')
})

test('the Resolve click refuses a hand-off made from another cut list or with no stamp', () => {
  const h = { fcpxml: '/m/yt/sample/cut.fcpxml', timelineName: 'T', cutHash: 'abc123' }
  const base = { output: '/m/yt/sample', expected: 'T' }
  assert.equal(checkHandoff(h, { ...base, cutHash: 'abc123' }), null)
  assert.match(checkHandoff(h, { ...base, cutHash: 'zzz999' }), /different cut list/)
  assert.match(checkHandoff({ ...h, cutHash: null }, { ...base, cutHash: 'abc123' }), /no cut stamp/)
  assert.equal(checkHandoff({ ...h, cutHash: null }, base), null, 'no current stamp given: not checked')
})

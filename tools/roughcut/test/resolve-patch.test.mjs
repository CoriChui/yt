import assert from 'node:assert/strict'
import { test } from 'node:test'

import { selectionLine, selectUpdates, stateOf } from '../lib/resolve-patch.mjs'

const mk = (files, over = {}) => stateOf({
  timeline: 'T', project: 'p', fps: 30, width: 1920, height: 1080, audioFiles: ['v.wav', 'm.wav'],
  beats: files.map((f) => ({ file: f, inSec: 0, durFrames: 60 })), ...over,
})

test('no earlier import, --full: full', () => {
  assert.equal(selectUpdates(null, mk(['a'])).mode, 'full')
  assert.equal(selectUpdates(mk(['a']), mk(['a']), { full: true }).why, '--full')
})

test('same state: nothing to do', () => {
  assert.equal(selectUpdates(mk(['a', 'b']), mk(['a', 'b'])).mode, 'none')
})

test('one beat re-rendered: only that clip is patched, with its start frame', () => {
  const s = selectUpdates(mk(['a', 'b', 'c']), mk(['a', 'b2', 'c']))
  assert.equal(s.mode, 'patch')
  assert.deepEqual(s.changed, [2])
  assert.deepEqual(s.clips, [{ beat: 2, frame: 60, durFrames: 60, oldFile: 'b', newFile: 'b2' }])
})

test('length, count, in point, audio, format changes force a full import', () => {
  const prev = mk(['a', 'b'])
  assert.match(selectUpdates(prev, mk(['a', 'b'], { beats: [{ file: 'a', durFrames: 60 }, { file: 'b', durFrames: 75 }] })).why, /ripple/)
  assert.match(selectUpdates(prev, mk(['a'])).why, /beat count/)
  assert.match(selectUpdates(prev, mk(['a', 'b'], { beats: [{ file: 'a', durFrames: 60 }, { file: 'b', inSec: 2, durFrames: 60 }] })).why, /another part/)
  assert.match(selectUpdates(prev, mk(['a', 'b'], { audioFiles: ['v2.wav', 'm.wav'] })).why, /audio/)
  assert.match(selectUpdates(prev, mk(['a', 'b'], { fps: 60 })).why, /format/)
})

test('an old file shared with an unchanged beat is not swapped', () => {
  const s = selectUpdates(mk(['a', 'a']), mk(['a', 'a2']))
  assert.equal(s.mode, 'full')
  assert.match(s.why, /also played/)
})

test('two changed beats on one old file must agree', () => {
  assert.equal(selectUpdates(mk(['a', 'a']), mk(['x', 'x'])).mode, 'patch')
  assert.equal(selectUpdates(mk(['a', 'a']), mk(['x', 'y'])).mode, 'full')
})

test('audio order does not matter; lines say what happens', () => {
  assert.equal(mk(['a'], { audioFiles: ['m.wav', 'v.wav'] }).audio, mk(['a']).audio)
  assert.match(selectionLine(selectUpdates(mk(['a']), mk(['b']))), /swapped in the existing timeline/)
})

test('same content in another build folder is unchanged; a same-length swap patches in place', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path')
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-'))
  const w = (dir, name, txt) => { fs.mkdirSync(path.join(d, dir), { recursive: true }); const f = path.join(d, dir, name); fs.writeFileSync(f, txt); return f }
  const st = (dir, clip, voice) => stateOf({
    timeline: 'T', project: 'p', fps: 30, width: 1920, height: 1080,
    beats: [{ file: w(dir, 'a.mp4', 'aaa'), durFrames: 60 }, { file: w(dir, 'b.mp4', clip), durFrames: 60 }],
    audioFiles: [w(dir, 'voice.wav', voice)],
  })
  const prev = st('clips-1216-0013', 'bbb', 'voice1')
  assert.equal(selectUpdates(prev, st('clips-1216-0023', 'bbb', 'voice1')).mode, 'none')
  const s = selectUpdates(prev, st('clips-1216-0033', 'BBB', 'voice1'))
  assert.equal(s.mode, 'patch')
  assert.deepEqual(s.changed, [2])
  assert.equal(selectUpdates(prev, st('clips-1216-0043', 'bbb', 'voice2')).mode, 'full')
})

test('recordedState keeps the old path of an unchanged beat and takes the new one for a patched beat', async () => {
  const { recordedState } = await import('../lib/resolve-patch.mjs')
  const idOf = (f) => f.split('/').pop()
  const mkp = (dir, b) => stateOf({ timeline: 'T', project: 'p', fps: 30, width: 1, height: 1, idOf, beats: [{ file: `${dir}/a`, durFrames: 60 }, { file: `${dir}/${b}`, durFrames: 60 }] })
  const prev = mkp('old', 'b'); const next = mkp('new', 'b2')
  const sel = selectUpdates(prev, next)
  assert.equal(sel.mode, 'patch')
  const rec = recordedState(prev, next, sel)
  assert.deepEqual(rec.beats.map((b) => b.file), ['old/a', 'new/b2'])
})

test('contentId sees a one-byte change anywhere in a file, and ignores the folder', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path')
  const { contentId } = await import('../lib/resolve-patch.mjs')
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cid-'))
  const big = Buffer.alloc(20 * 1024 * 1024, 7)
  fs.writeFileSync(path.join(d, 'a.mp4'), big)
  fs.mkdirSync(path.join(d, 'x'))
  fs.writeFileSync(path.join(d, 'x', 'a.mp4'), big)
  const id = contentId(path.join(d, 'a.mp4'))
  assert.equal(contentId(path.join(d, 'x', 'a.mp4')), id)
  big[13 * 1024 * 1024 + 5] = 8
  fs.writeFileSync(path.join(d, 'x', 'a.mp4'), big)
  assert.notEqual(contentId(path.join(d, 'x', 'a.mp4')), id)
})

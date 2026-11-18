import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { evalRoot } from '../lib/paths.mjs'
import { mapOldCut, mediaFiles, snapshot } from '../lib/snapshot.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-'))
const write = (file, body = 'x') => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body)
  return file
}

// two recordings, one motion render that only has its draft, one music file
function fixture() {
  const dir = tmp()
  const media = {
    A: write(path.join(dir, 'rec', 'a.mp4'), 'aaa'),
    B: write(path.join(dir, 'rec', 'b.mp4'), 'bbb'),
    M: path.join(dir, 'motion', 'm.mp4'),
    tune: write(path.join(dir, 'music', 'tune.wav'), 'tune'),
  }
  write(path.join(dir, 'motion', 'm.draft.mp4'), 'draft')
  const cut = { name: 'Fixture', media, beats: [{ scene: 'S1', label: 'one', src: 'A', in: 0, dur: 2 }, { scene: 'S2', label: 'two', src: 'M', in: 0, dur: 2 }], music: [{ src: 'tune', from: 1 }] }
  const cutFile = write(path.join(dir, 'cut.json'), JSON.stringify(cut))
  const videoFile = write(path.join(dir, 'video.json'), JSON.stringify({ slug: 'fx', title: 'Fixture', paths: { outputBase: '/somewhere/else', raw: ['rec'] } }))
  const audioDir = path.join(dir, 'voice')
  write(path.join(audioDir, 'voice.wav'), 'wav')
  write(path.join(audioDir, 'voice.srt'), '1')
  const ocrCache = write(path.join(dir, 'ocr-cache.json'), '{}')
  const packagingDir = path.join(dir, 'packaging')
  write(path.join(packagingDir, 'upload.json'), '{}')
  write(path.join(packagingDir, 'description.txt'), 'text')
  write(path.join(packagingDir, 'thumbnail.png'), 'png')
  return { dir, cut, cutFile, videoFile, audioDir, ocrCache, packagingDir }
}

test('evalRoot is the _eval folder under the output base', () => {
  assert.equal(evalRoot({ paths: { outputBase: '/Users/x/Movies/yt' } }), '/Users/x/Movies/yt/_eval')
})

test('snapshot copies the cut, the config, the voice folder and the OCR cache, and never a media file', () => {
  const f = fixture()
  const dest = path.join(f.dir, '_eval', 'fx')
  const r = snapshot({ name: 'fx', ...f, dest })
  const has = (p) => fs.existsSync(path.join(dest, p))
  for (const p of ['cut.json', 'video.json', 'audio/voice.wav', 'audio/voice.srt', 'verify/ocr-cache.json', 'manifest.json', 'notes.md', 'packaging/upload.json', 'packaging/description.txt']) assert.ok(has(p), p)
  assert.ok(!has('packaging/thumbnail.png'), 'the thumbnail is in the manifest, not the copy')
  const all = fs.readdirSync(dest, { recursive: true })
  assert.ok(!all.some((p) => /\.(mp4|wav)$/.test(p) && !p.startsWith('audio')), `a media file was copied: ${all}`)
  assert.ok(r.written.every((p) => p.startsWith(dest)))
  const video = JSON.parse(fs.readFileSync(path.join(dest, 'video.json'), 'utf8'))
  assert.equal(video.paths.output, path.join(dest, 'out'))
  assert.equal('outputBase' in video.paths, false)
  assert.deepEqual(video.paths.raw, ['rec'])
  const paths = r.manifest.files.map((e) => e.path).sort()
  assert.deepEqual(paths, [f.cut.media.A, f.cut.media.B, f.cut.media.M, f.cut.media.tune, path.join(f.packagingDir, 'thumbnail.png')].sort())
  assert.deepEqual(r.manifest.files.filter((e) => e.missing).map((e) => e.path), [f.cut.media.M], 'the render that is not on disk is recorded as missing')
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8')), r.manifest)
})

test('mediaFiles lists each media path as the cut names it, and repeats nothing', () => {
  const f = fixture()
  const files = mediaFiles({ media: { ...f.cut.media, A2: f.cut.media.A } }, { root: f.dir })
  assert.deepEqual(files.sort(), Object.values(f.cut.media).sort())
  assert.ok(!files.some((p) => p.endsWith('.draft.mp4')), 'no draft is swapped in')
})

test('snapshot refuses to write over an existing snapshot unless replace is set', () => {
  const f = fixture()
  const dest = path.join(f.dir, '_eval', 'fx')
  snapshot({ name: 'fx', ...f, dest })
  assert.throws(() => snapshot({ name: 'fx', ...f, dest }), /already a snapshot/)
  write(path.join(dest, 'out', 'keep.txt'))
  snapshot({ name: 'fx', ...f, dest, replace: true })
  assert.ok(fs.existsSync(path.join(dest, 'out', 'keep.txt')), 'replace leaves out/ alone')
})

test('a media file that is not on disk is noted and recorded as missing in the manifest', () => {
  const f = fixture()
  fs.rmSync(f.cut.media.B)
  const dest = path.join(f.dir, '_eval', 'fx')
  const r = snapshot({ name: 'fx', ...f, dest })
  assert.deepEqual(r.missing.sort(), [f.cut.media.B, f.cut.media.M].sort())
  assert.ok(r.manifest.files.some((e) => e.path === f.cut.media.B && e.missing === true))
  assert.ok(fs.readFileSync(path.join(dest, 'notes.md'), 'utf8').includes(f.cut.media.B))
})

test('mapOldCut leaves a current cut unchanged', () => {
  const cut = { name: 'x', fps: 60, media: { A: 'a.mp4' }, beats: [{ scene: 'S', label: 'l', type: 'footage', src: 'A', dur: 2 }, { scene: 'S', label: 'g', type: 'graphic', src: 'A', dur: 2 }], music: [{ src: 'A', from: 1, underVoice: true }], sfx: [{ at: 1, file: 'tick.wav' }] }
  const before = structuredClone(cut)
  const r = mapOldCut(cut)
  assert.deepEqual(r.cut, before)
  assert.deepEqual(r.mapped, [])
  assert.deepEqual(cut, before, 'the input is not changed')
})

test('mapOldCut drops the top-level fields no foundation tool reads (targetSec, voiceTrack)', () => {
  const r = mapOldCut({ targetSec: 420, voiceTrack: '~/v.wav', beats: [] })
  assert.deepEqual(r.cut, { beats: [] })
  assert.equal(r.mapped.length, 2)
})

test('mapOldCut drops the beat fields role, takeaway and motion', () => {
  const r = mapOldCut({ beats: [{ label: 'a', role: 'hook', takeaway: 'x', motion: 'y' }, { label: 'b', role: 'setup' }] })
  assert.deepEqual(r.cut.beats, [{ label: 'a' }, { label: 'b' }])
  assert.deepEqual(r.mapped, ['dropped the beat field role on 2 beats', 'dropped the beat field takeaway on 1 beat', 'dropped the beat field motion on 1 beat'])
})

test('mapOldCut renames the beat type card to graphic', () => {
  const r = mapOldCut({ beats: [{ label: 'a', type: 'card' }, { label: 'b', type: 'footage' }] })
  assert.deepEqual(r.cut.beats.map((b) => b.type), ['graphic', 'footage'])
  assert.deepEqual(r.mapped, ['renamed the beat type card to graphic on 1 beat'])
})

test('mapOldCut takes the old sound-effect cues (music entries with an offset) out of music, and turns duck into underVoice', () => {
  const r = mapOldCut({ beats: [], music: [{ src: 'bed', from: 1, to: 3, duck: 13 }, { src: 'sfx-whoosh', from: 1, at: 0.02, len: 0.9, pitch: 2 }, { src: 'sting', from: 4 }] })
  assert.deepEqual(r.cut.music, [{ src: 'bed', from: 1, to: 3, underVoice: true }, { src: 'sting', from: 4 }])
  assert.equal(r.mapped.length, 2)
  assert.match(r.mapped[0], /removed 1 old sound-effect cue /)
})

test('replace clears the old snapshot files, a stale OCR cache included, and keeps out/', () => {
  const f = fixture()
  const dest = path.join(f.dir, '_eval', 'fx')
  snapshot({ name: 'fx', ...f, dest })
  write(path.join(dest, 'out', 'keep.txt'))
  snapshot({ name: 'fx', ...f, ocrCache: undefined, dest, replace: true })
  assert.ok(!fs.existsSync(path.join(dest, 'verify', 'ocr-cache.json')))
  assert.ok(fs.existsSync(path.join(dest, 'out', 'keep.txt')))
})

test('a folder that exists without a manifest (a half-written snapshot) is refused without replace', () => {
  const f = fixture()
  const dest = path.join(f.dir, '_eval', 'fx')
  write(path.join(dest, 'cut.json'), '{}')
  assert.throws(() => snapshot({ name: 'fx', ...f, dest }), /already/)
  snapshot({ name: 'fx', ...f, dest, replace: true })
  assert.ok(fs.existsSync(path.join(dest, 'manifest.json')))
})

test('a relative media path is written absolute, from the source video folder, in the copy and in the manifest', () => {
  const f = fixture()
  const proj = path.join(f.dir, 'proj')
  write(path.join(proj, 'rec', 'rel.mp4'), 'rel')
  const cutFile = write(path.join(f.dir, 'elsewhere', 'cut.json'), JSON.stringify({ media: { R: 'rec/rel.mp4' }, beats: [] }))
  const videoFile = write(path.join(proj, 'video.json'), JSON.stringify({ slug: 'fx', title: 'Fixture', paths: {} }))
  const dest = path.join(f.dir, '_eval', 'rel')
  const r = snapshot({ name: 'rel', cutFile, videoFile, dest })
  const want = path.join(proj, 'rec', 'rel.mp4')
  assert.equal(JSON.parse(fs.readFileSync(path.join(dest, 'cut.json'), 'utf8')).media.R, want)
  assert.deepEqual(r.manifest.files.map((e) => e.path), [want])
  assert.ok(!r.manifest.files[0].missing)
})

test('the source scratchpad.md is copied into the snapshot and noted; without one, notes.md says so', () => {
  const f = fixture()
  write(path.join(path.dirname(f.videoFile), 'scratchpad.md'), '## Decisions\n- one\n')
  const dest = path.join(f.dir, '_eval', 'sp')
  snapshot({ name: 'sp', ...f, dest })
  assert.equal(fs.readFileSync(path.join(dest, 'scratchpad.md'), 'utf8'), '## Decisions\n- one\n')
  assert.match(fs.readFileSync(path.join(dest, 'notes.md'), 'utf8'), /scratchpad\.md was copied/)
  fs.rmSync(path.join(path.dirname(f.videoFile), 'scratchpad.md'))
  snapshot({ name: 'sp', ...f, dest, replace: true })
  assert.ok(!fs.existsSync(path.join(dest, 'scratchpad.md')), 'a replace drops the old copy')
  assert.match(fs.readFileSync(path.join(dest, 'notes.md'), 'utf8'), /no scratchpad\.md in the source/)
})

test('replace keeps what belongs to the history of the snapshot: baseline, runs, replays, out, and the eval history above it', () => {
  const f = fixture()
  const root = path.join(f.dir, '_eval')
  const dest = path.join(root, 'fx')
  snapshot({ name: 'fx', ...f, dest })
  const kept = ['baseline/result.json', 'runs/20261118-100000/result.json', 'replays.json', 'out/keep.txt', '../history.jsonl'].map((p) => write(path.join(dest, p), 'old'))
  const dropped = ['audio/voice.wav', 'packaging/upload.json', 'verify/ocr-cache.json', 'scratchpad.md'].map((p) => path.join(dest, p))
  write(path.join(f.dir, 'scratchpad.md'), 'new')
  for (const d of dropped) write(d, 'old-copy')
  snapshot({ name: 'fx', ...f, audioDir: undefined, ocrCache: undefined, packagingDir: undefined, dest, replace: true })
  for (const k of kept) assert.equal(fs.readFileSync(k, 'utf8'), 'old', k)
  assert.ok(!fs.existsSync(path.join(dest, 'audio')))
  assert.ok(!fs.existsSync(path.join(dest, 'packaging')))
  assert.ok(!fs.existsSync(path.join(dest, 'verify')))
  assert.equal(fs.readFileSync(path.join(dest, 'scratchpad.md'), 'utf8'), 'new')
  assert.ok(fs.existsSync(path.join(dest, 'manifest.json')))
})

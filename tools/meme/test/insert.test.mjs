import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { lint } from '../../roughcut/lib/lint.mjs'
import { matchSpans, voicePieces, voiceSpans } from '../../audio/lib/retime.mjs'
import { memeBeats } from '../lib/beats.mjs'
import { insertMemes } from '../lib/insert.mjs'

const { config } = loadConfig(null)
const noVoice = { ...config, voice: { ...config.voice, file: null } }
const clone = (x) => JSON.parse(JSON.stringify(x))
const dir = '/out/memes'
const video = '/video'

const RAW = {
  name: 'Insert test', fps: 30, width: 1920, height: 1080,
  media: { A: 'fixtures/a.mp4', M: '/music/bed.mp3', H: '~/Movies/x.mp4' },
  music: [{ src: 'M', from: 3, to: 4, gain: -8 }, { src: 'M', from: 1, to: 1 }],
  sfx: [{ at: 1.5, file: 'tap.wav', moment: 'the card lands' }, { at: 5.5, file: 'tock.wav', moment: 'the timer rings' }],
  beats: [
    { label: 'One', src: 'A', in: 0, dur: 2, voice: 'It counts down.' },
    { label: 'Two', src: 'A', in: 2, dur: 2, voice: 'When it reaches zero, it rings loudly.' },
    { label: 'Three', src: 'A', in: 4, dur: 2 },
    { label: 'Four', src: 'A', in: 6, dur: 2, voice: 'Then a pause key.' },
  ],
}
const MOTION = { out: '', cut: 'cut.json', shots: [{ name: 'a', composition: 'Card', beat: 3 }, { name: 'b', composition: 'Card', beat: 'Four' }, { name: 'c', composition: 'Card', beat: 1 }] }
const cand = { title: 't', url: 'https://example.com/x', durSec: 3, source: 'youtube' }
const meme = (over) => ({
  n: 1, kind: 'clip', name: 'Galaxy Brain', id: 'galaxy-brain', after: 2, at: null, why: 'x', pick: 0, candidates: [cand],
  file: `${dir}/galaxy-brain.mp4`, raw: null, section: null, durSec: 3, struck: false, vaultId: 'galaxy-brain', ...over,
})
const prop = (...memes) => ({ memes })
// the library has no sound files here, so reads of the cut leave the sfx out; beats do not depend on it
const bare = (raw) => ({ ...raw, sfx: undefined })
const readBare = (raw) => readCut(bare(raw), { config: noVoice })
const beatsOf = (raw) => memeBeats(bare(raw), readBare(raw), { config: noVoice })
const run = (raw, motion, memes, extra = {}) => insertMemes(raw, motion, prop(...memes), { memeDir: dir, videoDir: video, beats: beatsOf(raw), ...extra })

test('a clip after beat 2 renumbers music and numeric motion beats and shifts later sfx', () => {
  const r = run(RAW, MOTION, [meme({})])
  assert.deepEqual(r.cut.beats[2], { label: 'meme: Galaxy Brain', src: 'meme-galaxy-brain', in: 0, dur: 3, meme: 'galaxy-brain' })
  assert.equal(r.cut.beats.length, 5)
  assert.equal(r.cut.beats[3].label, 'Three')
  assert.equal(r.cut.media['meme-galaxy-brain'], `${dir}/galaxy-brain.mp4`)
  assert.deepEqual(r.cut.music, [{ src: 'M', from: 4, to: 5, gain: -8 }, { src: 'M', from: 1, to: 1 }])
  assert.deepEqual(r.motion.shots.map((s) => s.beat), [4, 'Four', 1])
  assert.deepEqual(r.cut.sfx.map((c) => c.at), [1.5, 8.5])
  assert.equal(r.map[1], 4)
  // the input is not touched
  assert.equal(RAW.beats.length, 4)
  assert.equal(MOTION.shots[0].beat, 3)
})

test('media paths become absolute against the video folder; absolute and home paths stay', () => {
  const r = run(RAW, null, [meme({})])
  assert.equal(r.cut.media.A, '/video/fixtures/a.mp4')
  assert.equal(r.cut.media.M, '/music/bed.mp3')
  assert.equal(r.cut.media.H, '~/Movies/x.mp4')
  assert.equal(r.motion, null)
})

test('two clips after one beat keep order', () => {
  const r = run(RAW, MOTION, [meme({ n: 1, id: 'a-one', durSec: 2 }), meme({ n: 2, id: 'b-two', durSec: 1.5 })])
  assert.deepEqual(r.cut.beats.slice(2, 4).map((b) => b.meme), ['a-one', 'b-two'])
  assert.deepEqual(r.map, { 1: 4, 2: 6 })
  assert.equal(r.cut.music[0].from, 5)
  assert.equal(r.cut.sfx[1].at, 5.5 + 3.5)
})

test('sound after the last line stays in the cut', () => {
  const beats = beatsOf(RAW)
  const r = run(RAW, MOTION, [meme({ n: 1, after: 1, durSec: 2 }), meme({ n: 2, kind: 'sound', id: 'boom', after: 4, file: `${dir}/boom.mp3`, durSec: 1 })])
  const total = readBare(r.cut).beats.reduce((a, b) => a + b.durSec, 0)
  const sound = r.cut.sfx.find((c) => c.meme === 'boom')
  assert.deepEqual(sound, { at: sound.at, file: 'boom.mp3', meme: 'boom', gain: 0 })
  assert.ok(Math.abs(sound.at - (beats[3].voiceEnd + 2)) < 1e-6)
  assert.ok(sound.at <= total)
  assert.equal(r.map[2], sound.at)
})

test('a sound with its own time moves into the new timeline', () => {
  const r = run(RAW, MOTION, [meme({ after: 1, durSec: 2 }), meme({ n: 2, kind: 'sound', id: 'boom', after: 3, at: 5, file: `${dir}/boom.mp3` })])
  assert.equal(r.map[2], 7)
  assert.equal(r.cut.sfx.find((c) => c.meme === 'boom').at, 7)
})

test('struck and unfetched memes are left out', () => {
  const r = run(RAW, MOTION, [meme({ struck: true }), meme({ n: 2, id: 'no-file', file: null }), meme({ n: 3, id: 'kept', after: 4 })])
  assert.deepEqual(r.cut.beats.filter((b) => b.meme).map((b) => b.meme), ['kept'])
  assert.deepEqual(Object.keys(r.map), ['3'])
  assert.equal(r.cut.beats.length, 5)
})

test('motion out stays at the same render folder', () => {
  assert.equal(run(RAW, MOTION, [meme({})]).motion.out, '')
  assert.equal(run(RAW, MOTION, [meme({})]).motion.cut, 'cut.memes.json')
  const m = run(RAW, { ...MOTION, out: 'renders' }, [meme({})], { motionDir: '/video' }).motion
  assert.equal(m.out, '/video/renders')
  assert.equal(run(RAW, { ...MOTION, out: '/abs/r' }, [meme({})], { motionDir: '/video' }).motion.out, '/abs/r')
})

test('motion copy names the video folder and makes relative media values absolute', () => {
  const m = { ...MOTION, defaults: { logo: 'file:img/logo.png' }, shots: [
    { name: 'a', composition: 'Card', beat: 3, props: { lines: [{ text: 'x', pic: 'file:img/a.png' }], clip: 'frame:clips/c.mp4@2.5', pics: ['dir:shots', 'file:/abs/b.png', 'file:~/b.png', 'plain text'] } },
  ] }
  const r = run(RAW, m, [meme({})], { motionDir: '/mot' }).motion
  assert.equal(r.video, '/video')
  assert.equal(r.defaults.logo, 'file:/mot/img/logo.png')
  assert.deepEqual(r.shots[0].props, { lines: [{ text: 'x', pic: 'file:/mot/img/a.png' }], clip: 'frame:/mot/clips/c.mp4@2.5', pics: ['dir:/mot/shots', 'file:/abs/b.png', 'file:~/b.png', 'plain text'] })
  assert.equal(run(RAW, { ...m, video: '/elsewhere' }, [meme({})], { motionDir: '/mot' }).motion.video, '/elsewhere')
  assert.equal(run(RAW, { ...m, video: '../v2' }, [meme({})], { motionDir: '/mot' }).motion.video, '/v2')
})

test('an @ in a file or dir value is part of the path; frame splits at the last @', () => {
  const m = { ...MOTION, shots: [{ name: 'a', composition: 'Card', beat: 3, props: { a: 'file:img/logo@2x.png', b: 'dir:shots@v2', c: 'frame:clips/c@1.mp4@2.5' } }] }
  const r = run(RAW, m, [meme({})], { motionDir: '/mot' }).motion
  assert.deepEqual(r.shots[0].props, { a: 'file:/mot/img/logo@2x.png', b: 'dir:/mot/shots@v2', c: 'frame:/mot/clips/c@1.mp4@2.5' })
})

test('at the end of beat after: sfx and explicit sound times move past the clip, a default sound stays before it', () => {
  const end = beatsOf(RAW)[1].end
  const raw = { ...RAW, sfx: [{ at: end, file: 'tap.wav' }] }
  const r = run(raw, null, [meme({ durSec: 3 }), meme({ n: 2, kind: 'sound', id: 'edge', after: 2, at: end, file: `${dir}/edge.mp3` }), meme({ n: 3, kind: 'sound', id: 'dflt', after: 2, file: `${dir}/dflt.mp3` })])
  // the default sound's line runs past the end of beat 2, so it is held to that end
  assert.ok(beatsOf(raw)[1].voiceEnd > end)
  const at = (f) => r.cut.sfx.find((c) => c.file === f).at
  assert.equal(at('tap.wav'), end + 3)
  assert.equal(at('edge.mp3'), end + 3)
  assert.equal(at('dflt.mp3'), end)
})

test('voice pieces keep their beats after inserts', () => {
  const say = (text, t0) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * 0.4).toFixed(3), end: +(t0 + i * 0.4 + 0.3).toFixed(3) }))
  const words = [...say('It counts down.', 0.5), ...say('When it reaches zero, it rings loudly.', 3), ...say('Then a pause key.', 7)]
  const paras = RAW.beats.filter((b) => b.voice).map((b) => b.voice)
  const spans = voiceSpans(words, paras, RAW.beats)
  const cfg = { lead: 0.25, tail: 0.3 }
  const before = voicePieces(bare(RAW), readBare(RAW), matchSpans(bare(RAW), spans), cfg)
  const r = run(RAW, MOTION, [meme({ after: 1, durSec: 2 }), meme({ n: 2, id: 'z', after: 3, durSec: 1 })])
  const afterRead = readBare(r.cut)
  const after = voicePieces(bare(r.cut), afterRead, matchSpans(bare(r.cut), spans), cfg)
  assert.deepEqual(after.map((p) => p.voice), before.map((p) => p.voice))
  assert.deepEqual(after.map((p) => p.beat), [1, 3, 6])
  assert.deepEqual(before.map((p) => p.beat), [1, 2, 4])
  assert.deepEqual(after.map((p) => [p.from, p.to]), before.map((p) => [p.from, p.to]))
  assert.deepEqual(after.map((p) => p.startFrame - before[after.indexOf(p)].startFrame), [0, 60, 90])
})

test('the result passes lint with a vault set holding the ids', () => {
  const raw = clone(RAW)
  raw.media = { A: '/video/a.mp4', M: '/music/bed.mp3' }
  const r = run(raw, null, [meme({}), meme({ n: 2, kind: 'sound', id: 'boom', after: 1, file: `${dir}/boom.mp3` })])
  const vault = new Set(['galaxy-brain', 'boom'])
  const out = lint(r.cut, { config: { ...noVoice, paths: { ...config.paths, output: '/nowhere' } }, vault })
  const bad = out.problems.filter((p) => !/missing|not in the sound|not in the meme folder/.test(p))
  assert.deepEqual(bad, [])
  assert.deepEqual(lint(r.cut, { config: noVoice, vault: new Set() }).problems.filter((p) => /not in the vault/.test(p)).length, 2)
})

// yt meme cut, end to end in a video folder
function project({ withMotion, cutStamp }) {
  const base = mkdtempSync(join(tmpdir(), 'meme-cut-'))
  const root = join(base, 'video')
  const out = join(base, 'out')
  mkdirSync(root)
  mkdirSync(join(out, 'v', 'memes'), { recursive: true })
  const cut = { ...clone(RAW), sfx: undefined }
  writeFileSync(join(root, 'cut.json'), JSON.stringify(cut))
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: out } }))
  if (withMotion) writeFileSync(join(root, 'motion.json'), JSON.stringify({ ...MOTION, out: 'renders' }))
  const m = meme({ file: join(out, 'v', 'memes', 'galaxy-brain.mp4') })
  writeFileSync(join(out, 'v', 'memes', 'proposal.json'), JSON.stringify({ ...(cutStamp ? { cutStamp } : {}), memes: [m] }))
  const run = () => spawnSync('node', [join(FOUNDATION_ROOT, 'tools', 'meme', 'meme.mjs'), 'cut'], { encoding: 'utf8', cwd: root })
  return { base, root, dir: join(out, 'v', 'memes'), run }
}

test('yt meme cut writes the cut copy and the motion copy, and leaves cut.json alone', () => {
  const p = project({ withMotion: true })
  try {
    const before = readFileSync(join(p.root, 'cut.json'), 'utf8')
    const r = p.run()
    assert.equal(r.status, 0, r.stderr)
    const cut = JSON.parse(readFileSync(join(p.dir, 'cut.memes.json'), 'utf8'))
    const motion = JSON.parse(readFileSync(join(p.dir, 'motion.json'), 'utf8'))
    assert.equal(cut.beats[2].meme, 'galaxy-brain')
    assert.equal(cut.media.A, join(realpathSync(p.root), 'fixtures', 'a.mp4'))
    assert.equal(motion.cut, 'cut.memes.json')
    assert.equal(motion.out, join(realpathSync(p.root), 'renders'))
    assert.equal(motion.video, realpathSync(p.root))
    assert.equal(motion.shots[0].beat, 4)
    assert.equal(readFileSync(join(p.root, 'cut.json'), 'utf8'), before)
  } finally { rmSync(p.base, { recursive: true, force: true }) }
})

test('yt meme cut with no motion list writes no motion copy', () => {
  const p = project({ withMotion: false })
  try {
    assert.equal(p.run().status, 0)
    assert.ok(existsSync(join(p.dir, 'cut.memes.json')))
    assert.ok(!existsSync(join(p.dir, 'motion.json')))
  } finally { rmSync(p.base, { recursive: true, force: true }) }
})

test('yt meme cut refuses a stale proposal and names /yt:memes', () => {
  const p = project({ withMotion: false, cutStamp: 'old' })
  try {
    const r = p.run()
    assert.equal(r.status, 1)
    assert.match(r.stderr, /\/yt:memes/)
    assert.ok(!existsSync(join(p.dir, 'cut.memes.json')))
  } finally { rmSync(p.base, { recursive: true, force: true }) }
})

test('a dropped meme (no file) stays out of the cut', () => {
  const r = run(RAW, MOTION, [meme({ file: null, dropped: { why: 'download failed' } })])
  assert.equal(r.cut.beats.length, 4)
  assert.deepEqual(r.map, {})
})

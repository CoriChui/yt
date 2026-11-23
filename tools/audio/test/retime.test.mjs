// yt audio retime: each voiced beat gets the span of its own words in the recording, a beat whose line
// runs over grows by the right frames, and the voice goes onto the timeline at the beat's time.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { expandHome, loadConfig } from '../../core/lib/project.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { buildFcpxml } from '../../roughcut/lib/fcpxml.mjs'
import { validateFcpxml } from '../../roughcut/lib/fcpxml-validate.mjs'
import { timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { changedLines, loadTiming, matchSpans, retimePlan, voicePieces, voiceSpans } from '../lib/retime.mjs'
import { writeSource } from '../lib/source.mjs'
import { voicePlan } from '../../roughcut/lib/voice-mix.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const cli = join(here, '..', 'audio.mjs')
const { config: defaults } = loadConfig(null)
const has = (bin) => spawnSync('/usr/bin/which', [bin]).status === 0
const dtd = expandHome(defaults.fcpxml.dtd.file)
const canValidate = existsSync(dtd) && has('xmllint')

/** Words read at a steady pace from t0: one every `per` seconds, each 0.3 s long. */
const say = (text, t0, per = 0.4) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * per).toFixed(3), end: +(t0 + i * per + 0.3).toFixed(3) }))

const CUT = {
  name: 'Voice test',
  fps: 30,
  media: { A: '/m/a.mp4' },
  beats: [
    { label: 'Hook', src: 'A', in: 0, dur: 2, voice: 'It counts down.' },
    { label: 'Card', placeholder: 1 },
    { label: 'Ring', src: 'A', in: 10, out: 12, voice: 'When it reaches zero, it rings loudly.' },
    { label: 'Pause', src: 'A', in: 20, dur: 3, voice: 'Then a pause key.' },
    { label: 'End', placeholder: 2, voice: 'That is the whole thing, start to finish.' },
  ],
}
// the owner reads the second and third lines in one breath, and never says the last one
const WORDS = [...say('It counts down.', 0.5), ...say('When it reaches zero, it rings loudly. Then a pause key.', 3)]
const PARAS = CUT.beats.filter((b) => b.voice).map((b) => b.voice)
const CFG = { lead: 0.25, tail: 0.3 }
const clone = (x) => JSON.parse(JSON.stringify(x))

test('voiceSpans gives each voiced beat the span of its own words in the recording', () => {
  const spans = voiceSpans(WORDS, PARAS, CUT.beats)
  assert.deepEqual(spans.map((s) => [s.beat, s.from, s.to]), [[1, 0.5, 1.6], [3, 3, 5.7], [4, 5.8, 7.3], [5, null, null]])
  assert.equal(spans[0].voice, 'It counts down.')
})

test('a line read across two beats is split at the script paragraph', () => {
  const spans = voiceSpans(WORDS, PARAS, CUT.beats)
  // "loudly." ends beat 3's span, "Then" starts beat 4's, with no gap in the reading between them
  assert.equal(spans[1].to, WORDS.find((w) => w.word === 'loudly.').end)
  assert.equal(spans[2].from, WORDS.find((w) => w.word === 'Then').start)
})

test('a script that does not match the voiced beats is refused', () => {
  assert.throws(() => voiceSpans(WORDS, PARAS.slice(1), CUT.beats), /3 paragraphs.*4 beats with a voice line/)
})

test('an overrunning line lengthens its beat by the right frames, from the source after its out', () => {
  const plan = retimePlan(clone(CUT), voiceSpans(WORDS, PARAS, CUT.beats), CFG)
  const ring = plan.beats.find((b) => b.beat === 3)
  // 0.25 lead + 2.7 s line + 0.3 tail = 3.25 s = 97.5 frames, so 98; the beat had 60
  assert.equal(ring.needFrames, 98)
  assert.equal(ring.addFrames, 38)
  assert.equal(plan.cut.beats[2].out, 13.2667)
  assert.equal(plan.cut.beats[2].in, 10)
  assert.equal(timelineStarts(readCut(plan.cut)).map((s) => s.endFrame - s.startFrame)[2], 98)
  // a beat whose line fits keeps its length and only gets its voiceAt
  assert.equal(plan.cut.beats[0].dur, 2)
  assert.equal(plan.cut.beats[0].voiceAt, 0.25)
  assert.equal(plan.cut.beats[3].voiceAt, 0.25)
  // run again on the result: nothing left to change
  const again = retimePlan(plan.cut, voiceSpans(WORDS, PARAS, plan.cut.beats), CFG)
  assert.equal(again.changed, false)
})

test('a beat with no voice, or a line never heard, keeps its length', () => {
  const plan = retimePlan(clone(CUT), voiceSpans(WORDS, PARAS, CUT.beats), CFG)
  assert.deepEqual(plan.cut.beats[1], CUT.beats[1])
  assert.deepEqual(plan.cut.beats[4], CUT.beats[4])
  assert.equal(plan.beats.find((b) => b.beat === 5).heard, false)
  assert.match(plan.report, /beat 5 "End" at 0:08\.0: its line was not heard in the recording; unchanged/)
})

test('the report names each change by timeline time', () => {
  const plan = retimePlan(clone(CUT), voiceSpans(WORDS, PARAS, CUT.beats), CFG)
  assert.match(plan.report, /beat 3 "Ring" at 0:03\.0: line 2\.70 s \+ lead 0\.25 \+ tail 0\.30 needs 3\.25 s, the beat is 2\.00 s: \+38 frames \(out 12 -> 13\.2667\)/)
  assert.match(plan.report, /the cut grows from 0:10\.0 to 0:11\.3/)
})

test('a placeholder grows its length; a dur beat its dur, pad and speed counted', () => {
  const cut = { fps: 30, media: { A: '/m/a.mp4' }, beats: [{ label: 'P', placeholder: 1, voice: 'one two three four five' }, { label: 'S', src: 'A', in: 5, pad: 1, dur: 1, speed: 2, voice: 'six seven eight nine ten' }] }
  const words = say('one two three four five six seven eight nine ten', 0)
  const plan = retimePlan(cut, voiceSpans(words, ['one two three four five', 'six seven eight nine ten'], cut.beats), CFG)
  // 0.25 + 1.9 + 0.3 = 2.45 s = 73.5, so 74 frames
  assert.equal(plan.cut.beats[0].placeholder, 2.4667)
  // the pad adds 1 s of source, speed 2 halves it: 1 timeline second now, 74 frames wanted = 4.9333 s of source
  assert.equal(plan.cut.beats[1].dur, 3.9334)
  assert.deepEqual(timelineStarts(readCut(plan.cut)).map((s) => s.endFrame - s.startFrame), [74, 74])
})

test('when the source runs out, the beat grows only as far as it goes and the rest is named', () => {
  const plan = retimePlan(clone(CUT), voiceSpans(WORDS, PARAS, CUT.beats), { ...CFG, sourceLen: { A: 12.5 } })
  assert.equal(plan.cut.beats[2].out, 12.5)
  const ring = plan.beats.find((b) => b.beat === 3)
  assert.equal(ring.heldFrames, 23)
  assert.match(plan.report, /source A ends at 12\.5 s: 23 frames short; extend the shot, shorten the line or hold the last frame in Resolve/)
})

test('yt audio retime writes a proposal and changes cut.json only with --write', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-retime-'))
  const root = join(dir, 'video')
  mkdirSync(root)
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') } }))
  const text = `${JSON.stringify(CUT, null, 2)}\n`
  writeFileSync(join(root, 'cut.json'), text)
  writeFileSync(join(dir, 'take1.words.json'), JSON.stringify(WORDS))
  writeFileSync(join(dir, 'take1.wav'), 'take one')
  writeSource(join(dir, 'take1.words.json'), join(dir, 'take1.wav'))
  const run = (...a) => spawnSync(process.execPath, [cli, 'retime', ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  const r = run(join(dir, 'take1.words.json'))
  assert.equal(r.status, 0, r.stderr)
  assert.equal(readFileSync(join(root, 'cut.json'), 'utf8'), text)
  assert.match(r.stdout, /\+38 frames/)
  assert.match(r.stdout, /cut\.json not changed; run again with --write to apply/)
  const saved = JSON.parse(readFileSync(join(dir, 'out', 'audio', 'retime.json'), 'utf8'))
  assert.equal(saved.words, join(dir, 'take1.words.json'))
  assert.deepEqual(saved.spans.map((s) => s.beat), [1, 3, 4, 5])
  const w = run(join(dir, 'take1.words.json'), '--write')
  assert.equal(w.status, 0, w.stderr)
  const after = JSON.parse(readFileSync(join(root, 'cut.json'), 'utf8'))
  assert.equal(after.beats[2].out, 13.2667)
  assert.equal(after.beats[0].voiceAt, 0.25)
})

test('saved spans follow their lines when a silent beat is added, and refuse a changed line', () => {
  const saved = voiceSpans(WORDS, PARAS, CUT.beats)
  const moved = clone(CUT)
  moved.beats.splice(0, 0, { label: 'New', placeholder: 1 })
  assert.deepEqual(matchSpans(moved, saved).map((s) => s.beat), [2, 4, 5, 6])
  const edited = clone(CUT)
  edited.beats[2].voice = 'When it reaches zero, it beeps.'
  assert.throws(() => matchSpans(edited, saved), /beat 3 "Ring" at 0:03\.0: its voice line changed since the voice was timed; run yt audio retime again/)
  // a draft (the preview) may use the old timing for the changed line
  assert.equal(matchSpans(edited, saved, { allowChanged: true }).length, 4)
  assert.deepEqual(changedLines(edited, saved), [3])
  const fewer = clone(CUT)
  fewer.beats[2].voice = ''
  assert.throws(() => matchSpans(fewer, saved, { allowChanged: true }), /timed for|changed since/)
})

test('voice pieces start at the beat plus voiceAt, with the lead and tail around the words', () => {
  const plan = retimePlan(clone(CUT), voiceSpans(WORDS, PARAS, CUT.beats), CFG)
  const cut = readCut(plan.cut)
  const pieces = voicePieces(plan.cut, cut, voiceSpans(WORDS, PARAS, CUT.beats), CFG)
  const starts = timelineStarts(cut)
  assert.deepEqual(pieces.map((p) => p.beat), [1, 3, 4])
  for (const p of pieces) {
    // the first word lands at the beat start plus voiceAt, to the frame
    const at = p.toTimeline(p.from)
    assert.ok(Math.abs(at - (starts[p.beat - 1].start + 0.25)) <= 1 / 30 + 1e-9, `beat ${p.beat}: ${at}`)
    assert.ok(p.startFrame >= starts[p.beat - 1].startFrame)
  }
  // read in one breath: the pieces split halfway between the last word of one line and the first of the next
  assert.equal(pieces[1].srcFrame + pieces[1].durFrames, Math.round(5.75 * 30))
  assert.equal(pieces[2].srcFrame, Math.round(5.75 * 30))
})

test('the FCPXML voice clip sits at its beat timeline time and validates against the DTD', { skip: !canValidate && 'no DTD or xmllint (run ./install)' }, () => {
  const plan = retimePlan(clone(CUT), voiceSpans(WORDS, PARAS, CUT.beats), CFG)
  const cut = readCut(plan.cut)
  const pieces = voicePieces(plan.cut, cut, voiceSpans(WORDS, PARAS, CUT.beats), CFG)
  const probe = { width: 1920, height: 1080, fps: 30, durationSec: 60, audioChannels: 2, audioRate: 48000 }
  const { xml } = buildFcpxml(cut, { A: probe }, null, { file: '/m/voice.wav', sec: 10, channels: 1, rate: 48000, pieces })
  assert.match(xml, /<asset id="r\d+" name="voice.wav" start="0s" duration="300\/30s" hasAudio="1" audioSources="1" audioChannels="1" audioRate="48000">/)
  // beat 3 "Ring" starts at frame 90 and its asset-clip starts at source frame 300; its piece starts lead-pre after it
  const ring = pieces[1]
  const inBeat = ring.startFrame - 90
  assert.match(xml, new RegExp(`<asset-clip ref="r\\d+" lane="-2" name="Voice beat 3" offset="${300 + inBeat}/30s" start="${ring.srcFrame}/30s" duration="${ring.durFrames}/30s" audioRole="dialogue"/>`))
  const f = join(mkdtempSync(join(tmpdir(), 'yt-voice-xml-')), 'v.fcpxml')
  writeFileSync(f, xml)
  assert.deepEqual(validateFcpxml(f, { dtd }).errors, [])
})

test('yt cut timeline puts the voice on its own track when voice.file is set and the voice is timed', { skip: (!has('ffmpeg') && 'no ffmpeg') || (!canValidate && 'no DTD or xmllint (run ./install)') }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-voice-tl-'))
  const root = join(dir, 'video')
  const out = join(dir, 'Movies', 'v')
  mkdirSync(join(out, 'audio'), { recursive: true })
  mkdirSync(root)
  const clip = join(dir, 'clip.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=30', '-f', 'lavfi', '-i', 'sine=f=440:d=30', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]).status, 0)
  const voice = join(out, 'audio', 'take1.clean.loud.wav')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=220:d=9', '-ar', '48000', voice]).status, 0)
  const cut = { ...clone(CUT), width: 320, height: 180, media: { A: clip } }
  writeFileSync(join(root, 'cut.json'), JSON.stringify(cut))
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: join(dir, 'Movies') }, voice: { file: voice } }))
  const yt = join(here, '..', '..', 'yt', 'yt.mjs')
  const run = (...a) => spawnSync(process.execPath, [yt, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  // set but not timed yet: the timeline says what to run
  let r = run('cut', 'timeline', '--gaps')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /yt audio retime/)
  writeFileSync(join(dir, 'w.json'), JSON.stringify(WORDS))
  writeSource(join(dir, 'w.json'), voice)
  assert.equal(run('audio', 'retime', join(dir, 'w.json'), '--write').status, 0)
  r = run('cut', 'timeline', '--gaps')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /voice: .*take1\.clean\.loud-[0-9a-f]{8}\.wav \(3 lines, its own audio track\)/)
  const xml = readFileSync(join(out, 'cut.fcpxml'), 'utf8')
  assert.equal((xml.match(/name="Voice beat \d"/g) || []).length, 3)
  // a piece pushed past the end of the timeline is named, not dropped without a word
  const late = JSON.parse(readFileSync(join(root, 'cut.json'), 'utf8'))
  late.beats[3].voiceAt = 10
  writeFileSync(join(root, 'cut.json'), JSON.stringify(late))
  r = run('cut', 'timeline', '--gaps')
  assert.match(r.stdout, /problem: voice beat 4 "Pause" starts at .*, after the timeline ends at .*; it is not on the timeline/)
})

test('a voice piece that starts after the timeline ends is a problem, not a silent drop', () => {
  const plan = retimePlan(clone(CUT), voiceSpans(WORDS, PARAS, CUT.beats), CFG)
  plan.cut.beats[3].voiceAt = 10
  const cut = readCut(plan.cut)
  const pieces = voicePieces(plan.cut, cut, voiceSpans(WORDS, PARAS, CUT.beats), CFG)
  const probe = { width: 1920, height: 1080, fps: 30, durationSec: 60, audioChannels: 2, audioRate: 48000 }
  const { xml, problems } = buildFcpxml(cut, { A: probe }, null, { file: '/m/voice.wav', sec: 10, channels: 1, rate: 48000, pieces })
  assert.equal((xml.match(/name="Voice beat \d"/g) || []).length, 2)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /^voice beat 4 "Pause" starts at \d+:\d+\.\d, after the timeline ends at \d+:\d+\.\d; it is not on the timeline/)
})

// Two takes in a video folder, the words of take 2 timed by yt audio retime.
function twoTakes({ real = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-retake-'))
  const root = join(dir, 'video')
  mkdirSync(root)
  const take = (n, text) => { const f = join(dir, `take${n}.wav`); writeFileSync(f, text); return f }
  const take1 = take(1, 'the first take')
  const take2 = take(2, 'the second take, longer')
  if (real) assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=300:d=30', take2]).status, 0)
  const words = join(dir, 'take2.words.json')
  writeFileSync(words, JSON.stringify(WORDS))
  writeSource(words, take2)
  writeFileSync(join(root, 'cut.json'), JSON.stringify(CUT))
  const video = (voice) => writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: join(dir, 'out') }, voice: { file: voice } }))
  video(take2)
  const run = (...a) => spawnSync(process.execPath, [cli, ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  const r = run('retime', words, '--write')
  assert.equal(r.status, 0, r.stderr)
  const config = () => loadConfig(root).config
  const raw = () => JSON.parse(readFileSync(join(root, 'cut.json'), 'utf8'))
  return { dir, root, take1, take2, words, video, run, config, raw }
}

test('retime records the words file hash and the recording it timed', () => {
  const t = twoTakes()
  const saved = JSON.parse(readFileSync(join(t.dir, 'out', 'audio', 'retime.json'), 'utf8'))
  assert.match(saved.wordsHash, /^[0-9a-f]{64}$/)
  assert.equal(saved.recording.path, t.take2)
  assert.match(saved.recording.sha256, /^[0-9a-f]{64}$/)
  assert.ok(loadTiming(t.config(), { voiceFile: t.take2 }))
})

test('voice.file pointing at take 1 with the spans of take 2 is refused', () => {
  const t = twoTakes()
  t.video(t.take1)
  assert.throws(() => loadTiming(t.config(), { voiceFile: t.take1 }), /the voice changed since retime: run yt audio retime again/)
  assert.throws(() => voicePlan({ root: t.root, config: t.config(), raw: t.raw() }, readCut(t.raw())), /the voice changed since retime: run yt audio retime again/)
  const c = t.run('captions')
  assert.equal(c.status, 1)
  assert.match(c.stderr, /the voice changed since retime: run yt audio retime again/)
})

test('words transcribed again without a retime are refused', () => {
  const t = twoTakes()
  writeFileSync(t.words, JSON.stringify(WORDS.map((w) => ({ ...w, start: w.start + 0.5, end: w.end + 0.5 }))))
  assert.throws(() => loadTiming(t.config(), { voiceFile: t.take2 }), /the voice changed since retime: run yt audio retime again/)
  const c = t.run('captions')
  assert.equal(c.status, 1)
  assert.match(c.stderr, /the voice changed since retime: run yt audio retime again/)
})

test('retime refuses a words file with no note of its recording', () => {
  const t = twoTakes()
  const bare = join(t.dir, 'bare.words.json')
  writeFileSync(bare, JSON.stringify(WORDS))
  const r = t.run('retime', bare)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /run yt audio transcribe/)
})

// ---- sound cues follow the retime (spec workspace/features/sfx-follow-retime) ----
// Before: Hook 0-2, Card 2-3, Ring 3-5, Pause 5-8, End 8-10. The retime grows Ring by 38 frames (1.267 s).
const GROW = 38 / 30
const r3 = (x) => Math.round(x * 1000) / 1000
const withCues = (sfx) => ({ ...clone(CUT), sfx })
// a sound library and an output folder (memes) with the cue files, so readCut finds them
const cueRoot = mkdtempSync(join(tmpdir(), 'yt-retime-cues-'))
mkdirSync(join(cueRoot, 'lib'))
mkdirSync(join(cueRoot, 'out', 'memes'), { recursive: true })
for (const f of ['a.wav', 'b.wav', 'c.wav', 'edge.wav', 'end.wav', 'last.wav', 'card.wav', 'pause.wav', 'click3.wav']) writeFileSync(join(cueRoot, 'lib', f), '')
writeFileSync(join(cueRoot, 'out', 'memes', 'boing.mp3'), '')
const CUECFG = { ...clone(defaults), paths: { ...defaults.paths, output: join(cueRoot, 'out') }, audio: { ...defaults.audio, sfx: { ...defaults.audio.sfx, dir: join(cueRoot, 'lib') } } }
const CFGC = { ...CFG, config: CUECFG }

test('retime --write moves the sound cues after a grown beat by its growth; cues before it and in it stay', () => {
  const plan = retimePlan(withCues([
    { at: 1, file: 'a.wav' },          // Hook, before the grown beat
    { at: 4, file: 'b.wav' },          // Ring itself: it grows at its end, so the cue keeps its place
    { at: 6, file: 'c.wav', gain: -9 }, // Pause, after it
  ]), voiceSpans(WORDS, PARAS, CUT.beats), CFGC)
  assert.deepEqual(plan.cut.sfx, [{ at: 1, file: 'a.wav' }, { at: 4, file: 'b.wav' }, { at: r3(6 + GROW), file: 'c.wav', gain: -9 }])
  assert.deepEqual(plan.cues, [{ at: 6, to: r3(6 + GROW), beat: 4, file: 'c.wav' }])
  assert.match(plan.report, /1 sound cue moves with its beat \(the first: c\.wav/)
})

test('a cue exactly at a beat boundary moves with the later beat; one at or past the end moves by the whole growth', () => {
  const plan = retimePlan(withCues([{ at: 5, file: 'edge.wav' }, { at: 10, file: 'end.wav' }, { at: 9.5, file: 'last.wav' }]), voiceSpans(WORDS, PARAS, CUT.beats), CFGC)
  assert.deepEqual(plan.cut.sfx.map((c) => c.at), [r3(5 + GROW), r3(10 + GROW), r3(9.5 + GROW)])
  assert.deepEqual(plan.cues.map((c) => c.beat), [4, 6, 5])
  assert.match(plan.report, /3 sound cues move with their beats/)
})

test('two grown beats: a cue after both moves by the sum', () => {
  // the hook's line now runs 0.5 to 3 s: 0.25 + 2.5 + 0.3 = 3.05 s = 92 frames, the hook had 60
  const spans = [{ beat: 1, from: 0.5, to: 3 }, { beat: 3, from: 3, to: 5.7 }, { beat: 4, from: 5.8, to: 7.3 }, { beat: 5, from: null, to: null }]
  const plan = retimePlan(withCues([{ at: 2.5, file: 'card.wav' }, { at: 6, file: 'pause.wav' }]), spans, CFGC)
  assert.deepEqual(plan.cut.sfx.map((c) => c.at), [r3(2.5 + 32 / 30), r3(6 + 32 / 30 + GROW)])
})

test('a meme sound and a studio pick move alike and keep every field', () => {
  const plan = retimePlan(withCues([{ at: 6, file: 'boing.mp3', meme: 'boing', gain: 0 }, { at: 7, file: 'click3.wav', gain: -12, pitch: 2 }]), voiceSpans(WORDS, PARAS, CUT.beats), CFGC)
  assert.deepEqual(plan.cut.sfx, [{ at: r3(6 + GROW), file: 'boing.mp3', meme: 'boing', gain: 0 }, { at: r3(7 + GROW), file: 'click3.wav', gain: -12, pitch: 2 }])
  assert.equal(plan.cues[0].meme, 'boing')
})

test('no beat grows: no cue moves, and the report says nothing about cues', () => {
  const short = say('It counts down.', 0.5).concat(say('Rings.', 3), say('Then a pause key.', 5.8))
  const plan = retimePlan(withCues([{ at: 6, file: 'c.wav' }]), voiceSpans(short, PARAS, CUT.beats), CFGC)
  assert.deepEqual(plan.cues, [])
  assert.deepEqual(plan.cut.sfx, [{ at: 6, file: 'c.wav' }])
  assert.doesNotMatch(plan.report, /sound cue/)
})

test('an at written as m:ss comes back as seconds when it moves, and is left as written when it does not', () => {
  const plan = retimePlan(withCues([{ at: '0:01.5', file: 'a.wav' }, { at: '0:06', file: 'b.wav' }]), voiceSpans(WORDS, PARAS, CUT.beats), CFGC)
  assert.deepEqual(plan.cut.sfx.map((c) => c.at), ['0:01.5', r3(6 + GROW)])
})

test('a source that runs short: a later cue moves by the real change of its beat start, not by needFrames', () => {
  // A ends at 12.5 s, so Ring (in 10) can only reach 2.5 s = 75 frames: it grows 15 frames, not 38
  const plan = retimePlan(withCues([{ at: 6, file: 'c.wav' }]), voiceSpans(WORDS, PARAS, CUT.beats), { ...CFGC, sourceLen: { A: 12.5 } })
  const ring = plan.beats.find((b) => b.beat === 3)
  assert.ok(ring.heldFrames > 0)
  const before = timelineStarts(readCut(CUT, { config: CUECFG }))[3].start
  const after = timelineStarts(readCut({ ...plan.cut, sfx: undefined }, { config: CUECFG }))[3].start
  assert.equal(plan.cut.sfx[0].at, r3(6 + (after - before)))
  assert.equal(after - before, 15 / 30)
})

test('sound-off still passes after a retime for a cue that sat on its picture change (it drifted before the fix)', async () => {
  const { judgeCue } = await import('../../roughcut/lib/qa-sound.mjs')
  const { DEFAULT_QA } = await import('../../roughcut/lib/qa-config.mjs')
  const cfg = DEFAULT_QA.sound
  // a picture change 0.5 s into Pause (5.5 s before), the cue 50 ms after it
  const plan = retimePlan(withCues([{ at: 5.55, file: 'c.wav' }]), voiceSpans(WORDS, PARAS, CUT.beats), CFGC)
  const change = timelineStarts(readCut({ ...plan.cut, sfx: undefined }, { config: CUECFG }))[3].start + 0.5
  const t0 = change - 0.5
  const counts = Array.from({ length: 31 }, (_, i) => (Math.abs(t0 + i / cfg.fps - change) < 0.5 / cfg.fps ? 10000 : 0))
  assert.equal(judgeCue({ t: plan.cut.sfx[0].at, t0, counts, cfg }).ok, true)
  assert.equal(judgeCue({ t: 5.55, t0, counts, cfg }).ok, false)
})

test('a moved cue keeps its moment, role and waiver (the effects budget, audio.sfx.budget)', () => {
  const cue = { at: 6, file: 'c.wav', moment: 'the ring', role: 'reveal', qa: { allow: ['sound-budget'], why: 'the hook' } }
  const plan = retimePlan(withCues([cue]), voiceSpans(WORDS, PARAS, CUT.beats), CFGC)
  assert.deepEqual(plan.cut.sfx, [{ ...cue, at: r3(6 + GROW) }])
})

test('a preview plan plays an edited voice line on its old timing and names the beat; the build plan still refuses', { skip: !has('ffmpeg') && 'no ffmpeg' }, () => {
  const t = twoTakes({ real: true })
  const raw = t.raw()
  const i = raw.beats.findIndex((b) => b.voice)
  raw.beats[i].voice = `${raw.beats[i].voice} again`
  assert.throws(() => voicePlan({ root: t.root, config: t.config(), raw }, readCut(raw)), /voice line changed since the voice was timed/)
  const plan = voicePlan({ root: t.root, config: t.config(), raw }, readCut(raw), { allowChanged: true })
  assert.ok(plan.pieces.length > 0)
  assert.match(plan.warnings.join('\n'), new RegExp(`beat ${i + 1}`))
  assert.match(plan.warnings.join('\n'), /yt audio retime/)
})

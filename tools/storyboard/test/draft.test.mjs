// The draft step: yt storyboard --draft makes a low-res video of the cut with the best picture per beat and a
// temporary computer voice. say, ffmpeg and the recording check are injected; the last test renders for real.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { writeStamp } from '../../roughcut/lib/stamp.mjs'
import { builtPreview } from '../lib/built.mjs'
import { draftPaths, draftPictures, draftState, makeDraft, readDraft, RECORDING_MESSAGE } from '../lib/draft.mjs'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const hasSay = spawnSync('say', ['-v', '?'], { timeout: 10000, killSignal: 'SIGKILL' }).status === 0 // a stuck speech service skips, never hangs the suite
const skip = !hasFfmpeg && 'no ffmpeg'

/** A video folder with a 3 beat cut: one voiced line on beat 1 (2 s), none on beat 2 (3 s), one on beat 3 (2 s). */
function project({ base = 'Movies', voiceAt = null } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-draft-')))
  const root = path.join(dir, 'video')
  const out = path.join(dir, base)
  fs.mkdirSync(root)
  const clip = path.join(dir, 'clip.mp4')
  fs.writeFileSync(clip, 'not a real video')
  const cut = {
    name: 'Draft', fps: 30, width: 320, height: 180, media: { A: clip },
    beats: [
      { scene: 'S01', label: 'One', src: 'A', in: 0, dur: 2, voice: 'Hello there.' },
      { scene: 'S01', label: 'Two', src: 'A', in: 4, dur: 3 },
      { scene: 'S02', label: 'Three', src: 'A', in: 8, dur: 2, voice: 'And a third line of words.', ...(voiceAt === null ? {} : { voiceAt }) },
    ],
  }
  const file = path.join(root, 'cut.json')
  fs.writeFileSync(file, JSON.stringify(cut))
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: out } }))
  const config = loadConfig(root).config
  const ctx = (raw = cut) => ({ root, config: loadConfig(root).config, file, raw: JSON.parse(JSON.stringify(raw)) })
  return { dir, root, out, file, cut, config, ctx }
}

/** A fake say: writes a file whose size says how long the line is (half a second a word). */
const fakeSay = (calls = []) => async (args) => {
  calls.push(args)
  const words = args.at(-1).trim().split(/\s+/).length
  fs.writeFileSync(args[args.indexOf('-o') + 1], Buffer.alloc(78 + Math.round(words * 0.5 * 192000)))
}
/** A fake ffmpeg for the voice files: a line copy keeps its size; a join writes a file. */
const fakeFf = (calls = []) => async (args) => {
  calls.push(args)
  const outFile = args.at(-1)
  if (args.includes('-filter_complex')) fs.writeFileSync(outFile, 'joined')
  else fs.copyFileSync(args[args.indexOf('-i') + 1], outFile)
}
/** A fake preview ffmpeg: every call that writes a file writes an empty one. */
const fakeRun = (calls = []) => (args) => {
  calls.push(args)
  if (args.includes('-y')) fs.writeFileSync(args.at(-1), '')
}

test('a draft started while OBS records is refused before anything is spawned', async () => {
  const p = project()
  fs.mkdirSync(path.join(p.out, 'v', 'state'), { recursive: true })
  fs.writeFileSync(path.join(p.out, 'v', 'state', 'recording.json'), JSON.stringify({ recording: true }))
  const spawned = []
  await assert.rejects(makeDraft(p.ctx(), { say: fakeSay(spawned), ff: fakeFf(spawned), run: fakeRun(spawned) }), (e) => e.message === RECORDING_MESSAGE && /OBS is recording/.test(e.message))
  assert.deepEqual(spawned, [], 'no say, no ffmpeg')
  assert.equal(fs.existsSync(path.join(p.out, 'v', 'storyboard')), false, 'nothing written')
})

test('the recording check can be injected, and it is asked first', async () => {
  const p = project()
  const spawned = []
  await assert.rejects(makeDraft(p.ctx(), { recording: () => true, say: fakeSay(spawned), ff: fakeFf(spawned), run: fakeRun(spawned) }), /OBS is recording/)
  assert.deepEqual(spawned, [])
})

test('the sidecar has the cut hash, the voice key, the flag, one row per beat and the measured lines', async () => {
  const p = project()
  const r = await makeDraft(p.ctx(), { recording: () => false, say: fakeSay(), ff: fakeFf(), run: fakeRun() })
  assert.equal(r.dest, path.join(p.out, 'v', 'storyboard', 'cut-draft.mp4'))
  const s = JSON.parse(fs.readFileSync(path.join(p.out, 'v', 'storyboard', 'cut-draft.json'), 'utf8'))
  assert.deepEqual(r.sidecar, s)
  assert.match(s.cutHash, /^[0-9a-f]{40,}$/)
  assert.equal(s.voiceKey.name, 'Samantha')
  assert.equal(s.voiceKey.wpm, 165)
  assert.match(s.voiceKey.hash, /^[0-9a-f]+$/)
  assert.equal(s.draftVoice, true)
  assert.deepEqual(s.beats.map((b) => b.n), [1, 2, 3])
  assert.deepEqual(s.beats.map((b) => b.previewLen), [2, 3, 2])
  assert.deepEqual(s.beats.map((b) => b.previewStart), [0, 2, 5], 'previewStart is the running sum of previewLen')
  assert.deepEqual(s.voiceLines, [{ n: 1, sec: 1 }, { n: 3, sec: 3 }], 'half a second a word in the fake')
  // beat 3's 3 s line has 1.75 s (2 s less the 0.25 lead): the draft says it runs over, by timeline time
  assert.deepEqual(s.notes, ['draft voice: beat 3 "Three" at 0:05.3: 3.00 s line in a 1.75 s slot, runs 1.25 s past its slot (ends 0:08.3, the slot ends 0:07.0)'])
  assert.ok(fs.existsSync(`${r.dest}.cut-stamp.json`), 'the video has its cut stamp')
})

test('the draft is under storyboard/, never preview/, and the built preview still reports none', async () => {
  const p = project()
  const r = await makeDraft(p.ctx(), { recording: () => false, say: fakeSay(), ff: fakeFf(), run: fakeRun() })
  assert.equal(path.dirname(r.dest), path.join(p.out, 'v', 'storyboard'))
  assert.equal(fs.existsSync(path.join(p.out, 'v', 'preview', 'cut.mp4')), false)
  assert.equal(fs.existsSync(path.join(p.out, 'v', 'preview', 'cut-focus.mp4')), false)
  const pv = builtPreview({ config: p.config, file: p.file, raw: p.cut, root: p.root })
  assert.match(pv.problem, /no preview of cut/)
})

test('no say: a silent draft, a note, and say never runs', async () => {
  const p = project()
  const said = []
  const run = []
  const r = await makeDraft(p.ctx(), { recording: () => false, say: null, ff: fakeFf(), run: fakeRun(run) })
  assert.deepEqual(said, [])
  assert.deepEqual(r.notes, ['no draft voice: say not found'])
  assert.deepEqual(r.sidecar.notes, ['no draft voice: say not found'])
  assert.deepEqual(r.sidecar.voiceLines, [])
  assert.ok(!run.some((a) => a.includes('-filter_complex') && a.some((x) => /amix/.test(String(x)) && /atrim/.test(String(x)))), 'no voice mixed in')
  assert.ok(fs.existsSync(r.dest))
  assert.equal(fs.existsSync(path.join(p.out, 'v', 'audio')), false)
})

test('a say that fails (a voice not installed): a silent draft and a note, never an abort', async () => {
  const p = project()
  const run = []
  const badSay = async () => {
    throw new Error('say failed: Voice `Nobody\' not found.\nmore')
  }
  const r = await makeDraft(p.ctx(), { recording: () => false, say: badSay, ff: fakeFf(), run: fakeRun(run) })
  assert.deepEqual(r.notes, ['no draft voice: say failed: Voice `Nobody\' not found.'])
  assert.deepEqual(r.sidecar.notes, r.notes)
  assert.deepEqual(r.sidecar.voiceLines, [])
  assert.ok(!run.some((a) => a.includes('-filter_complex') && a.some((x) => /amix/.test(String(x)) && /atrim/.test(String(x)))), 'no voice mixed in')
  assert.ok(fs.existsSync(r.dest))
})

test('the joined voice is audio/draft-sb-voice-*.wav, not voice.file, and the lines come from the shared cache', async () => {
  const p = project()
  const run = []
  const sayCalls = []
  const r = await makeDraft(p.ctx(), { recording: () => false, say: fakeSay(sayCalls), ff: fakeFf(), run: fakeRun(run) })
  const wav = fs.readdirSync(path.join(p.out, 'v', 'audio')).filter((f) => f.startsWith('draft-sb-voice-') && f.endsWith('.wav'))
  assert.equal(wav.length, 1)
  assert.notEqual(path.join(p.out, 'v', 'audio', wav[0]), p.config.voice?.file ?? null)
  const mix = run.find((a) => a.some((x) => /amix/.test(String(x))))
  assert.ok(mix.includes(path.join(p.out, 'v', 'audio', wav[0])), 'the mix reads the joined draft voice')
  assert.ok(fs.readdirSync(path.join(p.out, 'v', 'previews', '.cache')).some((f) => /^tts-[0-9a-f]{12}\.wav$/.test(f)))
  assert.equal(sayCalls.length, 2)
  assert.deepEqual(sayCalls[0].slice(0, 4), ['-v', 'Samantha', '-r', '165'])
  assert.ok(r.sidecar.draftVoice)
  assert.equal(fs.existsSync(`${r.dest}.draft-voice.json`), true, 'the preview marked it a draft voice')
})

test('each line plays at its beat start plus voiceAt, or the lead when there is none', async () => {
  const p = project({ voiceAt: 0.5 })
  const run = []
  await makeDraft(p.ctx(), { recording: () => false, say: fakeSay(), ff: fakeFf(), run: fakeRun(run) })
  const mix = run.find((a) => a.some((x) => /amix/.test(String(x))))
  const graph = mix[mix.indexOf('-filter_complex') + 1]
  const delays = [...graph.matchAll(/adelay=(\d+)/g)].map((m) => Number(m[1]))
  assert.deepEqual(delays, [267, 5500], 'beat 1 at 0 + the 0.25 s lead (8 frames, 267 ms); beat 3 at 5 s + 0.5')
})

test('a one-line change of a voice line changes the voice key hash', async () => {
  const a = project()
  const b = project()
  const ra = await makeDraft(a.ctx(), { recording: () => false, say: fakeSay(), ff: fakeFf(), run: fakeRun() })
  const raw = JSON.parse(JSON.stringify(b.cut))
  raw.beats[0].voice = 'Hello there!'
  const rb = await makeDraft(b.ctx(raw), { recording: () => false, say: fakeSay(), ff: fakeFf(), run: fakeRun() })
  assert.notEqual(ra.sidecar.voiceKey.hash, rb.sidecar.voiceKey.hash)
  const again = await makeDraft(a.ctx(), { recording: () => false, say: fakeSay(), ff: fakeFf(), run: fakeRun() })
  assert.equal(again.sidecar.voiceKey.hash, ra.sidecar.voiceKey.hash, 'the same lines keep the same hash')
})

test('the parts live in the shared preview/parts cache at the draft height (1080 by default)', async () => {
  const p = project()
  const run = []
  await makeDraft(p.ctx(), { recording: () => false, say: null, ff: fakeFf(), run: fakeRun(run) })
  const parts = run.filter((a) => a.includes('libx264'))
  assert.equal(parts.length, 3)
  for (const a of parts) {
    assert.equal(path.dirname(a.at(-1)), path.join(p.out, 'v', 'preview', 'parts'))
    assert.match(a[a.indexOf('-filter_complex') + 1], /scale=1920:1080:/)
  }
  const small = project()
  small.config.storyboard = { draftHeight: 360 }
  const run2 = []
  await makeDraft({ ...small.ctx(), config: { ...small.ctx().config, storyboard: { draftHeight: 360 } } }, { recording: () => false, say: null, ff: fakeFf(), run: fakeRun(run2) })
  assert.match(run2.find((a) => a.includes('libx264'))[run2.find((a) => a.includes('libx264')).indexOf('-filter_complex') + 1], /scale=640:360:/)
})

test('pictureFor gives a render file only for a final or stand-in render, never a card or footage', () => {
  const plan = [
    { beat: 1, kind: 'motion', file: '/r/a.png', status: 'final' },
    { beat: 2, kind: 'motion', source: '/r/b.mp4', t: 1, status: 'standin' },
    { beat: 3, kind: 'footage', source: '/s.mp4', t: 1, status: 'final' },
    { beat: 4, kind: 'placeholder', card: 'x', status: 'card' },
    { beat: 5, kind: 'focus', source: '/f.mp4', t: 1, status: 'final' },
    { beat: 6, kind: 'footage', source: '/s.mp4', t: 1, status: 'standin' },
  ]
  const pf = draftPictures(plan)
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => pf(i, {})), [{ file: '/r/a.png' }, { file: '/r/b.mp4' }, null, null, null, null])
})

test('readDraft and draftState: none, current, a changed cut, a gone video, a wrong length', async () => {
  const p = project()
  const raw = p.ctx().raw
  const base = { raw, file: p.file, root: p.root, totalSec: 7, maxDiffSec: 0.5 }
  assert.equal(readDraft(p.config, p.file), null)
  assert.deepEqual(draftState(null, base), { ok: false, why: 'no draft yet' })
  const r = await makeDraft(p.ctx(), { recording: () => false, say: null, ff: fakeFf(), run: fakeRun() })
  const d = readDraft(p.config, p.file)
  assert.equal(d.video, r.dest)
  assert.deepEqual(d.beats, r.sidecar.beats)
  assert.deepEqual(draftState(d, { ...base, readSeconds: () => 7.2 }), { ok: true })
  assert.deepEqual(draftState(d, { ...base, readSeconds: () => 8 }), { ok: false, why: 'the draft is out of date, run yt storyboard --draft' })
  const changed = JSON.parse(JSON.stringify(raw))
  changed.beats[1].in = 5
  assert.deepEqual(draftState(d, { ...base, raw: changed, readSeconds: () => 7 }), { ok: false, why: 'the draft is out of date, run yt storyboard --draft' })
  fs.rmSync(r.dest)
  assert.deepEqual(draftState(d, { ...base, readSeconds: () => 7 }), { ok: false, why: 'the draft video is gone' })
  assert.equal(draftPaths(p.config, p.file).sidecar, path.join(p.out, 'v', 'storyboard', 'cut-draft.json'))
})

test('a draft file that cannot be read has its own reason, never "no draft yet"', async () => {
  const p = project()
  const base = { raw: p.ctx().raw, file: p.file, root: p.root, totalSec: 7, maxDiffSec: 0.5, readSeconds: () => 7 }
  const { sidecar } = draftPaths(p.config, p.file)
  fs.mkdirSync(path.dirname(sidecar), { recursive: true })
  for (const text of ['{ not json', '[1, 2]', '{"beats": "x"}']) {
    fs.writeFileSync(sidecar, text)
    const d = readDraft(p.config, p.file)
    assert.equal(d?.broken, true, text)
    assert.deepEqual(draftState(d, base), { ok: false, why: 'the draft file cut-draft.json cannot be read, run yt storyboard --draft' })
  }
})

test('a draft whose stamp was lost is out of date', async () => {
  const p = project()
  const r = await makeDraft(p.ctx(), { recording: () => false, say: null, ff: fakeFf(), run: fakeRun() })
  writeStamp(r.dest, 'f'.repeat(40))
  const d = readDraft(p.config, p.file)
  assert.equal(draftState(d, { raw: p.ctx().raw, file: p.file, root: p.root, totalSec: 7, maxDiffSec: 0.5, readSeconds: () => 7 }).ok, false)
})

test('a real small draft in a folder with spaces, #, ?, %, quotes and non-Latin script; missing slates are made', { skip: skip || (!hasSay && 'no say'), timeout: 240000 }, async () => {
  const weird = 'Movies & my #1 ?x 100% "q" it\'s é 日本'
  const p = project({ base: weird })
  const clip = path.join(p.dir, 'clip is #1 100%.mp4')
  const r0 = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '6', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip])
  assert.equal(r0.status, 0)
  const cut = {
    name: 'Draft', fps: 30, width: 320, height: 180, media: { A: clip },
    beats: [
      { scene: 'S 日本', label: 'Later: it\'s "100%" #1 ?', placeholder: 2, voice: 'Hello there, this is a test.' },
      { scene: 'S01', label: 'Footage é', src: 'A', in: 0, dur: 2, voice: 'Short one.' },
    ],
  }
  fs.writeFileSync(p.file, JSON.stringify(cut))
  const config = { ...loadConfig(p.root).config, storyboard: { draftHeight: 144 } }
  const r = await makeDraft({ root: p.root, config, file: p.file, raw: cut }, { recording: () => false })
  assert.ok(fs.existsSync(r.dest))
  const dur = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', r.dest], { encoding: 'utf8' }).stdout)
  assert.ok(Math.abs(dur - 4) < 0.5, `length ${dur}`)
  assert.ok(fs.existsSync(path.join(config.paths.output, 'slates')), 'the slate was made by the step')
  const audio = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', r.dest], { encoding: 'utf8' }).stdout.trim()
  assert.notEqual(audio, '')
})

// the picture's own frames at 30 fps, in seconds: the container takes the longer of picture and sound, which hid a short picture
const durOf = (f) => Number(spawnSync('ffprobe', ['-v', 'error', '-count_packets', '-select_streams', 'v', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout) / 30

test('a render or footage shorter than its beat is held to the full beat length, so the sidecar never drifts', { skip, timeout: 240000 }, async () => {
  const { preview } = await import('../../roughcut/preview.mjs')
  const p = project()
  const clip = path.join(p.dir, 'short.mp4')
  const mk = (f, d) => assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x202030:s=320x180:r=30:d=${d}`, '-pix_fmt', 'yuv420p', f]).status, 0)
  mk(clip, 1)
  const render = path.join(p.dir, 'render.mp4')
  mk(render, 0.5)
  const cut = { ...p.cut, media: { A: clip }, beats: [{ label: 'Short footage', src: 'A', in: 0, dur: 4 }, { label: 'Short render', src: 'A', in: 0, dur: 4 }, { label: 'Fine', src: 'A', in: 0, dur: 1 }] }
  fs.writeFileSync(p.file, JSON.stringify(cut))
  const ctx = { root: p.root, config: { ...loadConfig(p.root).config, storyboard: { draftHeight: 144 } }, file: p.file, raw: cut }
  const r = preview(ctx, { height: 144, pictureFor: (i) => (i === 1 ? { file: render } : null), voiceOverride: { file: null, pieces: [] } })
  assert.deepEqual(r.partLens, [4, 4, 1])
  assert.ok(Math.abs(durOf(r.dest) - 9) < 0.15, `the video is ${durOf(r.dest)} s, the parts add up to 9`)
  const plain = preview(ctx, { height: 144 })
  assert.ok(Math.abs(durOf(plain.dest) - 9) < 0.15, `the plain preview is ${durOf(plain.dest)} s`)
})

test('a picture file that vanished after planning falls back to the beat\'s source and a note; the draft does not abort', async () => {
  const p = project()
  const gone = path.join(p.dir, 'gone-render.mp4')
  const plan = (raw) => raw.beats.map((b, i) => (i === 1 ? { beat: 2, kind: 'motion', file: gone, status: 'final' } : { beat: i + 1, kind: 'footage', source: p.cut.media.A, t: 1, status: 'final' }))
  const run = []
  const r = await makeDraft(p.ctx(), { recording: () => false, say: null, ff: fakeFf(), run: fakeRun(run), plan })
  assert.ok(fs.existsSync(r.dest))
  assert.ok(r.notes.some((n) => /beat 2 "Two".*gone-render\.mp4.*gone/.test(n)), r.notes.join('|'))
  assert.deepEqual(r.sidecar.notes, r.notes)
  assert.ok(!run.some((a) => a.includes(gone)), 'the missing file is never an ffmpeg input')
})

// ---- the guide voice (preview.voice.engine = "guide") ----
/** A fake guide run: writes draft-guide-sb-<n>.wav for every line in the list (half a second a word) and the index. */
const fakeGuide = (calls = []) => async (spec) => {
  calls.push(spec)
  const list = JSON.parse(fs.readFileSync(spec.args[spec.args.indexOf(spec.args.find((a) => a.endsWith('lines.json')))], 'utf8'))
  const outDir = spec.args[spec.args.indexOf(spec.args.find((a) => a.endsWith('lines.json'))) + 1]
  const index = {}
  for (const l of list.lines) {
    const file = `draft-guide-${l.slug}.wav`
    fs.writeFileSync(path.join(outDir, file), 'guide')
    index[l.slug] = { file, dur: 1, speed: 1, voice: 'am_liam', key: 'k' }
  }
  fs.writeFileSync(path.join(outDir, 'guides.json'), JSON.stringify(index))
  return []
}
/** A voice ffmpeg for guide lines: the converted file is one second long, whatever the text. */
const guideFf = (calls = []) => async (args) => {
  calls.push(args)
  const outFile = args.at(-1)
  if (args.includes('-filter_complex')) fs.writeFileSync(outFile, 'joined')
  else fs.writeFileSync(outFile, Buffer.alloc(78 + 192000))
}
const withEngine = (p, voice) => {
  const c = p.ctx()
  c.config = { ...c.config, preview: { ...c.config.preview, voice: { ...c.config.preview.voice, ...voice } } }
  return c
}
const fakePython = (dir) => {
  const f = path.join(dir, 'python')
  fs.writeFileSync(f, '')
  return f
}

test('engine guide reads the lines through the guide script, with the guide voice and each line\'s slot', async () => {
  const p = project()
  const python = fakePython(p.dir)
  const guideCalls = []
  const say = []
  const r = await makeDraft(withEngine(p, { engine: 'guide' }), { recording: () => false, say: fakeSay(say), ff: guideFf(), run: fakeRun(), guide: { python, run: fakeGuide(guideCalls) } })
  assert.equal(say.length, 0, 'say is not used')
  assert.equal(guideCalls.length, 1, 'one guide run for all the lines')
  const a = guideCalls[0].args
  assert.equal(a[a.indexOf('--voice') + 1], 'am_liam')
  assert.equal(guideCalls[0].cmd, python)
  assert.equal(r.sidecar.voiceKey.engine, 'guide')
  assert.equal(r.sidecar.voiceKey.name, 'am_liam')
  assert.deepEqual(r.sidecar.voiceLines, [{ n: 1, sec: 1 }, { n: 3, sec: 1 }])
  assert.deepEqual(r.notes, [])
  assert.ok(fs.readdirSync(path.join(p.out, 'v', 'previews', '.cache')).some((f) => /^tts-[0-9a-f]{12}\.wav$/.test(f)))
})

test('guide draft refreshes clone pace before cache lookup and reports a fixed-speed overrun', async (t) => {
  const p = project()
  t.after(() => fs.rmSync(p.dir, { recursive: true, force: true }))
  const python = fakePython(p.dir)
  const audio = path.join(p.config.paths.output, 'audio')
  fs.mkdirSync(audio, { recursive: true })
  const take = path.join(audio, 'one-pvc.words.json')
  fs.writeFileSync(take, JSON.stringify([{ word: 'One', start: 0, end: 0.375 }]))
  const calls = []
  let transcriptions = 0
  const opts = {
    recording: () => false, ff: guideFf(), run: fakeRun(),
    guide: { python, run: fakeGuide(calls), transcribe: async () => { transcriptions++; return [{ word: 'One', start: 0, end: 0.3 }] } },
  }
  const first = await makeDraft(withEngine(p, { engine: 'guide' }), opts)
  assert.equal(first.sidecar.voiceKey.speed, 0.8)
  assert.equal(first.sidecar.voiceKey.fit, false)
  assert.ok(calls[1].args.includes('--no-fit'))
  const ctx = withEngine(p, { engine: 'guide' })
  ctx.raw.beats[0].dur = 0.5
  fs.writeFileSync(take, JSON.stringify([{ word: 'One', start: 0, end: 1 / 3 }]))
  const second = await makeDraft(ctx, opts)
  assert.equal(second.sidecar.voiceKey.speed, 0.9)
  assert.equal(transcriptions, 1)
  assert.equal(calls.length, 3, 'one calibration and two line batches despite unchanged text')
  assert.equal(calls[2].args[calls[2].args.indexOf('--speed') + 1], '0.9')
  assert.ok(second.notes.some((note) => /runs .* past its slot/.test(note)))
})

test('the slot given to the guide is the beat length minus the lead', async () => {
  const p = project({ voiceAt: 0.5 })
  const python = fakePython(p.dir)
  let slots
  const run = async (spec) => {
    const list = spec.args.find((x) => x.endsWith('lines.json'))
    slots = JSON.parse(fs.readFileSync(list, 'utf8')).lines.map((l) => [l.n, l.slotEnd - l.slotStart])
    return fakeGuide()(spec)
  }
  await makeDraft(withEngine(p, { engine: 'guide' }), { recording: () => false, ff: guideFf(), run: fakeRun(), guide: { python, run } })
  assert.deepEqual(slots, [[1, 1.75], [3, 1.5]], 'beat 1: 2 s - 0.25 lead; beat 3: 2 s - 0.5 voiceAt')
})

test('a guide reading is cached: a second draft does not run the guide again', async () => {
  const p = project()
  const python = fakePython(p.dir)
  const calls = []
  const opts = { recording: () => false, ff: guideFf(), run: fakeRun(), guide: { python, run: fakeGuide(calls) } }
  await makeDraft(withEngine(p, { engine: 'guide' }), opts)
  await makeDraft(withEngine(p, { engine: 'guide' }), opts)
  assert.equal(calls.length, 1)
})

test('changing the text, the guide voice or the engine makes a new reading', async () => {
  const p = project()
  const python = fakePython(p.dir)
  const calls = []
  const opts = { recording: () => false, ff: guideFf(), run: fakeRun(), guide: { python, run: fakeGuide(calls) } }
  await makeDraft(withEngine(p, { engine: 'guide' }), opts)
  await makeDraft(withEngine(p, { engine: 'guide', guideVoice: 'am_michael' }), opts)
  assert.equal(calls.length, 2, 'another voice, another reading')
  const raw = JSON.parse(JSON.stringify(p.cut))
  raw.beats[0].voice = 'Hello there!'
  const c = withEngine(p, { engine: 'guide' })
  c.raw = raw
  await makeDraft(c, opts)
  assert.equal(calls.length, 3, 'another text, another reading')
})

test('engine guide without the guide Python falls back to say with one note', async () => {
  const p = project()
  const sayCalls = []
  const r = await makeDraft(withEngine(p, { engine: 'guide' }), { recording: () => false, say: fakeSay(sayCalls), ff: fakeFf(), run: fakeRun(), guide: { python: path.join(p.dir, 'missing', 'python') } })
  assert.match(r.notes[0], /guide voice is not installed.*using say/)
  assert.ok(r.notes.slice(1).every((n) => /^draft voice: beat \d+ .* past its slot/.test(n)), 'the only other notes are lines that run past their slot')
  assert.equal(sayCalls.length, 2, 'the lines were read by say')
  assert.equal(r.sidecar.voiceKey.engine, undefined, 'the key is the say key')
  assert.equal(r.sidecar.voiceLines.length, 2)
})

test('a guide that fails gives a silent draft and a note, never an abort', async () => {
  const p = project()
  const python = fakePython(p.dir)
  const r = await makeDraft(withEngine(p, { engine: 'guide' }), { recording: () => false, ff: guideFf(), run: fakeRun(), guide: { python, run: async () => { throw new Error('the guide voice failed: no model') } } })
  assert.deepEqual(r.notes, ['no draft voice: the guide voice failed: no model'])
  assert.deepEqual(r.sidecar.voiceLines, [])
})

test('the default engine is say', async () => {
  const p = project()
  assert.equal(p.config.preview.voice.engine, 'say')
  assert.equal(p.config.preview.voice.guideVoice, 'am_liam')
})

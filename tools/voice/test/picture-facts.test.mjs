import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { pictureFacts, picturePlan, sourceFrameTimes } from '../facts.mjs'
import { pictureEvidence } from '../lib/picture-facts.mjs'
import { checkDraft, factcheck } from '../lib/factcheck.mjs'
import { sheetBeats } from '../lib/sheet.mjs'
import { momentsOf } from '../lib/live.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { PREVIEW_CLOCK, cutStampOf, writeStamp } from '../../roughcut/lib/stamp.mjs'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
const FAKE = fileURLToPath(new URL('../../codex/test/fixtures/fake-codex.mjs', import.meta.url))
const descriptions = ['A tower stands.', 'The tower leans.', 'Blocks lie on the ground.']
const reply = { text: JSON.stringify({ descriptions }), model: 'test-model', backend: 'codex' }

function box() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-picture-facts-')))
  const config = { paths: { output: path.join(root, 'output') } }
  const raw = { fps: 60, media: { A: 'source.mp4' }, beats: [
    { label: 'The tower falls', src: 'A', in: 10, dur: 4, speed: 2, type: 'footage' },
    { label: 'Card', placeholder: 2 },
    { label: 'The floor', src: 'A', in: 20, out: 22 },
    { label: 'Graphic', src: 'A', in: 1, dur: 3, type: 'graphic' },
  ] }
  const put = (name, obj) => {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, typeof obj === 'string' ? obj : JSON.stringify(obj))
    return file
  }
  put('cut.json', raw)
  put('source.mp4', 'source')
  const calls = []
  const run = (args) => { calls.push(args); fs.writeFileSync(args.at(-1), 'frame') }
  const described = []
  const describe = async (o) => { described.push(o); return reply }
  const options = { root, config }
  const deps = { run, probe: () => ({ fps: 60, duration: 100 }), describe, say: () => {}, recording: () => false }
  return { root, config, raw, put, calls, described, options, deps }
}

test('plan samples footage in cut order, applies speed and pad, skips graphics and placeholders', () => {
  const f = box()
  const plan = picturePlan(f.raw, f.config, { root: f.root })
  assert.deepEqual(plan.map((b) => [b.n, b.label]), [[1, 'The tower falls'], [3, 'The floor']])
  assert.equal(plan[0].input, path.join(f.root, 'source.mp4'))
  assert.deepEqual(plan[0].times, [10, 10 + 59 * 2 / 60, 10 + 119 * 2 / 60])
  assert.ok(plan[0].times[2] < 14)
  f.raw.beats[0].pad = 1
  assert.equal(picturePlan(f.raw, f.config, { root: f.root })[0].times[0], 9)
  assert.deepEqual(picturePlan(f.raw, f.config, { root: f.root, beats: '3,1,3' }).map((b) => b.n), [1, 3])
  assert.throws(() => picturePlan(f.raw, f.config, { root: f.root, beats: '5' }), /not in the cut/)
})

test('source samples align down to actual frames, including the end of a 30 fps clip on a 60 fps cut', () => {
  assert.deepEqual(sourceFrameTimes([0, 0.183333, 0.383333], { fps: 30, duration: 0.4 }), [0, 5 / 30, 11 / 30])
  assert.deepEqual(sourceFrameTimes([0, 1, 1.99], { fps: 25, duration: 2 }), [0, 1, 49 / 25])
  assert.deepEqual(sourceFrameTimes([2], { fps: 30, duration: NaN }), [2])
  assert.deepEqual(sourceFrameTimes([2.01], { fps: 30, duration: NaN }), [61 / 30])
  assert.deepEqual(sourceFrameTimes([10.01, 10.1, 10.2], { fps: 30, duration: 11 }), [301 / 30, 10.1, 10.2])
  assert.throws(() => sourceFrameTimes([3], { fps: 30, duration: 2 }), /past the source/)
})

test('preview clock samples stay inside rounded beat edges, including a one-frame beat', () => {
  const f = box()
  f.raw.beats[0].dur = 1 / 60
  f.raw.beats[0].speed = 1
  const plan = picturePlan(f.raw, f.config, { root: f.root, preview: '/preview.mp4' })
  assert.deepEqual(plan[0].times, [0, 0, 0])
  assert.equal(plan[1].input, '/preview.mp4')
  assert.ok(plan[1].times[0] > 2)
  assert.ok(plan[1].times[2] < plan[1].times[0] + 2)
})

test('motion shots are skipped, duplicate and reserved labels are refused', () => {
  const f = box()
  f.put('motion.json', { shots: [{ beat: 3, name: 'floor', composition: 'Test' }] })
  assert.deepEqual(picturePlan(f.raw, f.config, { root: f.root }).map((b) => b.n), [1])
  f.raw.beats[1].label = f.raw.beats[0].label
  assert.throws(() => picturePlan(f.raw, f.config, { root: f.root }), /unique beat labels/)
  f.raw.beats[1].label = 'silent'
  assert.throws(() => picturePlan(f.raw, f.config, { root: f.root }), /unique beat labels/)
})

test('facts are keyed by exact beat label, sheet and evidence are written, reruns preserve other facts', async () => {
  const f = box()
  const owner = { id: 'owner1', kind: 'owner', text: 'make it fly', source: 'message' }
  const mustSay = [{ beat: 'The tower falls', say: 'It leans.', source: 'D1' }]
  f.put('voice-facts.json', { 'The tower falls': [owner], mustSay, silent: [{ beat: 'Card', source: 'D2' }] })
  const out = await pictureFacts(f.options, f.deps)
  assert.equal(out.length, 2)
  const facts = JSON.parse(fs.readFileSync(path.join(f.root, 'voice-facts.json')))
  assert.deepEqual(Object.keys(facts), ['The tower falls', 'mustSay', 'silent', 'The floor'])
  assert.deepEqual(facts['The tower falls'][0], owner)
  assert.deepEqual(facts.mustSay, mustSay)
  assert.equal(validate('voice-facts', facts).length, 0)
  assert.equal(f.described[0].step, 'pictureFacts')
  assert.equal(f.described[0].images.length, 3)
  assert.doesNotMatch(f.described[0].user, /tower|make it fly|D1/)
  assert.match(facts['The tower falls'][1].text, /middle: The tower leans/)
  for (const b of out) {
    assert.ok(fs.existsSync(path.join(f.root, b.sheet)))
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, path.dirname(b.sheet), 'evidence.json'))).model, 'test-model')
  }
  assert.equal(f.calls.length, 8)
  assert.ok(f.calls.every((args) => args.includes('8')))
  const again = await pictureFacts({ ...f.options, beats: '1' }, f.deps)
  const now = JSON.parse(fs.readFileSync(path.join(f.root, 'voice-facts.json')))
  assert.equal(now['The tower falls'].length, 2)
  assert.equal(now['The tower falls'][1].id, out[0].fact.id)
  assert.notDeepEqual(again[0].fact.source, out[0].fact.source)
  assert.deepEqual(now['The floor'], facts['The floor'])
  const sheet = sheetBeats(f.raw, f.config, now)
  assert.equal(sheet[0].facts.length, 2)
  assert.equal(momentsOf(sheet)[0].facts[1].kind, 'picture', 'live sees the picture fact under its beat label')
})

test('uses current stamped previews, rejects an explicit stale preview, falls back from stale auto previews', async () => {
  const f = box()
  const preview = f.put('output/preview/cut.mp4', 'preview')
  const stamp = cutStampOf({ raw: f.raw, file: path.join(f.root, 'cut.json'), root: f.root })
  writeStamp(preview, stamp, { clock: PREVIEW_CLOCK })
  const out = await pictureFacts({ ...f.options, beats: '3' }, f.deps)
  assert.equal(out[0].mode, 'preview')
  assert.deepEqual(out[0].times, [4, 4 + 29 / 30, 4 + 59 / 30])
  writeStamp(preview, 'stale', { clock: PREVIEW_CLOCK })
  await assert.rejects(pictureFacts({ ...f.options, preview, beats: '3' }, f.deps), /different cut list/)
  assert.equal((await pictureFacts({ ...f.options, beats: '3' }, f.deps))[0].mode, 'source')
  writeStamp(preview, stamp)
  await assert.rejects(pictureFacts({ ...f.options, preview }, f.deps), /old clock/)
  assert.equal((await pictureFacts({ ...f.options, source: true, beats: '3' }, f.deps))[0].mode, 'source')
})

test('failures leave existing facts unchanged and recording blocks extraction', async () => {
  const f = box()
  const file = f.put('voice-facts.json', { 'The floor': [{ id: 'f', text: 'a floor', source: 'log' }] })
  const before = fs.readFileSync(file, 'utf8')
  await assert.rejects(pictureFacts(f.options, { ...f.deps, recording: () => true }), /OBS is recording/)
  assert.equal(f.calls.length, 0)
  await assert.rejects(pictureFacts(f.options, { ...f.deps, describe: async () => ({ text: '{"descriptions":["invented"]}' }) }), /three nonempty/)
  assert.equal(fs.readFileSync(file, 'utf8'), before)
  const collision = { 'The tower falls': [{ id: picturePlan(f.raw, f.config, { root: f.root })[0].id, kind: 'owner', text: 'My words.', source: 'message' }] }
  f.put('voice-facts.json', collision)
  await assert.rejects(pictureFacts(f.options, f.deps), /existing non-picture fact/)
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), collision)
  f.put('voice-facts.json', before)
  await assert.rejects(pictureFacts(f.options, { ...f.deps, run: () => {} }), /no start frame/)
  assert.equal(fs.readFileSync(file, 'utf8'), before)
  fs.unlinkSync(path.join(f.root, 'source.mp4'))
  await assert.rejects(pictureFacts(f.options, f.deps), /missing clip/)
})

test('schema requires three source paths for picture facts and string sources for other facts', () => {
  const f = { id: 'p', kind: 'picture', text: 'a tower', source: ['s.jpg', 'm.jpg', 'e.jpg'] }
  assert.equal(validate('voice-facts', { beat: [f] }).length, 0)
  for (const bad of [{ ...f, source: 'a description' }, { ...f, source: ['s.jpg'] }, { ...f, source: ['', 'm.jpg', 'e.jpg'] }, { ...f, kind: 'owner' }, { ...f, kind: 'fact' }, { ...f, kind: undefined }]) assert.ok(validate('voice-facts', { beat: [bad] }).length)
})

test('picture checks and fixes inspect all span frames and check picked edits without rewriting them', async () => {
  const f = box()
  const out = await pictureFacts(f.options, f.deps)
  const facts = Object.fromEntries(out.map((b) => [b.label, [b.fact]]))
  const draft = { beats: [{ label: out[0].label, versions: [{ id: '1a', text: 'It fell on purpose.', bank: 'live', span: out.map((b) => b.label) }] }] }
  const calls = []
  const call = async (o) => {
    calls.push(o)
    if (o.system.startsWith('You fix')) return 'It leans.'
    return JSON.stringify({ problems: calls.length === 1 ? [{ label: out[0].label, id: '1a', text: 'on purpose', why: 'intent is not visible' }] : [] })
  }
  const checked = await factcheck({ draft, facts, call, root: f.root, fix: true, today: '2026-12-13' })
  assert.equal(checked.fixed.length, 1)
  assert.equal(calls.length, 3)
  assert.ok(calls.every((c) => c.images.length === 6))
  assert.match(calls[0].user, /start = image 1, middle = image 2, end = image 3/)
  assert.match(calls[0].user, /start = image 4, middle = image 5, end = image 6/)
  assert.match(calls[0].system, /description is a claim, not proof/)
  draft.beats[0].picked = '1a'
  draft.beats[0].edited = 'It leans.'
  const picked = await checkDraft({ draft, facts, root: f.root, call: async (o) => { assert.equal(o.images.length, 6); return '{"problems":[]}' } })
  assert.equal(picked.versions, 2)
  draft.beats[0].versions[0].bank = 'owner'
  draft.beats[0].versions[0].facts = [out[0].fact.id]
  const own = await checkDraft({ draft, facts, root: f.root, call: async (o) => { assert.equal(o.images.length, 6); return '{"problems":[]}' } })
  assert.equal(own.versions, 2, 'an owner version citing a picture still gets a frame check')
  fs.unlinkSync(path.join(f.root, out[1].fact.source[2]))
  await assert.rejects(checkDraft({ draft, facts, root: f.root, call: async () => assert.fail('must not check without frames') }), /missing frame/)
  assert.throws(() => pictureEvidence([{ ...out[0].fact, source: 'log' }], f.root), /needs start, middle and end/)
})

test('CLI routes the describer through Codex first with image attachments and surfaces bad flags', () => {
  const f = box()
  f.put('video.json', { slug: 'v', title: 'T', pitch: { id: 'p1' }, paths: { outputBase: path.join(f.root, 'Movies') } })
  const fakeDir = path.join(f.root, 'fake')
  fs.mkdirSync(fakeDir)
  fs.writeFileSync(path.join(fakeDir, 'reply-1.txt'), reply.text)
  fs.chmodSync(FAKE, 0o755)
  const env = { ...process.env, YT_PROJECT: '', YT_CODEX_BIN: FAKE, FAKE_DIR: fakeDir, CODEX_HOME: path.join(f.root, 'home'), YT_MODELS_STATE: path.join(f.root, 'state.json') }
  const bad = spawnSync(process.execPath, [VOICE, 'facts', 'picture', '--wat'], { cwd: f.root, env, encoding: 'utf8' })
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /usage: yt voice facts picture/)
  // A real clip exercises extraction and the CLI, while the model stays fake.
  execFileSync('ffmpeg', ['-v', 'error', ...['red', 'lime', 'blue'].flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=160x90:r=30:d=0.4`]), '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0', '-filter_complex_threads', '1', '-c:v', 'libx264', '-threads', '8', '-y', path.join(f.root, 'source.mp4')])
  f.raw.beats = [{ label: 'Colors on screen', src: 'A', in: 0, dur: 1.2 }]
  f.put('cut.json', f.raw)
  const r = spawnSync(process.execPath, [VOICE, 'facts', 'picture'], { cwd: f.root, env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const call = JSON.parse(fs.readFileSync(path.join(fakeDir, 'calls.jsonl'), 'utf8').trim())
  assert.equal(call.args.filter((a) => a === '--image').length, 3)
  const fact = JSON.parse(fs.readFileSync(path.join(f.root, 'voice-facts.json')))['Colors on screen'][0]
  const dims = (p) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', p], { encoding: 'utf8' }).trim()
  assert.equal(dims(path.join(f.root, fact.source[0])), '960,540')
  assert.equal(dims(path.join(f.root, path.dirname(fact.source[0]), 'sheet.jpg')), '1280,240')
  for (const [i, file] of fact.source.entries()) {
    const rgb = execFileSync('ffmpeg', ['-v', 'error', '-threads', '8', '-i', path.join(f.root, file), '-vf', 'scale=1:1', '-filter_threads', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-threads', '8', '-'])
    assert.ok(rgb[i] > 200 && rgb[(i + 1) % 3] < 30, `${['start', 'middle', 'end'][i]} must show ${['red', 'green', 'blue'][i]}, got ${[...rgb]}`)
  }
  assert.match(r.stdout, /1 picture facts written/)
})

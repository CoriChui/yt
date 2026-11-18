// The free-take steps on a temp video folder with generated takes and a fake transcriber: trims are proposed and written, nothing
// is cut until answered, build refuses while any trim is open, and the outputs and the map are written. No mic, no whisper.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { answerTrims, buildStep, freeDir, readFree, statusText, trimsStep, writeFree } from '../free.mjs'
import { writeWav } from '../lib/assemble.mjs'

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg'

function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-free-')))
  const root = path.join(dir, 'video')
  fs.mkdirSync(path.join(root, 'voice', 'takes'), { recursive: true })
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode: 'free' } }))
  const config = loadConfig(root).config
  const x = new Float32Array(48000 * 6)
  for (let i = 0; i < x.length; i++) x[i] = 0.2 * Math.sin((2 * Math.PI * 200 * i) / 48000)
  writeWav(path.join(root, 'voice', 'takes', 'seg-0001.wav'), x)
  writeFree(config, { version: 1, picture: { file: path.join(dir, 'pic.mp4'), name: 'pic.mp4' }, takes: [{ file: 'seg-0001.wav', offset: 10, dur: 6, at: 'now' }] })
  return { dir, root, config, ctx: { root, config } }
}
const W = (spec) => spec.split(/\s+/).map((p) => {
  const [word, at] = p.split('@')
  return { word, start: Number(at), end: +(Number(at) + 0.3).toFixed(3) }
})
const fake = () => {
  const calls = []
  return { calls, fn: (file) => (calls.push(path.basename(file)), W('Honestly@0.5 um@1.0 it@1.5 it@1.8 works.@2.1 Look@4.5 here.@4.8')) }
}

test('trims transcribes once, proposes, writes, and cuts nothing', { skip }, () => {
  const f = folder()
  const t = fake()
  const r = trimsStep(f.ctx, { transcribe: t.fn, log: () => {} })
  assert.deepEqual(r.trims.map((x) => [x.id, x.kind, x.text, x.status]), [[1, 'stall', 'um', 'proposed'], [2, 'repeat', 'it', 'proposed'], [3, 'dead-air', '', 'proposed'], [4, 'dead-air', '', 'proposed']])
  assert.ok(fs.existsSync(path.join(freeDir(f.config), 'trims.json')))
  assert.ok(fs.existsSync(path.join(freeDir(f.config), 'transcript.json')))
  trimsStep(f.ctx, { transcribe: t.fn, log: () => {} })
  assert.deepEqual(t.calls, ['seg-0001.wav'], 'the transcript is kept, the take is heard once')
  assert.match(statusText(f.ctx), /4 trims.*4 .*proposed/s)
})

test('build refuses while a trim is open, then cuts only the approved ones', { skip }, () => {
  const f = folder()
  trimsStep(f.ctx, { transcribe: fake().fn, log: () => {} })
  assert.throws(() => buildStep(f.ctx, {}), /4 trims .*not answered/)
  answerTrims(f.ctx, [1, 2], 'approved')
  answerTrims(f.ctx, [3, 4], 'rejected')
  const r = buildStep(f.ctx, {})
  const audio = path.join(f.config.paths.output, 'audio')
  const map = JSON.parse(fs.readFileSync(path.join(audio, 'voice-free.map.json'), 'utf8'))
  const words = JSON.parse(fs.readFileSync(path.join(audio, 'voice-free.words.json'), 'utf8'))
  assert.equal(map.mode, 'free')
  assert.equal(map.picture, 'pic.mp4')
  assert.deepEqual(words.map((w) => w.word), ['Honestly', 'it', 'works.', 'Look', 'here.'])
  assert.equal(map.phrases[0].pictureStart, 10.5)
  assert.equal(map.phrases[0].text, 'Honestly it works.')
  assert.ok(fs.existsSync(path.join(audio, 'voice-free.wav')))
  assert.ok(fs.existsSync(path.join(audio, 'voice-free.txt')))
  assert.ok(Math.abs(r.sec - (6 - 0.3 - 0.3)) < 0.01, `cut a stall and a repeat, got ${r.sec}`)
  // the raw take is untouched
  assert.equal(fs.readdirSync(path.join(f.root, 'voice', 'takes')).length, 1)
})

test('an answered trim stays answered when trims runs again', { skip }, () => {
  const f = folder()
  trimsStep(f.ctx, { transcribe: fake().fn, log: () => {} })
  answerTrims(f.ctx, [1], 'rejected')
  const again = trimsStep(f.ctx, { transcribe: fake().fn, log: () => {} })
  assert.equal(again.trims[0].status, 'rejected')
})

test('an unknown id is refused', { skip }, () => {
  const f = folder()
  trimsStep(f.ctx, { transcribe: fake().fn, log: () => {} })
  assert.throws(() => answerTrims(f.ctx, [9], 'approved'), /no trim 9/)
})

test('trims refuses while OBS records', { skip }, () => {
  const f = folder()
  assert.throws(() => trimsStep(f.ctx, { transcribe: fake().fn, recording: () => true, log: () => {} }), /OBS is recording/)
})

test('no takes yet is a plain refusal', () => {
  const f = folder()
  writeFree(f.config, { version: 1, picture: null, takes: [] })
  assert.throws(() => trimsStep(f.ctx, { transcribe: fake().fn, log: () => {} }), /no takes/)
})

test('readFree is null before anything was recorded', () => {
  const f = folder()
  fs.rmSync(path.join(freeDir(f.config), 'free.json'))
  assert.equal(readFree(f.config), null)
})

const sine = (sec) => {
  const x = new Float32Array(Math.round(48000 * sec))
  for (let i = 0; i < x.length; i++) x[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / 48000)
  return Buffer.from(x.buffer)
}

test('the record page: a take streams in, lands locked in the takes folder, and is listed with its picture offset', { skip, timeout: 60000 }, async () => {
  const { startFreeRecord } = await import('../free.mjs')
  const f = folder()
  fs.rmSync(path.join(freeDir(f.config), 'free.json'))
  fs.rmSync(path.join(f.root, 'voice', 'takes', 'seg-0001.wav'))
  const pic = path.join(f.dir, 'pic.mp4')
  fs.writeFileSync(pic, Buffer.alloc(2048))
  const locked = []
  const raw = { beats: [{ label: 'HOOK', voice: 'I built a whole city from one prompt.' }, { label: 'B' }] }
  const rec = await startFreeRecord({ ...f.ctx, raw }, pic, { protect: (p) => (locked.push(path.basename(p)), { ok: true }), log: () => {} })
  try {
    const info = await (await fetch(`${rec.url}info.json`)).json()
    assert.equal(info.firstLine, 'I built a whole city from one prompt.')
    assert.equal(info.picture, 'pic.mp4')
    const html = await (await fetch(rec.url)).text()
    assert.match(html, /picture\.mp4/)
    assert.doesNotMatch(html, /lines\.json/, 'no script scrolls on this page')
    const { id } = await (await fetch(`${rec.url}seg/start?offset=12.5`, { method: 'POST' })).json()
    await fetch(`${rec.url}seg/append?id=${id}`, { method: 'POST', body: sine(1) })
    const done = await (await fetch(`${rec.url}seg/finish?id=${id}`, { method: 'POST' })).json()
    assert.deepEqual(done.takes.map((t) => [t.file, t.offset]), [['seg-0001.wav', 12.5]])
    assert.deepEqual(locked, ['seg-0001.wav'])
    assert.deepEqual(fs.readdirSync(path.join(f.root, 'voice', 'takes')), ['seg-0001.wav'])
    assert.equal(readFree(f.config).picture.name, 'pic.mp4')
    const bad = await fetch(`${rec.url}seg/start?offset=-1`, { method: 'POST' })
    assert.equal(bad.status, 400)
    const nope = await fetch(rec.url.replace(/\/[^/]+\/$/, '/wrong/'))
    assert.equal(nope.status, 404)
  } finally {
    await rec.close()
  }
})

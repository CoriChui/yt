// The booth server on a temp video folder (port 0): lines with their times, a take written into voice/takes and locked, nothing
// else written into voice/, a guide never a take, the booth open while OBS records but guide making refused.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { startBooth } from '../booth.mjs'

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg'

function folder(voice) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-booth-')))
  const root = path.join(dir, 'video')
  fs.mkdirSync(path.join(root, 'voice'), { recursive: true })
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, ...(voice ? { voice } : {}) }))
  const raw = {
    name: 't', fps: 30, width: 320, height: 180,
    beats: [{ label: 'HOOK 1: open', placeholder: 4, voice: 'First line here.' }, { label: 'QUIET', placeholder: 2 }, { label: 'HOOK 2: next', placeholder: 4, voice: 'Second line.', voiceAt: 1 }],
  }
  const cutFile = path.join(root, 'cut.json')
  fs.writeFileSync(cutFile, JSON.stringify(raw))
  const preview = path.join(dir, 'preview.mp4')
  fs.writeFileSync(preview, Buffer.alloc(2048))
  const config = loadConfig(root).config
  return { dir, root, config, ctx: { root, config, cutFile, raw }, preview }
}

const sine = (sec, at = 0) => {
  const x = new Float32Array(Math.round(48000 * sec))
  for (let i = 0; i < x.length; i++) x[i] = i / 48000 >= at ? 0.3 * Math.sin((2 * Math.PI * 220 * i) / 48000) : 0
  return Buffer.from(x.buffer)
}

async function take(base, offset, pcm) {
  const { id } = await (await fetch(`${base}seg/start?offset=${offset}`, { method: 'POST' })).json()
  await fetch(`${base}seg/append?id=${id}`, { method: 'POST', body: pcm })
  return (await fetch(`${base}seg/finish?id=${id}`, { method: 'POST' })).json()
}

const post = async (url) => (await fetch(url, { method: 'POST' })).json()
const tree = (dir, at = '') => fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tree(dir, path.join(at, e.name)) : [path.join(at, e.name)]))

test('serves the lines with their times from the cut, and the page', { skip, timeout: 60000 }, async () => {
  const f = folder()
  const booth = await startBooth(f.ctx, { previewFile: f.preview, listenBin: null, guidePython: null, log: () => {} })
  try {
    const d = await (await fetch(`${booth.url}lines.json`)).json()
    assert.equal(d.seconds, 10)
    assert.equal(d.runUp, 2)
    assert.deepEqual(d.lines.map((l) => [l.n, l.slug, l.slotStart, l.slotEnd]), [[1, 'hook-1', 0.25, 3.7], [2, 'hook-2', 7, 9.7]])
    assert.deepEqual(d.lines[0].words, ['First', 'line', 'here.'])
    const html = await (await fetch(booth.url)).text()
    assert.match(html, /preview\.mp4/)
    const prev = await fetch(`${booth.url}preview.mp4`, { headers: { range: 'bytes=0-9' } })
    assert.equal(prev.status, 206)
    // the booth is on the token path only
    assert.equal((await fetch(booth.url.replace(/[0-9a-f]{32}\/$/, 'nope/'))).status, 404)
    // the state snapshot is in <output>/audio/booth.json, not in voice/
    const st = JSON.parse(fs.readFileSync(path.join(f.config.paths.output, 'audio', 'booth.json'), 'utf8'))
    assert.equal(st.lines.length, 2)
    assert.deepEqual(tree(path.join(f.root, 'voice')), [])
  } finally {
    await booth.close()
    fs.rmSync(f.dir, { recursive: true })
  }
})

test('a take streams to disk, lands in voice/takes as a new locked file, and nothing else is written into voice/', { skip, timeout: 60000 }, async () => {
  const f = folder()
  const locked = []
  const booth = await startBooth(f.ctx, { previewFile: f.preview, listenBin: null, guidePython: null, log: () => {}, protect: (file) => { locked.push(file); return { ok: true, line: 'locked' } } })
  try {
    const s1 = await take(booth.url, 0, sine(4, 0.5))
    assert.equal(s1.segments.length, 1)
    const first = path.join(f.root, 'voice', 'takes', 'seg-0001.wav')
    assert.equal(s1.segments[0].file, 'seg-0001.wav')
    assert.ok(fs.existsSync(first))
    assert.deepEqual(locked, [first])
    assert.ok(s1.segments[0].voiced.length >= 1)
    assert.equal(s1.assigned[1].file, 'seg-0001.wav') // the take holds voice in line 1's slot
    const before = fs.readFileSync(first)
    // a second take is a new file, the first is untouched
    const s2 = await take(booth.url, 0, sine(4, 0.5))
    assert.equal(s2.segments[1].file, 'seg-0002.wav')
    assert.ok(fs.readFileSync(first).equals(before))
    assert.deepEqual(tree(path.join(f.root, 'voice')).sort(), ['takes/seg-0001.wav', 'takes/seg-0002.wav'])
    // the take is served for the page
    assert.equal((await fetch(`${booth.url}take/seg-0001.wav`)).status, 200)
    // a take that holds under half a second is thrown away, not saved
    const tiny = await take(booth.url, 0, sine(0.2))
    assert.equal(tiny.segments.length, 2)
    // approve, pick and reset never delete a recording
    assert.equal((await post(`${booth.url}approve?n=1`)).approved['hook-1'], 'seg-0002.wav')
    assert.equal((await post(`${booth.url}unapprove?n=1`)).approved['hook-1'], undefined)
    assert.equal((await post(`${booth.url}pick?n=1&file=seg-0001.wav`)).picked['hook-1'], 'seg-0001.wav')
    const reset = await post(`${booth.url}reset?n=1`)
    assert.equal(reset.assigned[1], undefined)
    const all = await post(`${booth.url}reset-all`)
    assert.equal(all.segments.length, 0)
    assert.deepEqual(tree(path.join(f.root, 'voice')).sort(), ['takes/seg-0001.wav', 'takes/seg-0002.wav'])
    assert.ok(tree(path.join(f.config.paths.output, 'audio')).some((n) => /^booth\..*\.json$/.test(n)), 'the old list is kept')
    // the next take is numbered after every file there
    const s3 = await take(booth.url, 0, sine(4, 0.5))
    assert.equal(s3.segments[0].file, 'seg-0003.wav')
  } finally {
    await booth.close()
    fs.rmSync(f.dir, { recursive: true })
  }
})

test('with keepOldTakes false a retake deletes the older take of its line, even a locked one', { skip, timeout: 60000 }, async () => {
  const f = folder({ booth: { keepOldTakes: false } })
  const takes = path.join(f.root, 'voice', 'takes')
  const booth = await startBooth(f.ctx, { previewFile: f.preview, listenBin: null, guidePython: null, log: () => {}, protect: (file) => { spawnSync('chflags', ['uchg', file]); return { ok: true, line: 'locked' } } })
  try {
    await take(booth.url, 0, sine(4, 0.5))
    await post(`${booth.url}approve?n=1`)
    const s2 = await take(booth.url, 0, sine(4, 0.5))
    assert.deepEqual(s2.segments.map((g) => g.file), ['seg-0002.wav'])
    assert.equal(s2.assigned[1].file, 'seg-0002.wav')
    assert.equal(s2.approved['hook-1'], undefined) // the retake replaced the approved take
    assert.deepEqual(fs.readdirSync(takes), ['seg-0002.wav'])
    const s3 = await take(booth.url, 0, sine(4, 0.5))
    assert.equal(s3.segments[0].file, 'seg-0003.wav') // never a reused name
  } finally {
    await booth.close()
    for (const n of fs.readdirSync(takes)) spawnSync('chflags', ['nouchg', path.join(takes, n)])
    fs.rmSync(f.dir, { recursive: true })
  }
})

test('a guide reading is never a take: it cannot be picked, approved or fetched as one', { skip, timeout: 60000 }, async () => {
  const f = folder()
  const booth = await startBooth(f.ctx, { previewFile: f.preview, listenBin: null, guidePython: null, log: () => {}, protect: () => ({ ok: true, line: '' }) })
  try {
    const guides = path.join(f.config.paths.output, 'audio', 'guides')
    fs.mkdirSync(guides, { recursive: true })
    fs.writeFileSync(path.join(guides, 'draft-guide-hook-1.wav'), Buffer.alloc(64))
    assert.equal((await fetch(`${booth.url}guide/draft-guide-hook-1.wav`)).status, 200)
    assert.equal((await fetch(`${booth.url}take/draft-guide-hook-1.wav`)).status, 404)
    await take(booth.url, 0, sine(4, 0.5))
    const r = await fetch(`${booth.url}pick?n=1&file=draft-guide-hook-1.wav`, { method: 'POST' })
    assert.equal(r.status, 404)
    const st = JSON.parse(fs.readFileSync(booth.stateFile, 'utf8'))
    assert.deepEqual(st.picked, {})
    assert.ok(!st.segments.some((s) => s.file.startsWith('draft-guide-')))
  } finally {
    await booth.close()
    fs.rmSync(f.dir, { recursive: true })
  }
})

test('the booth opens while OBS records (the owner\'s own session), but guide making is refused', { skip, timeout: 60000 }, async () => {
  const f = folder()
  const booth = await startBooth(f.ctx, { previewFile: f.preview, listenBin: null, guidePython: process.execPath, autoGuides: false, recording: () => true, log: () => {} })
  try {
    assert.equal((await fetch(`${booth.url}lines.json`)).status, 200)
    const r = await post(`${booth.url}guide/make`)
    assert.equal(r.started, false)
    assert.match(r.reason, /OBS is recording/)
  } finally {
    await booth.close()
    fs.rmSync(f.dir, { recursive: true })
  }
})

test('without a voiceless preview the booth does not start, and says how to make one', async () => {
  const f = folder()
  await assert.rejects(() => startBooth(f.ctx, { listenBin: null, guidePython: null }), /yt cut preview --no-voice/)
  fs.rmSync(f.dir, { recursive: true })
})

test('a take of a line whose words changed is set aside when the booth starts again', { skip, timeout: 60000 }, async () => {
  const f = folder()
  let booth = await startBooth(f.ctx, { previewFile: f.preview, listenBin: null, guidePython: null, log: () => {}, protect: () => ({ ok: true, line: '' }) })
  await take(booth.url, 0, sine(4, 0.5))
  await post(`${booth.url}approve?n=1`)
  await booth.close()
  const raw = { ...f.ctx.raw, beats: f.ctx.raw.beats.map((b, i) => (i === 0 ? { ...b, voice: 'A different first line.' } : b)) }
  const notes = []
  booth = await startBooth({ ...f.ctx, raw }, { previewFile: f.preview, listenBin: null, guidePython: null, log: (l) => notes.push(l) })
  try {
    const st = await (await fetch(`${booth.url}state.json`)).json()
    assert.equal(st.approved['hook-1'], undefined)
    assert.equal(st.assigned[1], undefined)
    assert.equal(st.segments.length, 1) // the recording is still listed, and on disk
    assert.ok(notes.some((n) => /line 1 .*changed since it was recorded/.test(n)))
  } finally {
    await booth.close()
    fs.rmSync(f.dir, { recursive: true })
  }
})

test('an open take with no start time is kept and named, never added as a take', { skip, timeout: 60000 }, async () => {
  const f = folder()
  const open = path.join(f.config.paths.output, 'audio', 'booth-open')
  fs.mkdirSync(open, { recursive: true })
  fs.writeFileSync(path.join(open, 'open-1-x.f32'), sine(1))
  const notes = []
  const booth = await startBooth(f.ctx, { previewFile: f.preview, listenBin: null, guidePython: null, log: (l) => notes.push(l) })
  try {
    const st = await (await fetch(`${booth.url}state.json`)).json()
    assert.equal(st.segments.length, 0)
    assert.ok(fs.existsSync(path.join(open, 'open-1-x.f32')))
    assert.ok(notes.some((n) => /booth-open\/open-1-x\.f32 has no start time; kept, not added as a take/.test(n)), notes.join('\n'))
  } finally {
    await booth.close()
    fs.rmSync(f.dir, { recursive: true })
  }
})

test('a take already copied into voice/takes before a stop is used again on recovery, not saved twice', { skip, timeout: 60000 }, async () => {
  const f = folder()
  const open = path.join(f.config.paths.output, 'audio', 'booth-open')
  const takes = path.join(f.root, 'voice', 'takes')
  fs.mkdirSync(open, { recursive: true })
  fs.mkdirSync(takes, { recursive: true })
  const raw = path.join(open, 'open-2-y.f32')
  fs.writeFileSync(raw, sine(2, 0.3))
  fs.writeFileSync(`${raw}.json`, JSON.stringify({ offset: 0 }))
  // the copy that landed before the stop: the same conversion the booth makes
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', '48000', '-ac', '1', '-i', raw, '-c:a', 'pcm_s24le', path.join(takes, 'take-001.wav')])
  const booth = await startBooth(f.ctx, { previewFile: f.preview, listenBin: null, guidePython: null, log: () => {}, protect: () => ({ ok: true, line: '' }) })
  try {
    const st = await (await fetch(`${booth.url}state.json`)).json()
    assert.deepEqual(st.segments.map((s) => s.file), ['take-001.wav'])
    assert.deepEqual(fs.readdirSync(takes), ['take-001.wav'])
    assert.ok(!fs.existsSync(raw))
  } finally {
    await booth.close()
    fs.rmSync(f.dir, { recursive: true })
  }
})

// yt voice booth [cut.json] [--port N]   a local page to record the voice against the cut
//
// The cut's preview plays (with NO voice track: yt cut preview --no-voice) while the script scrolls past a reading arrow, one line
// per voiced beat at its time on the timeline. Record from anywhere; each recording is a take, a WAV in voice.booth.takes
// (default voice/takes), streamed to disk while it records, never written over, locked once closed. Per line the owner approves
// or picks a take; reset forgets a line's takes without deleting any audio. The working state is <output>/audio/booth.json; guide
// readings (a local voice model, only to listen to) are draft files in <output>/audio/guides/. yt voice assemble then builds one
// reading from the chosen takes. Words light up as they are said, from macOS's on-device speech recognition (listen/listen.swift).
//
// Listens on 127.0.0.1 only, under a random token path, port 0 (a free one) unless --port. The booth does not refuse while OBS
// records (recording the voice is the owner's own session); making guides does. How-to: docs/how-to/record-the-voice.md.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../core/lib/project.mjs'
import { isRecording } from '../../hooks/lib/context.mjs'
import { protect } from '../rec/lib/protect.mjs'
import { serveFile } from '../roughcut/review.mjs'
import { json, notFound, send, startTokenServer } from '../audio/lib/sfx-server.mjs'
import { boothLines, cutSeconds } from './lib/booth-lines.mjs'
import { boothPage } from './lib/booth-page.mjs'
import { voicelessPreview } from './lib/booth-preview.mjs'
import { boothFile, nextTakeName, readBooth, refreshLines, segmentOf, takesDir, writeBooth } from './lib/booth-state.mjs'
import { ensureListener } from './lib/listener.mjs'
import { assignTakes, voicedSpans, words as wordsOf } from './lib/lines.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const GUIDE_FILE = /^draft-guide-[a-z0-9-]+\.wav$/
const TAKE_FILE = /^seg-\d+\.wav$/
const RATE = 48000

/** The two modules the page imports, read when asked (so an edit shows on reload). */
const asset = (name) => fs.readFileSync(path.join(HERE, 'lib', name))

function decode(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 })
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}`)
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 4))
}

/** The ffmpeg-free part of a line's recognised words: [{ w, s, e }] seconds on the timeline from a take's start offset. */
const onTimeline = (list, offset) => list.map((w) => ({ w: w.w, s: +(offset + (w.s ?? 0)).toFixed(3), e: +(offset + (w.e ?? w.s ?? 0)).toFixed(3) }))

/** Reads the JSON lines a listener or guide process prints. */
function jsonLines(stream, each) {
  let buf = ''
  stream.on('data', (d) => {
    buf += d
    let k
    while ((k = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, k)
      buf = buf.slice(k + 1)
      try {
        each(JSON.parse(line))
      } catch { /* not JSON: ignore */ }
    }
  })
}

/**
 * Starts the booth. ctx: { root, config, cutFile, raw }. Resolves { url, port, token, stateFile, takes, lines, closed, close }.
 * Throws a plain sentence (with the command that fixes it) when the cut has no voice lines or the voiceless preview is missing or
 * stale. opts: port, idleMinutes, previewFile (tests give a ready one), listenBin (a path, or null for no listener; default: built
 * once into the cache), guidePython (a path, or null for no guides), recording, protect, log.
 */
export async function startBooth(ctx, opts = {}) {
  const { root, config, cutFile, raw } = ctx
  const b = config.voice?.booth ?? {}
  const log = opts.log ?? ((l) => console.log(l))
  const recording = opts.recording ?? (() => isRecording(config, root))
  const lock = opts.protect ?? protect
  const previewFile = opts.previewFile ?? voicelessPreview({ root, config, file: cutFile, raw })
  const lines = boothLines(raw, { config })
  if (!lines.length) throw new Error('the cut has no voice lines: no beat has a "voice" to record')
  const seconds = cutSeconds(raw, { config })
  const takes = takesDir(config, root)
  const audio = path.join(config.paths.output, 'audio')
  const stateFile = boothFile(config)
  const openDir = path.join(audio, 'booth-open')
  const debugDir = path.join(audio, 'booth-debug')
  const guideDir = path.join(audio, 'guides')
  fs.mkdirSync(takes, { recursive: true })
  fs.mkdirSync(openDir, { recursive: true })

  // the snapshot of the lines, taken now: a line whose words changed since it was recorded sets its takes aside
  const { state: first, notes } = refreshLines(readBooth(stateFile), lines)
  writeBooth(stateFile, first)
  for (const n of notes) log(`voice booth: ${n}`)

  const pageLines = lines.map((l) => ({ ...l, words: wordsOf(l.text) }))
  const readState = () => readBooth(stateFile)
  const state = () => {
    const s = readState()
    return { ...s, assigned: assignTakes(s.lines, s.segments, s.approved, s.cleared, s.picked) }
  }

  // ---- the listener ----
  const listenBin = 'listenBin' in opts ? opts.listenBin : ensureListener(config, { log })
  const vocab = [...new Set(pageLines.flatMap((l) => l.words.slice(1)).map((w) => w.replace(/[^A-Za-z0-9.]/g, '').replace(/\.$/, '')).filter((w) => /[A-Z]/.test(w) && w.length > 1))]
  const sessions = new Map()
  const clients = new Set()
  let nextId = 1
  const broadcast = (o) => {
    const m = `data: ${JSON.stringify(o)}\n\n`
    for (const c of clients) c.write(m)
  }

  function attachWords(sess) {
    if (!sess.done || !sess.seg) return
    const s = readState()
    const seg = s.segments.find((x) => x.file === sess.seg)
    if (!seg || seg.wordsFrom === 'file') return // the transcription of the saved file is better
    seg.words = onTimeline(sess.finals, seg.offset)
    seg.wordsFrom = 'live'
    writeBooth(stateFile, s)
    broadcast({ type: 'words', file: seg.file })
  }

  // every saved take is transcribed again from its file (whole and unhurried, so more accurate than the live pass)
  function transcribeFile(file) {
    if (!listenBin) return
    const proc = spawn(listenBin, ['--file', path.join(takes, file), '--words', vocab.join(',')], { stdio: ['ignore', 'pipe', 'pipe'] })
    const got = []
    jsonLines(proc.stdout, (r) => { if (r.final) got.push(...r.words) })
    proc.stderr.on('data', () => {})
    proc.on('exit', (code) => {
      const s = readState()
      const seg = s.segments.find((x) => x.file === file)
      if (!seg) return
      seg.words = onTimeline(got, seg.offset)
      seg.wordsFrom = 'file'
      writeBooth(stateFile, s)
      log(`${file}: transcribed, ${got.length} words (exit ${code})`)
      broadcast({ type: 'words', file })
    })
  }

  // the audio each live session got, kept for the last 3 sessions, to look into a session that heard nothing
  function debugFile(id) {
    fs.mkdirSync(debugDir, { recursive: true })
    for (const f of fs.readdirSync(debugDir).filter((f) => f.endsWith('.f32')).sort().slice(0, -2)) fs.rmSync(path.join(debugDir, f))
    return fs.createWriteStream(path.join(debugDir, `listen-${String(id).padStart(4, '0')}.f32`))
  }

  function startListen() {
    if (!listenBin) return null
    const id = nextId++
    const proc = spawn(listenBin, ['--stdin', '--rate', String(RATE), '--words', vocab.join(',')], { stdio: ['pipe', 'pipe', 'pipe'] })
    const sess = { proc, finals: [], seg: null, done: false, last: Date.now(), bytes: 0, results: 0, dbg: debugFile(id) }
    log(`listener ${id}: started`)
    sessions.set(id, sess)
    jsonLines(proc.stdout, (r) => {
      sess.results++
      if (r.final) sess.finals.push(...r.words)
      broadcast({ type: 'heard', id, final: r.final, text: r.text })
    })
    proc.stderr.on('data', (d) => {
      const m = String(d).trim()
      if (m && !/installing/.test(m)) log(m)
    })
    proc.stdin.on('error', () => {})
    proc.on('exit', (code) => {
      log(`listener ${id}: ended (exit ${code}), ${(sess.bytes / (RATE * 4)).toFixed(1)} s of audio in, ${sess.results} results, ${sess.finals.length} final words`)
      sess.done = true
      sess.dbg.end()
      attachWords(sess)
      setTimeout(() => sessions.delete(id), 60000).unref()
    })
    return id
  }

  // ---- takes on disk ----
  // a take streams to disk while it records (seg/start, seg/append, seg/finish), so a reload loses at most the last second; one
  // that stops getting audio (the page was reloaded or closed) is finished on its own after 6 s. The raw stream lives in
  // <output>/audio/booth-open until it is closed; only the finished WAV goes into the takes folder.
  const open = new Map()
  let nextSeg = 1

  function finishSeg(id) {
    const o = open.get(id)
    if (!o) return Promise.resolve(null)
    open.delete(id)
    return new Promise((done) => o.ws.end(() => done(saveRaw(o.raw, o.offset, o.listen))))
  }

  /** A take in the takes folder with exactly this file's bytes, or null. */
  function sameTake(wav) {
    const size = fs.statSync(wav).size
    const digest = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
    let mine = null
    for (const f of fs.existsSync(takes) ? fs.readdirSync(takes) : []) {
      const p = path.join(takes, f)
      if (!fs.statSync(p).isFile() || fs.statSync(p).size !== size) continue
      mine ??= digest(wav)
      if (digest(p) === mine) return f
    }
    return null
  }

  function saveRaw(rawFile, offset, listenId, recovering = false) {
    const meta = `${rawFile}.json`
    const bytes = fs.existsSync(rawFile) ? fs.statSync(rawFile).size : 0
    if (bytes < RATE * 4 * 0.5) { // under half a second
      fs.rmSync(rawFile, { force: true })
      fs.rmSync(meta, { force: true })
      return null
    }
    const tmp = `${rawFile}.wav`
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', rawFile, '-c:a', 'pcm_s24le', tmp])
    if (r.status !== 0) {
      log(`voice booth: could not save ${rawFile}: ${String(r.stderr).trim()}`)
      return null
    }
    // a new file only: numbered after every file in the folder, and copied with no overwrite. A take already saved from
    // this same recording (a stop between the copy and the state write) is used again on recovery, not saved a second time.
    let file
    try {
      file = recovering ? sameTake(tmp) : null
      while (!file) {
        const name = nextTakeName(takes)
        try {
          fs.copyFileSync(tmp, path.join(takes, name), fs.constants.COPYFILE_EXCL)
          file = name
        } catch (e) {
          if (e.code !== 'EEXIST') throw e
        }
      }
    } finally {
      fs.rmSync(tmp, { force: true })
    }
    const dest = path.join(takes, file)
    const x = decode(dest)
    const st = readState()
    if (!st.segments.some((s) => s.file === file)) st.segments.push(segmentOf({ file, offset, dur: x.length / RATE, voiced: voicedSpans(x, RATE, offset) }))
    // a new take of a line means you want it: the line drops an older pick (an approved line keeps its take)
    const took = assignTakes(st.lines, st.segments, st.approved, st.cleared, {})
    for (const l of st.lines) if (took[l.n]?.file === file) delete st.picked[l.slug]
    writeBooth(stateFile, st)
    fs.rmSync(rawFile, { force: true })
    fs.rmSync(meta, { force: true })
    const locked = lock(dest)
    if (!locked.ok) log(`voice booth: ${locked.line}`)
    const sess = sessions.get(listenId)
    if (sess) {
      sess.seg = file
      attachWords(sess)
    }
    transcribeFile(file)
    log(`${file}: saved, ${(x.length / RATE).toFixed(1)} s from ${offset.toFixed(2)} s`)
    return file
  }

  // a take left open by a stopped booth is saved now; older takes without voiced stretches get them
  for (const f of fs.readdirSync(openDir).filter((f) => /^open-.*\.f32$/.test(f))) {
    const rawFile = path.join(openDir, f)
    const meta = `${rawFile}.json`
    let offset = null
    try { offset = JSON.parse(fs.readFileSync(meta, 'utf8')).offset } catch { /* no meta */ }
    if (Number.isFinite(offset)) saveRaw(rawFile, offset, null, true)
    else log(`voice booth: booth-open/${f} has no start time; kept, not added as a take`)
  }
  {
    const s = readState()
    let changed = false
    for (const sg of s.segments) {
      if (sg.voiced || !fs.existsSync(path.join(takes, sg.file))) continue
      sg.voiced = voicedSpans(decode(path.join(takes, sg.file)), RATE, sg.offset)
      changed = true
    }
    if (changed) writeBooth(stateFile, s)
  }

  const sweep = setInterval(() => {
    for (const [id, o] of open) if (Date.now() - o.last > 6000) finishSeg(id)
    // a listener nobody feeds (the page was closed mid-take) is ended after 20 s, and killed if it lingers
    for (const sess of sessions.values()) {
      if (sess.done || Date.now() - sess.last < 20000) continue
      if (!sess.proc.stdin.writableEnded) sess.proc.stdin.end()
      else if (Date.now() - sess.last > 30000) sess.proc.kill()
    }
  }, 2000)
  sweep.unref()

  // ---- guide readings: a local voice model reads each line, only for the owner to hear ----
  const guidePython = 'guidePython' in opts ? opts.guidePython : expandHome(b.guidePython ?? '~/Library/Caches/yt/voice/tts/bin/python')
  const guideOn = !!guidePython && fs.existsSync(guidePython)
  const pronFile = path.resolve(root, expandHome(config.voice?.pronounce ?? 'pronounce.json'))
  const indexFile = path.join(guideDir, 'guides.json')
  const guideIndex = () => (fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : {})
  let guideJob = null
  let guideWordsJob = false

  /** Starts the guide readings. Returns { started, reason? }; refuses while OBS records (a heavy job on the capture machine). */
  function makeGuides(voice) {
    if (!guideOn) return { started: false, reason: 'the guide voice is not installed on this Mac (yt doctor says how)' }
    if (guideJob) return { started: false, reason: 'guide readings are already being made' }
    if (recording()) return { started: false, reason: 'OBS is recording: guide readings are made when it stops' }
    fs.mkdirSync(guideDir, { recursive: true })
    const list = path.join(guideDir, 'lines.json')
    fs.writeFileSync(list, JSON.stringify({ lines }))
    const venv = path.dirname(path.dirname(guidePython))
    const env = { ...process.env, VIRTUAL_ENV: venv, PATH: `${path.dirname(guidePython)}:${process.env.PATH}` }
    const args = ['-I', path.join(HERE, 'py', 'guide.py'), list, guideDir, '--pronounce', pronFile, '--voice', voice ?? b.guideVoice ?? 'am_liam']
    guideJob = spawn(guidePython, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    jsonLines(guideJob.stdout, (m) => broadcast({ type: 'guide', ...m }))
    guideJob.stderr.on('data', () => {})
    guideJob.on('exit', (code) => {
      guideJob = null
      log(`guide readings: done (exit ${code})`)
      broadcast({ type: 'guide', done: true })
      transcribeGuides()
    })
    return { started: true }
  }

  // each guide reading is transcribed like a take, so the words light up in time with the guide voice while it plays
  function transcribeGuides() {
    if (!listenBin || guideWordsJob || recording()) return
    const todo = Object.entries(guideIndex()).filter(([, g]) => !g.words && fs.existsSync(path.join(guideDir, g.file)))
    if (!todo.length) return
    guideWordsJob = true
    const next = () => {
      const item = todo.shift()
      if (!item) {
        guideWordsJob = false
        log('guide readings: words done')
        broadcast({ type: 'guide', words: true })
        return
      }
      const [slug, g] = item
      const proc = spawn(listenBin, ['--file', path.join(guideDir, g.file), '--words', vocab.join(',')], { stdio: ['ignore', 'pipe', 'pipe'] })
      const got = []
      jsonLines(proc.stdout, (r) => { if (r.final) got.push(...r.words) })
      proc.stderr.on('data', () => {})
      proc.on('exit', () => {
        const idx = guideIndex()
        if (idx[slug] && idx[slug].key === g.key && !guideJob) { // the reading is still the one transcribed
          idx[slug].words = got.map((w) => ({ w: w.w, s: +(w.s ?? 0).toFixed(3), e: +(w.e ?? w.s ?? 0).toFixed(3) }))
          fs.writeFileSync(`${indexFile}.part`, JSON.stringify(idx, null, 1))
          fs.renameSync(`${indexFile}.part`, indexFile)
        }
        next()
      })
    }
    next()
  }
  /** The guide index as the page reads it: keyed by the line's number. */
  const guidesByLine = () => {
    const idx = guideIndex()
    return Object.fromEntries(lines.filter((l) => idx[l.slug]).map((l) => [l.n, idx[l.slug]]))
  }

  // ---- the routes ----
  const lineOf = (n) => lines.find((l) => l.n === n)
  const pageState = (res) => json(res, 200, state())
  async function handle(req, res, segs, query) {
    const key = segs.join('/')
    const m = req.method
    if (m === 'GET') {
      if (key === '') return send(res, 200, 'text/html; charset=utf-8', boothPage())
      if (key === 'lines.json') return json(res, 200, { cut: path.basename(cutFile), seconds, runUp: b.runUpSec ?? 2, lines: pageLines })
      if (key === 'state.json') return pageState(res)
      if (key === 'guide.json') return json(res, 200, { on: guideOn, making: !!guideJob, voice: b.guideVoice ?? 'am_liam', lines: guidesByLine() })
      if (key === 'follow.mjs' || key === 'rules.mjs') return send(res, 200, 'text/javascript; charset=utf-8', asset(key === 'follow.mjs' ? 'follow.mjs' : 'booth-rules.mjs'))
      if (key === 'preview.mp4') return serveFile(req, res, previewFile, 'video/mp4')
      if (segs[0] === 'guide' && segs.length === 2) {
        const file = path.join(guideDir, segs[1])
        if (!GUIDE_FILE.test(segs[1]) || !fs.existsSync(file)) return json(res, 404, { error: 'no guide reading' })
        return serveFile(req, res, file, 'audio/wav')
      }
      if (segs[0] === 'take' && segs.length === 2) {
        const file = path.join(takes, segs[1])
        if (!TAKE_FILE.test(segs[1]) || !fs.existsSync(file)) return json(res, 404, { error: 'no such take' })
        return serveFile(req, res, file, 'audio/wav')
      }
      if (key === 'listen/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
        res.write(`data: ${JSON.stringify({ type: 'hello', live: !!listenBin })}\n\n`)
        clients.add(res)
        req.on('close', () => clients.delete(res))
        return
      }
      return notFound(res)
    }
    if (m !== 'POST') return notFound(res)
    if (key === 'guide/make') {
      const v = query.get('voice') ?? ''
      return json(res, 200, makeGuides(/^[a-z]{2}_[a-z]+$/.test(v) ? v : null))
    }
    if (key === 'listen/start') return json(res, 200, { id: startListen() })
    if (key === 'listen/audio' || key === 'listen/stop') {
      const sess = sessions.get(Number(query.get('id')))
      if (!sess) {
        req.resume()
        return json(res, 404, { error: 'no such listener' })
      }
      if (key === 'listen/stop') {
        sess.proc.stdin.end()
        return json(res, 200, { ok: true })
      }
      req.on('data', (c) => {
        sess.last = Date.now()
        sess.bytes += c.length
        sess.dbg.write(c)
        if (!sess.proc.stdin.destroyed) sess.proc.stdin.write(c)
      })
      req.on('end', () => json(res, 200, { ok: true }))
      return
    }
    if (key === 'seg/start') {
      const offset = Number(query.get('offset'))
      if (!Number.isFinite(offset) || offset < 0) return json(res, 400, { error: 'offset must be seconds on the timeline' })
      const id = nextSeg++
      const rawFile = path.join(openDir, `open-${Date.now()}-${id}.f32`)
      fs.writeFileSync(`${rawFile}.json`, JSON.stringify({ offset }))
      open.set(id, { raw: rawFile, offset, listen: Number(query.get('listen')) || null, last: Date.now(), ws: fs.createWriteStream(rawFile) })
      return json(res, 200, { id })
    }
    if (key === 'seg/append') {
      const o = open.get(Number(query.get('id')))
      if (!o) {
        req.resume()
        return json(res, 404, { error: 'no open take' })
      }
      req.on('data', (c) => {
        o.ws.write(c)
        o.last = Date.now()
      })
      req.on('end', () => json(res, 200, { ok: true }))
      return
    }
    if (key === 'seg/finish') {
      await finishSeg(Number(query.get('id')))
      return pageState(res)
    }
    if (key === 'pick') {
      const n = Number(query.get('n'))
      const file = path.basename(query.get('file') ?? '')
      const st = readState()
      const line = lineOf(n)
      if (!line) return json(res, 400, { error: 'unknown line' })
      // only a take from the takes list: a guide reading is never a take
      if (!TAKE_FILE.test(file) || !st.segments.some((x) => x.file === file)) return json(res, 404, { error: 'no such take' })
      st.picked[line.slug] = file
      writeBooth(stateFile, st)
      return pageState(res)
    }
    if (key === 'approve' || key === 'unapprove') {
      const n = Number(query.get('n'))
      const line = lineOf(n)
      if (!line) return json(res, 400, { error: 'unknown line' })
      const st = readState()
      if (key === 'unapprove') delete st.approved[line.slug]
      else {
        const took = assignTakes(st.lines, st.segments, st.approved, st.cleared, st.picked)[n]
        if (!took) return json(res, 400, { error: 'that line has no take yet' })
        st.approved[line.slug] = took.file
      }
      writeBooth(stateFile, st)
      return pageState(res)
    }
    // reset: a line forgets its takes and approval; reset-all starts a fresh list. No recording is deleted, and the old list is
    // kept as booth.<time>.json next to booth.json.
    if (key === 'reset') {
      const line = lineOf(Number(query.get('n')))
      if (!line) return json(res, 400, { error: 'unknown line' })
      const st = readState()
      delete st.approved[line.slug]
      delete st.picked[line.slug]
      st.cleared[line.slug] = st.segments.length
      writeBooth(stateFile, st)
      return pageState(res)
    }
    if (key === 'reset-all') {
      const st = readState()
      fs.copyFileSync(stateFile, path.join(audio, `booth.${new Date().toISOString().replace(/[:.]/g, '-')}.json`))
      writeBooth(stateFile, { ...st, segments: [], approved: {}, picked: {}, cleared: {} })
      return pageState(res)
    }
    return notFound(res)
  }

  const server = await startTokenServer({ port: opts.port ?? b.port ?? 0, idleMinutes: opts.idleMinutes ?? b.idleMinutes ?? 240, handle })

  // guide readings for lines that have none yet (or whose text changed) are made in the background, unless OBS records
  if (guideOn && opts.autoGuides !== false) {
    if (recording()) log('voice booth: OBS is recording, so guide readings wait (press Make guides after it stops)')
    else makeGuides(null)
  }

  let closing = null
  const close = () => {
    closing ??= (async () => {
      clearInterval(sweep)
      for (const id of [...open.keys()]) await finishSeg(id)
      for (const sess of sessions.values()) sess.proc.kill()
      guideJob?.kill()
      for (const c of clients) c.end()
      await server.close()
    })()
    return closing
  }
  server.closed.then(() => close())
  return { ...server, close, stateFile, takes, lines, previewFile, listenOn: !!listenBin, guideOn, finishOpen: async () => { for (const id of [...open.keys()]) await finishSeg(id) } }
}

/** The command: starts the booth, prints the link, and runs until Ctrl-C or the idle stop. Throws a plain message on a refusal. */
export async function runBooth(ctx, { port } = {}) {
  const r = await startBooth(ctx, { port })
  console.log(`yt voice booth: ${r.lines.length} lines, live word follow ${r.listenOn ? 'on' : 'off'}, guide voice ${r.guideOn ? 'on' : 'off'}`)
  console.log(`open this in the browser on this Mac (Ctrl-C stops it):\n  ${r.url}`)
  console.log(`Takes go to ${r.takes}; the state is ${r.stateFile}. Then: yt voice assemble.`)
  let onInt
  const interrupted = new Promise((resolve) => {
    onInt = resolve
    process.once('SIGINT', onInt)
    process.once('SIGTERM', onInt)
  })
  await Promise.race([r.closed, interrupted])
  process.removeListener('SIGINT', onInt)
  await r.close()
}

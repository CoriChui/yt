// The take safety shared by the booth and free take. A take streams to disk while it records (start, append, finish), so a reload
// loses at most the last second; one that stops getting audio is finished by sweep() after 6 s. The raw stream lives in openDir
// until it is closed; only the finished WAV goes into the takes folder, as a new file (numbered after every file there, copied
// with no overwrite) and locked once closed. A take left open by a stopped process is saved by recoverOpen(). Nothing here ever
// deletes or overwrites a take.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { nextTakeName } from './booth-state.mjs'

export const RATE = 48000

/** A WAV (any file ffmpeg reads) as mono 48 kHz float samples. */
export function decode(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 })
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}`)
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 4))
}

/**
 * opts: takes, openDir (folders), lock (file -> { ok, line }), log, onSaved(info) (runs after the take is in the takes folder and
 * before its raw stream is removed: write the state there), onLocked(info) (after the lock). info: { file, dest, offset, listen,
 * samples, dur, recovering }.
 */
export function createTakeRecorder({ takes, openDir, lock, log = () => {}, onSaved = () => {}, onLocked = () => {} }) {
  fs.mkdirSync(takes, { recursive: true })
  fs.mkdirSync(openDir, { recursive: true })
  const open = new Map()
  let nextSeg = 1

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

  function saveRaw(rawFile, offset, listen, recovering = false) {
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
      log(`could not save ${rawFile}: ${String(r.stderr).trim()}`)
      return null
    }
    // a take already saved from this same recording (a stop between the copy and the state write) is used again on recovery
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
    const samples = decode(dest)
    const info = { file, dest, offset, listen, samples, dur: samples.length / RATE, recovering }
    onSaved(info)
    fs.rmSync(rawFile, { force: true })
    fs.rmSync(meta, { force: true })
    const locked = lock(dest)
    if (!locked.ok) log(locked.line)
    onLocked(info)
    return file
  }

  function finish(id) {
    const o = open.get(id)
    if (!o) return Promise.resolve(null)
    open.delete(id)
    return new Promise((done) => o.ws.end(() => done(saveRaw(o.raw, o.offset, o.listen))))
  }

  return {
    /** Opens a take at this offset (seconds on the picture's clock). Returns its id. */
    start(offset, listen = null) {
      const id = nextSeg++
      const rawFile = path.join(openDir, `open-${Date.now()}-${id}.f32`)
      fs.writeFileSync(`${rawFile}.json`, JSON.stringify({ offset }))
      open.set(id, { raw: rawFile, offset, listen: listen || null, last: Date.now(), ws: fs.createWriteStream(rawFile) })
      return id
    },
    has: (id) => open.has(id),
    /** Adds a chunk of 48 kHz mono float samples (bytes). */
    append(id, chunk) {
      const o = open.get(id)
      if (!o) return false
      o.ws.write(chunk)
      o.last = Date.now()
      return true
    },
    finish,
    finishAll: async () => { for (const id of [...open.keys()]) await finish(id) },
    /** Finishes every take that stopped getting audio. */
    sweep() {
      for (const [id, o] of open) if (Date.now() - o.last > 6000) finish(id)
    },
    /** Saves the takes a stopped process left open. */
    recoverOpen() {
      for (const f of fs.readdirSync(openDir).filter((f) => /^open-.*\.f32$/.test(f))) {
        const rawFile = path.join(openDir, f)
        let offset = null
        try { offset = JSON.parse(fs.readFileSync(`${rawFile}.json`, 'utf8')).offset } catch { /* no meta */ }
        if (Number.isFinite(offset)) saveRaw(rawFile, offset, null, true)
        else log(`booth-open/${f} has no start time; kept, not added as a take`)
      }
    },
  }
}

// yt voice free: the owner talks over the finished picture, the take is trimmed with their yes, the picture follows the voice.
//   yt voice free record <picture.mp4> [--port N]   a local page: the planned first line and the picture; R records, nothing scrolls
//   yt voice free trims [--takes a.wav,b.wav]        transcribe the takes and propose trims (nothing is cut)
//   yt voice free approve <ids|all> | reject <ids>   the owner's answer per trim (1,3,5-7)
//   yt voice free build [--takes ...]                the trimmed voice, its word times and the picture map
//   yt voice free retime [--hook-beats N] [--apply]  move cut.json to the trimmed voice: proposes; --apply writes (owner's yes)
//   yt voice free status                             where the video is and what is left
// Files: <output>/audio/free/{free,transcript,trims}.json; <output>/audio/voice-free.{wav,words.json,txt,map.json}. Takes go to
// voice.booth.takes (the booth's folder), recorded by the booth's own take recorder. Docs: docs/how-to/talk-over-the-picture.md.
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'

import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { isRecording } from '../../hooks/lib/context.mjs'
import { protect } from '../rec/lib/protect.mjs'
import { writeSource } from '../audio/lib/source.mjs'
import { serveFile } from '../roughcut/review.mjs'
import { json, notFound, send, startTokenServer } from '../audio/lib/sfx-server.mjs'
import { writeWav } from './lib/assemble.mjs'
import { fmtTimeline } from '../roughcut/lib/timeline.mjs'
import { readCut } from '../roughcut/lib/cut.mjs'
import { isFree, readFreeMap } from '../core/lib/free-voice.mjs'
import { buildFree } from './lib/free-build.mjs'
import { applyEdits, planRetime } from './lib/free-retime.mjs'
import { freePage } from './lib/free-page.mjs'
import { carryAnswers, numberTrims, proposeTrims } from './lib/free-trim.mjs'
import { whisperTranscriber } from './lib/free-transcribe.mjs'
import { RATE, createTakeRecorder, decode } from './lib/take-recorder.mjs'

export const freeDir = (config) => path.join(config.paths.output, 'audio', 'free')
const takesDir = (config, root) => path.resolve(root, expandHome(config.voice?.booth?.takes ?? 'voice/takes'))
const audioOut = (config) => path.join(config.paths.output, 'audio')

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw new Error(`could not read ${file}: ${e.message}`)
  }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(data, null, 1)}\n`)
  fs.renameSync(`${file}.part`, file)
}

/** The recording state: { version, picture: { file, name } | null, takes: [{ file, offset, dur, at }] }, or null before any. */
export const readFree = (config) => readJson(path.join(freeDir(config), 'free.json'))
export const writeFree = (config, state) => writeJson(path.join(freeDir(config), 'free.json'), state)

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

/** Which takes a step works on: the names given (each must exist in the state), else every take, in the order recorded. */
function chosenTakes(state, names) {
  const all = state?.takes ?? []
  if (!all.length) throw new Error('no takes yet: record some with yt voice free record <picture.mp4>')
  if (!names) return all
  const out = names.map((n) => all.find((t) => t.file === n) ?? (() => { throw new Error(`no take ${n} in ${path.join('free.json')}; the takes are ${all.map((t) => t.file).join(', ')}`) })())
  return out
}

/** One line per trim, for the terminal. */
export function formatTrims(trims) {
  if (!trims.length) return 'no trims proposed'
  return trims.map((t) => {
    const mark = t.status === 'approved' ? 'yes' : t.status === 'rejected' ? 'no ' : '?  '
    const what = t.text ? `"${t.text}"` : 'silence'
    return `${String(t.id).padStart(3)}  ${mark}  ${t.kind.padEnd(11)} ${t.take} ${t.start.toFixed(2)}-${t.end.toFixed(2)} s (${(t.end - t.start).toFixed(2)} s)  ${what}  ${t.why}`
  }).join('\n')
}

/** Transcribes the takes not heard yet (kept in transcript.json) and proposes trims. Cuts nothing. Returns { trims, takes }. */
export function trimsStep({ root, config }, { transcribe = null, takes: names = null, recording = () => isRecording(config, root), log = (l) => console.log(l) } = {}) {
  if (recording()) throw new Error('OBS is recording: wait for it to stop (the transcription is a heavy job)')
  const state = readFree(config)
  const chosen = chosenTakes(state, names)
  const dir = freeDir(config)
  const tfile = path.join(dir, 'transcript.json')
  const transcript = readJson(tfile) ?? { version: 1, takes: {} }
  const hear = transcribe ?? whisperTranscriber({ config, root })
  const f = config.voice?.free ?? {}
  let fresh = []
  for (const t of chosen) {
    if (!transcript.takes[t.file]) {
      log(`${t.file}: transcribing`)
      transcript.takes[t.file] = { words: hear(path.join(takesDir(config, root), t.file)), sec: t.dur }
      writeJson(tfile, transcript)
    }
    const heard = transcript.takes[t.file]
    fresh = fresh.concat(proposeTrims(heard.words, { take: t.file, takeSec: heard.sec ?? t.dur, ...(f.deadAirSec != null ? { deadAirSec: f.deadAirSec } : {}), ...(f.keepGapSec != null ? { keepGapSec: f.keepGapSec } : {}) }))
  }
  const old = readJson(path.join(dir, 'trims.json'))
  const trims = numberTrims(carryAnswers(fresh, old?.trims))
  writeJson(path.join(dir, 'trims.json'), { version: 1, takes: chosen.map((t) => t.file), trims })
  return { trims, takes: chosen.map((t) => t.file) }
}

/** Sets the owner's answer on trims by id. Throws on an id that is not in the list. */
export function answerTrims({ config }, ids, status) {
  const file = path.join(freeDir(config), 'trims.json')
  const doc = readJson(file)
  if (!doc) throw new Error('no trims yet: run yt voice free trims first')
  const all = ids === 'all'
  for (const id of all ? [] : ids) if (!doc.trims.some((t) => t.id === id)) throw new Error(`no trim ${id}; the ids are 1 to ${doc.trims.length}`)
  for (const t of doc.trims) if (all || ids.includes(t.id)) t.status = status
  writeJson(file, doc)
  return doc.trims
}

/** "1,3,5-7" or "all" into ids. Throws on anything else. */
export function parseIds(args) {
  if (args.length === 1 && args[0] === 'all') return 'all'
  const ids = []
  for (const a of args.join(',').split(',').filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(a)
    if (!m) throw new Error(`"${a}" is not a trim id; use numbers like 1,3,5-7 or all`)
    for (let i = Number(m[1]); i <= Number(m[2] ?? m[1]); i++) ids.push(i)
  }
  if (!ids.length) throw new Error('give trim ids like 1,3,5-7, or all')
  return ids
}

/** Writes the trimmed voice, its words, transcript and map. Refuses while a trim is not answered. */
export function buildStep({ root, config }, { takes: names = null } = {}) {
  const dir = freeDir(config)
  const doc = readJson(path.join(dir, 'trims.json'))
  const transcript = readJson(path.join(dir, 'transcript.json'))
  if (!doc || !transcript) throw new Error('no trims yet: run yt voice free trims first')
  const state = readFree(config)
  const chosen = names ? chosenTakes(state, names) : chosenTakes(state, doc.takes)
  if (names && chosen.map((t) => t.file).join() !== doc.takes.join()) throw new Error('these are not the takes the trims were proposed for: run yt voice free trims --takes ... again')
  const open = doc.trims.filter((t) => t.status === 'proposed')
  if (open.length) throw new Error(`${plural(open.length, 'trim')} not answered yet (${open.map((t) => t.id).join(', ')}): yt voice free approve <ids|all> or reject <ids>`)
  const takes = chosen.map((t) => ({ file: t.file, offset: t.offset, samples: decode(path.join(takesDir(config, root), t.file)), words: transcript.takes[t.file]?.words ?? [] }))
  const f = config.voice?.free ?? {}
  const out = buildFree(takes, doc.trims, { fadeSec: f.fadeSec ?? 0.006, gapSec: f.phraseGapSec ?? 0.6, maxWords: f.phraseMaxWords ?? 25 })
  const audio = audioOut(config)
  fs.mkdirSync(audio, { recursive: true })
  const wav = path.join(audio, 'voice-free.wav')
  const wordsFile = path.join(audio, 'voice-free.words.json')
  writeWav(wav, out.samples)
  writeJson(wordsFile, out.words)
  writeSource(wordsFile, wav)
  fs.writeFileSync(path.join(audio, 'voice-free.txt'), `${out.words.map((w) => w.word).join(' ')}\n`)
  const approved = doc.trims.filter((t) => t.status === 'approved')
  writeJson(path.join(audio, 'voice-free.map.json'), { version: 1, mode: 'free', picture: state.picture?.name ?? null, voice: 'voice-free.wav', sec: out.sec, takes: out.takes, trims: approved.map((t) => t.id), phrases: out.phrases })
  return { ...out, wav, wordsFile, approved: approved.length, rejected: doc.trims.length - approved.length }
}

/** Where the video is: recorded, trims proposed, answered, built. */
export function statusText({ config }) {
  const state = readFree(config)
  if (!state?.takes?.length) return 'free take: no takes yet. Next: yt voice free record <picture.mp4>'
  const doc = readJson(path.join(freeDir(config), 'trims.json'))
  const lines = [`free take: ${plural(state.takes.length, 'take')} recorded over ${state.picture?.name ?? 'a picture'}`]
  if (!doc) return `${lines[0]}. Next: yt voice free trims`
  const by = (s) => doc.trims.filter((t) => t.status === s).length
  lines.push(`${plural(doc.trims.length, 'trim')}: ${by('approved')} approved, ${by('rejected')} rejected, ${by('proposed')} proposed`)
  const built = fs.existsSync(path.join(audioOut(config), 'voice-free.map.json'))
  lines.push(by('proposed') ? 'Next: yt voice free approve <ids|all> or reject <ids>' : built ? 'Built: voice-free.wav and voice-free.map.json are in the audio folder' : 'Next: yt voice free build')
  return lines.join('\n')
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const retimeFile = (config) => path.join(audioOut(config), 'voice-free.retime.json')
const fmtRow = (b) => {
  const move = `${fmtTimeline(b.oldStart)} to ${fmtTimeline(b.newStart)}`
  const lenOld = (b.oldEnd - b.oldStart).toFixed(1)
  const lenNew = (b.newEnd - b.newStart).toFixed(1)
  return `beat ${b.n}${b.label ? ` "${b.label}"` : ''}  starts ${move}  length ${lenOld} to ${lenNew} s  ${b.status}`
}

/**
 * Moves cut.json to the trimmed voice. Without apply it only proposes: it prints what would change per beat (timeline times) and
 * writes <output>/audio/voice-free.retime.json. With apply it writes cut.json from that saved proposal and keeps the old file as
 * cut.json.bak-<time>. Refuses outside free mode, with no map, when the map is older than the approved trims, when cut.json or the
 * map changed since the proposal, and once the map was applied. Returns { text, plan, applied }.
 */
export function retimeStep({ root, config }, { apply = false, hookBeats = null } = {}) {
  if (!isFree(config)) throw new Error('this video is not in free-take mode (voice.mode "free" in video.json): retime moves the cut to a trimmed free take')
  const audio = audioOut(config)
  const mapFile = path.join(audio, 'voice-free.map.json')
  const map = readFreeMap(config)
  if (!map) throw new Error(`no voice-free.map.json in ${audio}: run yt voice free build first`)
  const dir = freeDir(config)
  const trimsFile = path.join(dir, 'trims.json')
  const doc = readJson(trimsFile)
  if (!doc) throw new Error('no trims.json: run yt voice free trims, then approve and build')
  const approved = doc.trims.filter((t) => t.status === 'approved')
  const mapIds = (map.trims ?? []).join(',')
  const stale = fs.statSync(trimsFile).mtimeMs > fs.statSync(mapFile).mtimeMs + 1 || approved.map((t) => t.id).join(',') !== mapIds
  if (stale) throw new Error('voice-free.map.json is older than the approved trims (they changed after the build): run yt voice free build again')
  const cutFile = path.join(root, 'cut.json')
  if (!fs.existsSync(cutFile)) throw new Error(`no cut.json in ${root}`)
  const cutHash = sha(cutFile)
  const mapHash = sha(mapFile)
  const out = retimeFile(config)
  const saved = readJson(out)
  const moved = () => new Error(`this map was already moved onto cut.json (${saved.applied.at}, backup ${saved.applied.backup}). Its picture times belong to the cut the picture was made from: make the picture from the new cut, record again and build a new map`)
  if (saved?.applied && saved.mapHash === mapHash) throw moved()
  const text = fs.readFileSync(cutFile, 'utf8')
  const raw = JSON.parse(text)
  if (apply) {
    if (!saved || saved.mapHash !== mapHash) throw new Error('no proposal for this map: run yt voice free retime first, it prints what would change')
    if (saved.cutHash !== cutHash) throw new Error('cut.json changed since the proposal: run yt voice free retime again and read it before applying')
    const next = applyEdits(raw, saved.edits, saved.cues ?? [])
    readCut(next, { config, root })
    let backup = `${cutFile}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`
    for (let n = 2; fs.existsSync(backup); n++) backup = `${cutFile}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}-${n}`
    fs.copyFileSync(cutFile, backup)
    const indent = /^\n?([ \t]+)"/m.exec(text)?.[1] ?? '  '
    fs.writeFileSync(`${cutFile}.part`, `${JSON.stringify(next, null, indent)}\n`)
    fs.renameSync(`${cutFile}.part`, cutFile)
    saved.applied = { at: new Date().toISOString(), backup: path.basename(backup), cutHash: sha(cutFile) }
    writeJson(out, saved)
    return { text: `${saved.beats.map(fmtRow).join('\n')}\n\nwrote ${cutFile} (${saved.edits.length} beat lengths changed, ${(saved.cues ?? []).filter((c) => c.newAt !== c.oldAt).length} sound cues moved); the old one is ${backup}.\nNext: yt build, then open the new timeline in Resolve.`, plan: saved, applied: true }
  }
  const fps = raw.fps ?? config.timeline?.fps ?? 60
  const hookEnd = (raw.beats ?? []).findIndex((b) => b?.hookEnd === true)
  const hook = hookBeats ?? (hookEnd >= 0 ? hookEnd + 1 : 0)
  const free = readFree(config)
  const offsets = Object.fromEntries((free?.takes ?? []).map((t) => [t.file, t.offset]))
  const trims = approved.filter((t) => t.take in offsets).map((t) => ({ id: t.id, start: offsets[t.take] + t.start, end: offsets[t.take] + t.end }))
  const plan = planRetime({ raw, fps, map, trims, hookBeats: hook })
  writeJson(out, { version: 1, createdAt: new Date().toISOString(), cutHash, mapHash, fps, hookBeats: hook, edits: plan.edits, cues: plan.cues, beats: plan.beats, problems: plan.problems, notes: plan.notes })
  const lines = plan.beats.map(fmtRow)
  if (!hook) lines.push('', 'no beat is marked hookEnd, so no hook is kept: pass --hook-beats N to keep the first N beats')
  if (plan.problems.length) lines.push('', 'problems (kept as they are, not guessed):', ...plan.problems.map((p) => `  ${p}`))
  if (plan.notes.length) lines.push('', 'notes:', ...plan.notes.map((p) => `  ${p}`))
  lines.push('', `${plan.edits.length} beat lengths would change; the cut would run ${plan.total.toFixed(1)} s. Proposal saved to ${out}. cut.json is unchanged.`, 'Show this to the owner. On their yes: yt voice free retime --apply')
  return { text: lines.join('\n'), plan, applied: false }
}

// ---- the recording page ----

/**
 * Starts the recording page. ctx: { root, config, cutFile?, raw? }. picture: the no-voice mp4. Resolves the token server plus
 * { takes, stateFile, close }. opts: port, idleMinutes, protect (a lock function, tests give a fake one), log.
 */
export async function startFreeRecord(ctx, picture, opts = {}) {
  const { root, config } = ctx
  const pic = path.resolve(picture)
  if (!fs.existsSync(pic)) throw new Error(`no picture at ${pic}`)
  const log = opts.log ?? ((l) => console.log(l))
  const takes = takesDir(config, root)
  const dir = freeDir(config)
  const firstLine = String(ctx.raw?.beats?.[0]?.voice ?? '').replace(/\s+/g, ' ').trim()
  const prior = readFree(config) ?? { version: 1, picture: null, takes: [] }
  const state = { ...prior, picture: { file: pic, name: path.basename(pic) } }
  writeFree(config, state)
  const recorder = createTakeRecorder({
    takes,
    openDir: path.join(dir, 'open'),
    lock: opts.protect ?? protect,
    log: (l) => log(`voice free: ${l}`),
    onSaved({ file, offset, dur }) {
      const st = readFree(config)
      if (!st.takes.some((t) => t.file === file)) st.takes.push({ file, offset: +offset.toFixed(3), dur: +dur.toFixed(3), at: new Date().toISOString() })
      writeFree(config, st)
      log(`${file}: saved, ${dur.toFixed(1)} s from picture second ${offset.toFixed(2)}`)
    },
  })
  recorder.recoverOpen()
  const sweep = setInterval(() => recorder.sweep(), 2000)
  sweep.unref()
  const handle = async (req, res, segs, query) => {
    const key = segs.join('/')
    if (req.method === 'GET') {
      if (key === '') return send(res, 200, 'text/html; charset=utf-8', freePage())
      if (key === 'info.json') return json(res, 200, { firstLine, picture: state.picture.name, takes: readFree(config).takes, rate: RATE })
      if (key === 'picture.mp4') return serveFile(req, res, pic, 'video/mp4')
      if (segs[0] === 'take' && segs.length === 2 && /^seg-\d+\.wav$/.test(segs[1]) && fs.existsSync(path.join(takes, segs[1]))) return serveFile(req, res, path.join(takes, segs[1]), 'audio/wav')
      return notFound(res)
    }
    if (req.method !== 'POST') return notFound(res)
    if (key === 'seg/start') {
      const offset = Number(query.get('offset'))
      if (!Number.isFinite(offset) || offset < 0) return json(res, 400, { error: 'offset must be seconds on the picture' })
      return json(res, 200, { id: recorder.start(offset) })
    }
    if (key === 'seg/append') {
      const id = Number(query.get('id'))
      if (!recorder.has(id)) {
        req.resume()
        return json(res, 404, { error: 'no open take' })
      }
      req.on('data', (c) => recorder.append(id, c))
      req.on('end', () => json(res, 200, { ok: true }))
      return
    }
    if (key === 'seg/finish') {
      await recorder.finish(Number(query.get('id')))
      return json(res, 200, { takes: readFree(config).takes })
    }
    return notFound(res)
  }
  const server = await startTokenServer({ port: opts.port ?? config.voice?.booth?.port ?? 0, idleMinutes: opts.idleMinutes ?? config.voice?.booth?.idleMinutes ?? 240, handle })
  let closing = null
  const close = () => {
    closing ??= (async () => {
      clearInterval(sweep)
      await recorder.finishAll()
      await server.close()
    })()
    return closing
  }
  server.closed.then(() => close())
  return { ...server, close, takes, stateFile: path.join(dir, 'free.json') }
}

// ---- the command ----

const fail = (msg) => {
  console.error(`yt voice free: ${msg}`)
  process.exit(1)
}
const USAGE = 'usage: yt voice free record <picture.mp4> [--port N] | trims [--takes a.wav,b.wav] | approve <ids|all> | reject <ids> | build [--takes ...] | retime [--hook-beats N] [--apply] | status'

export async function runFree(argv) {
  const [sub, ...rest] = argv
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt voice free')
  const ctx = { root, config }
  const opt = (name) => {
    const i = rest.indexOf(name)
    return i >= 0 ? rest[i + 1] : undefined
  }
  const names = opt('--takes') ? opt('--takes').split(',').filter(Boolean) : null
  try {
    if (sub === 'record') {
      const pos = rest.filter((a, i) => !a.startsWith('--') && rest[i - 1] !== '--port')
      if (pos.length !== 1) fail(USAGE)
      const port = opt('--port') === undefined ? undefined : Number(opt('--port'))
      if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) fail('--port needs a port number (0 picks a free one)')
      const cutFile = path.join(root, 'cut.json')
      const raw = fs.existsSync(cutFile) ? JSON.parse(fs.readFileSync(cutFile, 'utf8')) : null
      const r = await startFreeRecord({ root, config, raw }, pos[0], { port })
      console.log('yt voice free record: the picture plays, you talk. R records from the playhead, Space plays and stops, J goes back 5 s.')
      console.log(`open this in the browser on this Mac (Ctrl-C stops it):\n  ${r.url}`)
      console.log(`Takes go to ${r.takes}; the state is ${r.stateFile}. Then: yt voice free trims.`)
      let onInt
      const interrupted = new Promise((resolve) => {
        onInt = resolve
        process.once('SIGINT', onInt)
        process.once('SIGTERM', onInt)
      })
      await Promise.race([r.closed, interrupted])
      process.removeListener('SIGINT', onInt)
      await r.close()
    } else if (sub === 'trims') {
      const { trims, takes } = trimsStep(ctx, { takes: names })
      console.log(formatTrims(trims))
      const cut = trims.reduce((a, t) => a + (t.end - t.start), 0)
      console.log(`\n${plural(trims.length, 'trim')} proposed on ${plural(takes.length, 'take')}, ${cut.toFixed(1)} s in all. Nothing is cut. Answer with yt voice free approve <ids|all> / reject <ids>, then yt voice free build.`)
    } else if (sub === 'approve' || sub === 'reject') {
      const trims = answerTrims(ctx, parseIds(rest), sub === 'approve' ? 'approved' : 'rejected')
      console.log(formatTrims(trims))
      const open = trims.filter((t) => t.status === 'proposed').length
      console.log(open ? `\n${plural(open, 'trim')} still not answered.` : '\nEvery trim is answered. Next: yt voice free build')
    } else if (sub === 'build') {
      if (isRecording(config, root)) fail('OBS is recording: wait for it to stop')
      const r = buildStep(ctx, { takes: names })
      console.log(`wrote ${r.wav}: ${r.sec.toFixed(1)} s, ${plural(r.words.length, 'word')}, ${plural(r.phrases.length, 'phrase')}, ${r.approved} trims cut, ${r.rejected} kept`)
      console.log(`words: ${r.wordsFile}`)
      console.log(`picture map: ${path.join(audioOut(config), 'voice-free.map.json')} (each phrase with its voice time and the picture second it was said at)`)
    } else if (sub === 'retime') {
      const hb = opt('--hook-beats')
      if (hb !== undefined && !/^\d+$/.test(hb)) fail('--hook-beats needs a number of beats')
      console.log(retimeStep(ctx, { apply: rest.includes('--apply'), hookBeats: hb === undefined ? null : Number(hb) }).text)
    } else if (sub === 'status') {
      console.log(statusText(ctx))
    } else fail(USAGE)
  } catch (e) {
    fail(e.message)
  }
}

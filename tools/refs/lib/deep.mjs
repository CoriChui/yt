// Wave 2 of yt refs: yt rea on the top references, in the background, then deep.json per video.
//
//   deepAsk      the one-line ask ("Deep-read 5 of the references now? ...")
//   deepStart    refuses while OBS records or under the minimum, then starts itself detached (--run) with a log
//   deepWait     --wait: the same checks, then deepRun in the foreground, every line on stdout and in the log
//   deepRun      the read: one heavy slot for the batch (two videos at once when a second is free), one child per id
//                (--run-one, deepRunOne: yt rea build), recording checked before each; ends with the reader briefs
//   deepCollect  deep.json per id: shot stats, beats when checked, grade, sound changes; lists the videos still to read
//
// Everything that spawns, takes a slot or reads the machine goes through deps, so a test never needs either. deep.json
// goes in the library (<output base>/_study/<id>/refs/), never in a video folder.
import { spawn as nodeSpawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { isRecording as realIsRecording } from '../../../hooks/lib/context.mjs'
import { acquireHeavySlot, tryExtraHeavySlot } from '../../core/lib/heavy-lock.mjs'
import { build as realBuild, reaConfig } from '../../rea/lib/rea.mjs'
import { realTools } from './image.mjs'
import { libraryDir, libraryRoot, refsConfig, sharedDir, studyDir } from './paths.mjs'
import { loadRubric, readRecord, writeRecord } from './records.mjs'
import { quantile } from './stats.mjs'

const REFS_MJS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'refs.mjs')
const ID = /^[A-Za-z0-9_-]{11}$/
// ffmpeg's tile filter in yt rea (sheets.mjs makeSheets): margin and padding of 4 px
const MARGIN = 4
const PAD = 4
const r2 = (n) => Math.round(n * 100) / 100
const r3 = (n) => Math.round(n * 1000) / 1000
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const MUSIC_WHY = 'needs a music detector; not measured yet'

/** The proven rows by multiple, biggest first, as [{id, multiple}]. */
function ranked(set) {
  return [...(set?.proven ?? [])].filter((r) => r?.id).sort((a, b) => (b.multiple ?? 0) - (a.multiple ?? 0)).map((r) => ({ id: r.id, multiple: r.multiple ?? null }))
}

/** "Deep-read 5 of the references now? (top 5 by multiple: <id> <multiple>x, ...)" */
export function deepAsk(set, cfg) {
  const d = cfg?.deep ?? refsConfig(null).deep
  const rows = ranked(set)
  if (rows.length < d.min) return `Deep-read needs at least ${d.min} references; the set has ${rows.length}.`
  const top = rows.slice(0, d.n)
  return `Deep-read ${top.length} of the references now? (top ${top.length} by multiple: ${top.map((r) => `${r.id} ${r.multiple ?? '?'}x`).join(', ')})`
}

/** Which ids to deep-read: --ids when given (each must be in the set), else the top n by multiple. */
export function pickDeepIds(set, cfg, { n, ids } = {}) {
  const d = cfg.deep
  const rows = ranked(set)
  let picked
  if (ids?.length) {
    const known = new Set(rows.map((r) => r.id))
    for (const id of ids) if (!known.has(id)) throw new Error(`yt refs deep: ${id} is not a proven reference in set.json`)
    picked = [...new Set(ids)]
  } else {
    const want = n ?? d.n
    if (want < d.min) throw new Error(`yt refs deep: --n ${want} is too few; deep-read at least ${d.min} references (fewer than ${d.min} is no pattern)`)
    picked = rows.slice(0, want).map((r) => r.id)
  }
  if (picked.length < d.min) throw new Error(`yt refs deep: ${picked.length} references to read; at least ${d.min} are needed`)
  return picked
}

const stamp = (ms) => new Date(ms).toISOString().replace(/[:.]/g, '-').replace(/-\d{3}Z$/, 'Z')
const logName = (config, now) => {
  const dir = sharedDir(config)
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, `deep-${stamp(now ?? Date.now())}.log`)
}
// the heavy limit is two jobs across every session: two videos at once at most, the second only in a free slot
const PARALLEL = 2
const POLL_MS = 30000

/** The checks both modes make before anything starts: not while OBS records, a set, ids to read. Returns the ids. */
function prepare({ root, out, config, flags = {}, deps = {} }) {
  const cfg = refsConfig(config)
  const rec = deps.isRecording ?? realIsRecording
  if (rec(config, root)) throw new Error('yt refs deep: OBS is recording; deep reads wait until it stops (study and rea refuse while recording)')
  const set = readRecord(path.join(studyDir({ root, out }), 'set.json'), { kind: 'set' })
  if (!set) throw new Error('yt refs deep: no set.json; run yt refs find until it picks the set')
  return pickDeepIds(set, cfg, { n: flags.n, ids: flags.ids })
}

/**
 * Checks, then starts `yt refs deep --run <ids>` detached with stdout and stderr in sharedDir/deep-<time>.log.
 * deps: { isRecording, spawn(cmd, args, opts) -> { pid, unref() }, now }. Returns { lines, ids, log, pid }.
 */
export function deepStart({ root, out, config, flags = {}, deps = {} }) {
  const ids = prepare({ root, out, config, flags, deps })
  const log = logName(config, deps.now)
  const fd = fs.openSync(log, 'a')
  let child
  try {
    child = (deps.spawn ?? nodeSpawn)(process.execPath, [REFS_MJS, 'deep', '--run', ids.join(',')], { detached: true, stdio: ['ignore', fd, fd], cwd: root ?? process.cwd() })
    child.unref?.()
  } finally {
    fs.closeSync(fd)
  }
  return {
    ids, log, pid: child.pid,
    lines: [
      `Deep read of ${ids.length} references started in the background (pid ${child.pid}).`,
      `Log: ${log}`,
      'When it ends, the log names a reader brief per video; then run yt refs deep --collect.',
      'To be told when it ends, run yt refs deep --wait instead: it reads in the foreground and exits at the end.',
    ],
  }
}

/**
 * --wait: the same checks, then the deep read in this process, every line on stdout and in sharedDir/deep-<time>.log, so
 * a caller that backgrounds the command hears when it ends. deps: deepRun's, plus { isRecording, now, out(line) }.
 * Returns deepRun's result with { ids, log }.
 */
export async function deepWait({ root, out, config, flags = {}, deps = {} }) {
  const ids = prepare({ root, out, config, flags, deps })
  const file = logName(config, deps.now)
  const say = deps.out ?? ((m) => console.log(m))
  const log = (m) => {
    say(m)
    fs.appendFileSync(file, `${m}\n`)
  }
  log(`Deep read of ${ids.length} references, in the foreground (pid ${process.pid}). Log: ${file}`)
  const r = await deepRun({ ids, root, config, deps: { ...deps, log } })
  return { ...r, ids, log: file }
}

/**
 * The reader lines for the end of a read: per video with a rea package and no checked beats, where its brief is and the
 * check to run after, then the collect step. No reader agent type exists in the foundation: a general agent on sonnet.
 */
export function readerLines(ids, config) {
  const base = libraryRoot(config)
  const todo = ids.filter((id) => fs.existsSync(path.join(base, id, 'rea', 'rea.json')) && !checkedBeats(path.join(base, id, 'rea')))
  if (!todo.length) return ids.length ? ['then run yt refs deep --collect'] : []
  return [
    `${todo.length} to read: start one reader agent (general, sonnet) per video, all at once:`,
    ...todo.map((id) => `  ${readerLine(path.join(base, id, 'rea'))}`),
    'then run yt refs deep --collect',
  ]
}
const readerLine = (rea) => `start a reader with ${path.join(rea, 'reader-brief.md')}, then run yt rea check ${rea}`

/**
 * One video in a child process: `yt refs deep --run-one <id>` with the slot marked held, its lines passed on whole (two
 * children write at once). Resolves true when it built. A child that dies without its own "failed" line gets one here.
 */
export function spawnOne(id, { root, log, spawn = nodeSpawn }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [REFS_MJS, 'deep', '--run-one', id], { stdio: ['ignore', 'pipe', 'pipe'], cwd: root ?? process.cwd(), env: { ...process.env, YT_HEAVY_LOCK_HELD: '1' } })
    let said = false
    const lines = (stream) => {
      let rest = ''
      stream.setEncoding('utf8')
      stream.on('data', (chunk) => {
        const parts = (rest + chunk).split('\n')
        rest = parts.pop()
        for (const l of parts) {
          if (l.startsWith(`${id}: failed:`)) said = true
          log(l)
        }
      })
      stream.on('end', () => { if (rest) log(rest) })
    }
    lines(child.stdout)
    lines(child.stderr)
    child.on('error', (e) => {
      log(`${id}: failed: ${e.message}`)
      said = true
    })
    child.on('close', (code, signal) => {
      if (code !== 0 && !said) log(`${id}: failed: the build process ended with ${signal ?? `code ${code}`}`)
      resolve(code === 0)
    })
  })
}

/** The child of --run-one: yt rea build for one id, its lines prefixed with the id. deps: { build, isRecording, log }. */
export function deepRunOne({ id, root, config, deps = {} }) {
  const build = deps.build ?? realBuild
  const rec = deps.isRecording ?? realIsRecording
  const log = deps.log ?? ((m) => console.log(m))
  if (!ID.test(id)) throw new Error(`yt refs deep: "${id}" is not a video id`)
  try {
    build(`https://www.youtube.com/watch?v=${id}`, { base: libraryRoot(config), config, recording: () => rec(config, root), log: (m) => log(`${id}: ${m}`) })
    return true
  } catch (e) {
    log(`${id}: failed: ${e.message}`)
    return false
  }
}

/**
 * The read itself (the detached child, or this process under --wait). One heavy slot for the batch; a second one, taken
 * only when free, lets two videos build at once (asked again each time a video ends and every 30 s). Each video is its own
 * child process (spawnOne). An id with rea/ already is skipped; recording is checked before each id and stops the batch.
 * deps: { runOne(id, log) -> Promise<bool>, withSlot: { acquire(what) -> release, tryExtra(what) -> release|null },
 * isRecording, log, sleep(ms) -> Promise }. Returns { built, skipped, failed, stopped, pairs } (pairs: whether two ran at once).
 */
export async function deepRun({ ids, root, config, deps = {} }) {
  const rec = deps.isRecording ?? realIsRecording
  const log = deps.log ?? ((m) => console.log(m))
  const runOne = deps.runOne ?? ((id, l) => spawnOne(id, { root, log: l }))
  const acquire = deps.withSlot?.acquire ?? ((what) => acquireHeavySlot(what))
  const tryExtra = deps.withSlot?.tryExtra ?? ((what) => tryExtraHeavySlot(what))
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms).unref()))
  const base = libraryRoot(config)
  const out = { built: [], skipped: [], failed: [], stopped: false, pairs: false }
  for (const id of ids) if (!ID.test(id)) throw new Error(`yt refs deep: "${id}" is not a video id`)
  const queue = [...ids]
  // the next id to build: skips the ones read before, stops the batch when a recording started
  const next = () => {
    while (queue.length) {
      const id = queue[0]
      if (rec(config, root)) {
        log(`recording started; stopping before ${id}. Run yt refs deep again after the recording.`)
        out.stopped = true
        queue.length = 0
        return null
      }
      queue.shift()
      if (fs.existsSync(path.join(base, id, 'rea', 'rea.json'))) {
        log(`${id}: rea package already there; skipped`)
        out.skipped.push(id)
        continue
      }
      return id
    }
    return null
  }
  const release = acquire('yt refs deep')
  let extra = null
  try {
    const running = new Set()
    const start = (id) => {
      log(`${id}: yt rea build`)
      const job = Promise.resolve()
        .then(() => runOne(id, log))
        .catch((e) => { log(`${id}: failed: ${e.message}`); return false })
        .then((ok) => {
          if (ok) {
            out.built.push(id)
            log(`${id}: done`)
          } else out.failed.push(id)
          running.delete(job)
        })
      running.add(job)
    }
    for (;;) {
      while (queue.length && running.size < PARALLEL) {
        if (running.size && !extra) {
          extra = tryExtra('yt refs deep, a second video')
          if (!extra) break
          log('a second heavy slot is free: two videos at a time')
          out.pairs = true
        }
        const id = next()
        if (!id) break
        start(id)
      }
      if (extra && !queue.length && running.size < PARALLEL) {
        extra()
        extra = null
      }
      if (!running.size) break
      // a video ending frees room; with one running and more to go, look for a free second slot now and then
      const waits = [...running]
      if (queue.length && !extra) waits.push(sleep(deps.pollMs ?? POLL_MS))
      await Promise.race(waits)
    }
  } finally {
    extra?.()
    release()
  }
  const order = (list) => ids.filter((id) => list.includes(id))
  out.built = order(out.built)
  out.failed = order(out.failed)
  log(`deep read ended: ${out.built.length} built, ${out.skipped.length} skipped, ${out.failed.length} failed${out.stopped ? ', stopped by a recording' : ''}`)
  for (const l of readerLines([...out.built, ...out.skipped].filter((id, i, a) => a.indexOf(id) === i), config)) log(l)
  return out
}

/** warm over +warm, cool under cool, else neutral. warmth is mean red minus mean blue (0..1 scale). */
export const warmthLabel = (w, { warm, cool }) => (w > warm ? 'warm' : w < cool ? 'cool' : 'neutral')

/** One tile's numbers from a magick call: brightness (Rec. 709 luma of the mean), saturation (HSL) and red minus blue. */
async function measureTile(magick, sheet, geo, tile) {
  const col = (tile.n - 1) % geo.cols
  const row = Math.floor((tile.n - 1) / geo.cols)
  const x = MARGIN + col * (geo.w + PAD)
  const y = MARGIN + row * (geo.h + PAD)
  const text = await magick([sheet, '-crop', `${geo.w}x${geo.h}+${x}+${y}`, '+repage', '-format', '%[fx:mean.r] %[fx:mean.g] %[fx:mean.b]\n', '-write', 'info:', '-colorspace', 'HSL', '-format', '%[fx:mean.g]', 'info:'])
  const [r, g, b, s] = String(text).trim().split(/\s+/).map(Number)
  if (![r, g, b, s].every(Number.isFinite)) throw new Error(`could not read the colours of tile ${tile.n} in ${sheet}`)
  return { brightness: 0.2126 * r + 0.7152 * g + 0.0722 * b, saturation: s, warmth: r - b }
}

/**
 * The grade per range: for each {from, to}, the tiles that fall inside it (else the one nearest its middle), averaged.
 * tiles: [{ t, file, n }]. magick: the seam. Returns [{from, to, brightness, saturation, warmth}].
 */
export async function gradeRanges(ranges, tiles, { magick, geometry, thresholds }) {
  const heights = new Map()
  const done = new Map()
  const one = async (tile) => {
    const key = `${tile.file}#${tile.n}`
    if (!done.has(key)) {
      if (!heights.has(tile.file)) heights.set(tile.file, Number(await magick(['identify', '-format', '%h', tile.file])))
      const H = heights.get(tile.file)
      if (!(H > 0)) throw new Error(`could not read the height of ${tile.file}`)
      const h = Math.floor((H - 2 * MARGIN - (geometry.rows - 1) * PAD) / geometry.rows)
      done.set(key, await measureTile(magick, tile.file, { ...geometry, h }, tile))
    }
    return done.get(key)
  }
  const out = []
  for (const { from, to } of ranges) {
    let pick = tiles.filter((t) => t.t >= from && t.t < to)
    if (!pick.length && tiles.length) {
      const mid = (from + to) / 2
      pick = [tiles.reduce((a, b) => (Math.abs(b.t - mid) < Math.abs(a.t - mid) ? b : a))]
    }
    if (!pick.length) continue
    const ms = []
    for (const t of pick) ms.push(await one(t))
    const mean = (k) => ms.reduce((s, m) => s + m[k], 0) / ms.length
    out.push({ from: r2(from), to: r2(to), brightness: r3(mean('brightness')), saturation: r3(mean('saturation')), warmth: warmthLabel(mean('warmth'), thresholds) })
  }
  return out
}

/** 30 s windows over the video; the last one is cut at the end. */
export function windows(durationSec, sec) {
  const out = []
  for (let from = 0; from < durationSec; from += sec) out.push({ from, to: Math.min(from + sec, durationSec) })
  return out
}

/** Burst starts and silence edges from rea's hints (sorted, unique, 0.1 s). Holds are shots, not sound. */
export function soundChanges(hints) {
  const set = new Set()
  for (const h of hints ?? []) {
    if (h.kind === 'burst') set.add(Math.round(h.start * 10) / 10)
    else if (h.kind === 'silence') {
      set.add(Math.round(h.start * 10) / 10)
      set.add(Math.round(h.end * 10) / 10)
    }
  }
  return [...set].sort((a, b) => a - b)
}

/**
 * Beats a reader wrote that `yt rea check` passed (a passing check leaves video/story.md; a failing one removes it), as
 * [{role, start, end}]; null otherwise. The beat text stays in the package.
 */
export function checkedBeats(reaDir) {
  const file = path.join(reaDir, 'beats.json')
  if (!fs.existsSync(file) || !fs.existsSync(path.join(reaDir, 'video', 'story.md'))) return null
  const beats = readJson(file)
  if (!Array.isArray(beats) || !beats.length) return null
  return beats.map((b) => ({ role: b.role, start: b.start, end: b.end }))
}

/** The deep.json fields of one video from its study.json and rea package. */
export async function deepFields({ study, reaDir, config, magick }) {
  const cfg = refsConfig(config)
  const lens = (study.shots ?? []).map((s) => s.len).filter((n) => Number.isFinite(n))
  const stat = (q, key) => (lens.length ? r2(quantile(lens, q)) : (study.stats?.[key] ?? null))
  const meta = readJson(path.join(reaDir, 'rea.json'))
  const duration = meta.card?.durationSec ?? study.stats?.durationSec
  const beats = checkedBeats(reaDir)
  const ranges = beats ? beats.map((b) => ({ from: b.start, to: b.end })) : windows(duration, cfg.deep.windowSec)
  const plan = readJson(path.join(reaDir, 'sheets', 'sheets.json')).sheets
  const tiles = plan.flatMap((s) => s.tiles.map((t) => ({ t: t.t, n: t.n, file: path.join(reaDir, 'sheets', s.file) })))
  const o = reaConfig(config)
  const grade = await gradeRanges(ranges, tiles, { magick, geometry: { cols: o.tileCols, rows: o.tileRows, w: o.tileWidth }, thresholds: { warm: cfg.deep.warm, cool: cfg.deep.cool } })
  const hints = readJson(path.join(reaDir, 'hints.json')).hints
  return {
    shot_median_sec: stat(0.5, 'medianShotSec'),
    shot_p25_sec: stat(0.25, 'p25ShotSec'),
    shot_p75_sec: stat(0.75, 'p75ShotSec'),
    beats,
    grade,
    sound_changes: soundChanges(hints),
    style_music_under_talk: null,
  }
}

/**
 * Writes deep.json for each deep-read id (those of --ids, else every proven id with a rea package). deps: { magick, now }.
 * Returns { lines, written, skipped }.
 */
export async function deepCollect({ root, out, config, flags = {}, deps = {} }) {
  const set = readRecord(path.join(studyDir({ root, out }), 'set.json'), { kind: 'set' })
  if (!set) throw new Error('yt refs deep --collect: no set.json; run yt refs find until it picks the set')
  const magick = deps.magick ?? realTools.magick
  const now = deps.now ?? Date.now()
  const base = libraryRoot(config)
  const ids = flags.ids?.length ? flags.ids : ranked(set).map((r) => r.id)
  const lines = []
  const written = []
  const skipped = []
  const unread = []
  for (const id of ids) {
    const dir = path.join(base, id)
    const reaDir = path.join(dir, 'rea')
    if (!fs.existsSync(path.join(reaDir, 'rea.json')) || !fs.existsSync(path.join(dir, 'study.json'))) {
      skipped.push(id)
      continue
    }
    const fields = await deepFields({ study: readJson(path.join(dir, 'study.json')), reaDir, config, magick })
    writeRecord(path.join(libraryDir(config, id), 'deep.json'), {
      rubric_version: loadRubric().version,
      made_at: new Date(now).toISOString().replace('.000Z', 'Z'),
      rea_dir: reaDir,
      fields,
      why: { style_music_under_talk: MUSIC_WHY },
    })
    written.push(id)
    if (!fields.beats) unread.push(reaDir)
  }
  lines.push(`deep.json written for ${written.length} of ${ids.length} references${skipped.length ? `; no rea package yet for ${skipped.length} (run yt refs deep first)` : ''}`)
  if (unread.length) {
    lines.push(`${unread.length} have no checked beats: the grade is per ${refsConfig(config).deep.windowSec} s window; yt rea check is still due for them. Still to read, one reader agent (general, sonnet) each, all at once:`)
    for (const rea of unread) lines.push(`  ${readerLine(rea)}`)
    lines.push('then run yt refs deep --collect again')
  }
  return { lines, written, skipped }
}

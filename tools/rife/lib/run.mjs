// The running part of yt rife: where the pinned program lives, checking it is the one we pinned, decoding frames,
// asking the model for in-between frames (a few at once) and encoding the result. The plan comes from ./plan.mjs.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { capThreads } from '../../core/lib/ffthreads.mjs'
import { atempo } from '../../roughcut/lib/retime.mjs'
import { DEFAULTS, cacheKey, fillPlan, jumpsFrom, marginSec, outFrames, repeatCount, repeatFlags, retimePlan, tally } from './plan.mjs'

/** The one release yt uses, with the sha256 of the files that matter. The zip has no published digest. */
export const PIN = {
  version: '20221029',
  url: 'https://github.com/nihui/rife-ncnn-vulkan/releases/download/20221029/rife-ncnn-vulkan-20221029-macos.zip',
  folder: 'rife-ncnn-vulkan-20221029-macos',
  sha256: {
    'rife-ncnn-vulkan': 'd11429c72f0cddfb170fd131ee9373dc5329a5729c4382c0acfd40092e5ed19a',
    'rife-v4.6/flownet.bin': 'f334ed2260149ce0188a6dcf049844e8b0cdd912e01cbcfb63553157d2508958',
    'rife-v4.6/flownet.param': '724569596bcd1e7b9fa50455c604777ebed99746d2ef40aa86e31b5725f1053c',
  },
}

/** Where yt keeps the program (YT_RIFE_HOME for tests). */
export const rifeHome = (env = process.env) => env.YT_RIFE_HOME || path.join(os.homedir(), '.local/share/yt/tools/rife')

/** The program to run. YT_RIFE_BIN points at another one (tests use a stub); then the pin is not checked. */
export function rifeBin(env = process.env) {
  if (env.YT_RIFE_BIN) return { bin: env.YT_RIFE_BIN, pinned: false }
  return { bin: path.join(rifeHome(env), PIN.folder, 'rife-ncnn-vulkan'), pinned: true }
}

export const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

/** Problems with the installed program: missing files or a hash that is not the pinned one. Empty = fine. */
export function pinProblems(env = process.env) {
  const { bin, pinned } = rifeBin(env)
  if (!pinned) return fs.existsSync(bin) ? [] : [`${bin} (YT_RIFE_BIN) does not exist`]
  const dir = path.dirname(bin)
  const out = []
  for (const [rel, want] of Object.entries(PIN.sha256)) {
    const f = path.join(dir, rel)
    if (!fs.existsSync(f)) out.push(`${f} is missing (yt rife install)`)
    else if (sha256(f) !== want) out.push(`${f} is not the pinned file (sha256 differs); run yt rife install --force`)
  }
  return out
}

let checked = null
/** The program and its model folder, checked once a process; throws with the fix when it is not usable. */
export function rifeReady(env = process.env, model = DEFAULTS.model) {
  const { bin } = rifeBin(env)
  if (checked?.bin !== bin) {
    const problems = pinProblems(env)
    if (problems.length) throw new Error(`RIFE is not ready:\n  ${problems.join('\n  ')}`)
    checked = { bin }
  }
  return { bin, modelDir: path.join(path.dirname(bin), model), binHash: rifeBin(env).pinned ? PIN.sha256['rife-ncnn-vulkan'] : 'stub' }
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: opts.encoding ?? 'utf8', maxBuffer: 1 << 30 })
  if (r.error || r.status !== 0) throw new Error(`${cmd} failed: ${(r.stderr?.toString() || String(r.error)).trim().split('\n').slice(-3).join(' ')}`)
  return r.stdout
}

/** fps (number and ffmpeg's fraction) and whether there is sound. */
export function probe(file) {
  const v = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate,width,height', '-of', 'json', file])).streams?.[0]
  if (!v) throw new Error(`${file} has no video stream`)
  const [n, d] = v.r_frame_rate.split('/').map(Number)
  const audio = run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file]).trim() !== ''
  return { rate: v.r_frame_rate, fps: n / (d || 1), audio, w: v.width, h: v.height }
}

/** What a source is, for the cache: its size and the hash of its first and last MB (fast on a big recording). */
export function sourceId(file) {
  const st = fs.statSync(file)
  const fd = fs.openSync(file, 'r')
  try {
    const mb = 1 << 20
    const h = crypto.createHash('sha1').update(String(st.size))
    for (const pos of [0, Math.max(0, st.size - mb)]) {
      const buf = Buffer.alloc(Math.min(mb, st.size))
      fs.readSync(fd, buf, 0, buf.length, pos)
      h.update(buf)
    }
    return h.digest('hex')
  } finally { fs.closeSync(fd) }
}

const seg = (inSec, durSec) => (inSec !== undefined ? ['-ss', String(inSec), '-t', String(durSec)] : [])

/** Gray frames (w x h) of a piece, as Uint8Array slices. vf: the filter before the scale. */
export function grayFrames(file, { inSec, durSec, vf = null, w = 240, h = 135 } = {}) {
  const filters = [vf, `scale=${w}:${h}`, 'format=gray'].filter(Boolean).join(',')
  const buf = run('ffmpeg', ['-v', 'error', ...seg(inSec, durSec), '-i', file, ...(vf ? [] : ['-fps_mode', 'passthrough']), '-vf', filters, '-f', 'rawvideo', '-'], { encoding: 'buffer' })
  const size = w * h
  const out = []
  for (let o = 0; o + size <= buf.length; o += size) out.push(buf.subarray(o, o + size))
  return out
}

/** Every frame's time in seconds, as decoded (variable rate kept). */
export function frameTimes(file) {
  return run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'csv=p=0', file]).trim().split('\n').filter(Boolean).map((s) => Number(s.split(',')[0]))
}

function decodePngs(file, dir, { inSec, durSec, vf = null } = {}) {
  fs.mkdirSync(dir, { recursive: true })
  run('ffmpeg', ['-v', 'error', ...seg(inSec, durSec), '-i', file, ...(vf ? ['-vf', vf] : ['-fps_mode', 'passthrough']), '-start_number', '0', path.join(dir, '%06d.png')])
  return fs.readdirSync(dir).filter((f) => f.endsWith('.png')).length
}

const png = (dir, i) => path.join(dir, `${String(i).padStart(6, '0')}.png`)

/** Makes every output frame of a plan: copies, holds, and model frames, `workers` model runs at once. */
export async function renderPlan(plan, srcDir, outDir, { bin, modelDir, workers = DEFAULTS.workers }) {
  fs.mkdirSync(outDir, { recursive: true })
  const jobs = []
  for (const p of plan) {
    if (p.op === 'rife') jobs.push(p)
    else fs.copyFileSync(png(srcDir, p.a), png(outDir, p.j))
  }
  let next = 0
  const one = (p) => new Promise((res, rej) => {
    const c = spawn(bin, ['-0', png(srcDir, p.a), '-1', png(srcDir, p.b), '-o', png(outDir, p.j), '-m', modelDir, '-s', String(p.alpha)], { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    c.stderr.on('data', (d) => { err += d })
    c.on('error', rej)
    c.on('close', (code) => (code === 0 && fs.existsSync(png(outDir, p.j)) ? res() : rej(new Error(`rife-ncnn-vulkan failed on frame ${p.j} (exit ${code}): ${err.trim().split('\n').slice(-2).join(' ')}`))))
  })
  const lane = async () => { while (next < jobs.length) await one(jobs[next++]) }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(workers, jobs.length)) }, lane))
}

function encode(frameDir, rate, out, { audio = null, frames }) {
  const fpsN = rate.split('/').map(Number)
  const seconds = frames / (fpsN[0] / (fpsN[1] || 1))
  const args = ['-v', 'error', '-framerate', rate, '-i', path.join(frameDir, '%06d.png')]
  if (audio) args.push(...audio.input, '-map', '0:v', '-map', '1:a', ...audio.codec)
  args.push('-c:v', 'libx264', '-crf', '12', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-t', seconds.toFixed(6), '-y', `${out}.part.mp4`)
  run('ffmpeg', capThreads(args))
  fs.renameSync(`${out}.part.mp4`, out)
}

function workDir(out) {
  const dir = path.dirname(path.resolve(out))
  fs.mkdirSync(dir, { recursive: true })
  return fs.mkdtempSync(path.join(dir, `.rife-${path.basename(out, '.mp4')}-`))
}

/**
 * A slowed piece with model frames in between: durSec of src from inSec, played at speed (< 1), at the source's
 * rate. Sound goes through atempo. Returns the plan's tally and the repeated-frame count of the result.
 */
export async function retime({ src, out, inSec, durSec, speed, opts = {}, env = process.env }) {
  const o = { ...DEFAULTS, ...opts }
  const { bin, modelDir } = rifeReady(env, o.model)
  const info = probe(src)
  const tmp = workDir(out)
  try {
    // a frame or two past the end, so the last output frames have a b to blend towards
    const span = durSec + 2 / info.fps
    const vf = `fps=${info.rate}`
    const count = decodePngs(src, path.join(tmp, 'src'), { inSec, durSec: span, vf })
    if (!count) throw new Error(`no frames in ${src} from ${inSec} s`)
    const jumps = jumpsFrom(grayFrames(src, { inSec, durSec: span, vf }), o.jumpDiff)
    const plan = retimePlan({ durSec, speed, fps: info.fps, last: count - 1, jumps })
    await renderPlan(plan, path.join(tmp, 'src'), path.join(tmp, 'out'), { bin, modelDir, workers: o.workers })
    const n = outFrames(durSec, speed, info.fps)
    const audio = info.audio ? { input: ['-ss', String(inSec), '-t', String(durSec), '-i', src], codec: ['-af', `${atempo(speed)},apad`, '-c:a', 'aac', '-b:a', '192k'] } : null
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
    encode(path.join(tmp, 'out'), info.rate, out, { audio, frames: n })
    return { ...tally(plan), jumps: jumps.size, fps: info.fps }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
}

const keyFor = ({ src, inSec, speed, model = DEFAULTS.model, env = process.env }) => {
  const binary = rifeBin(env).pinned ? PIN.sha256['rife-ncnn-vulkan'] : 'stub'
  return cacheKey({ source: sourceId(src), inSec, speed, fps: probe(src).rate, model, binary })
}

/** Where the cached smoothed piece for a beat lives (made or not): <dir>/<key>.mp4. Runs no model. It may be longer than the beat. */
export function cachedPath({ src, dir, inSec, durSec, speed, model = DEFAULTS.model, env = process.env }) {
  return path.join(dir, `${keyFor({ src, inSec, speed, model, env })}.mp4`)
}

const readMeta = (file) => {
  try { return JSON.parse(fs.readFileSync(file.replace(/\.mp4$/, '.json'), 'utf8')) } catch { return null }
}

/** The cached piece when it covers the beat (made for at least durSec of source from inSec), else null. Runs no model. */
export function findCached({ src, dir, inSec, durSec, speed, model = DEFAULTS.model, env = process.env }) {
  const full = cachedPath({ src, dir, inSec, durSec, speed, model, env })
  const meta = readMeta(full)
  if (!meta || !fs.existsSync(full) || durSec > meta.coverSrcSec + 1e-6) return null
  return { full, meta }
}

/** A prefix of the cached piece, `frames` long: video and sound cut at the frame, no model. */
function trimPiece(full, meta, frames) {
  if (frames >= meta.frames) return full
  const out = full.replace(/\.mp4$/, `-${frames}f.mp4`)
  if (fs.existsSync(out)) return out
  const [n, d] = meta.rate.split('/').map(Number)
  const args = ['-v', 'error', '-i', full, '-t', (frames / (n / (d || 1))).toFixed(6), '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', '-pix_fmt', 'yuv420p']
  if (meta.audio) args.push('-c:a', 'aac', '-b:a', '192k')
  args.push('-y', `${out}.part.mp4`)
  run('ffmpeg', capThreads(args))
  fs.renameSync(`${out}.part.mp4`, out)
  return out
}

/** Work folders a killed run left behind (they hold every frame of a piece, gigabytes). Young ones may be in use. */
export function clearStaleWork(dir, maxAgeMs = 6 * 3600e3) {
  if (!fs.existsSync(dir)) return
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f)
    if (f.startsWith('.rife-') && Date.now() - fs.statSync(p).mtimeMs > maxAgeMs) fs.rmSync(p, { recursive: true, force: true })
  }
}

/**
 * The smoothed piece for a beat. Cached on the source, the in point, the speed, the rate and the model, not on the
 * beat's length: the piece is made marginSec longer than asked, and a shorter or slightly longer beat is cut from it
 * (no model run, a few seconds). Returns its path.
 */
export async function retimeCached({ src, dir, inSec, durSec, speed, opts = {}, env = process.env }) {
  const o = { ...DEFAULTS, ...opts }
  rifeReady(env, o.model)
  clearStaleWork(dir)
  const hit = findCached({ src, dir, inSec, durSec, speed, model: o.model, env })
  const info = probe(src)
  const frames = outFrames(durSec, speed, info.fps)
  if (hit) return { out: trimPiece(hit.full, hit.meta, frames), cached: true }
  const full = cachedPath({ src, dir, inSec, durSec, speed, model: o.model, env })
  const cover = durSec + marginSec(durSec)
  const r = await retime({ src, out: full, inSec, durSec: cover, speed, opts: o, env })
  fs.writeFileSync(full.replace(/\.mp4$/, '.json'), JSON.stringify({ coverSrcSec: cover, frames: r.frames, rate: info.rate, audio: info.audio }))
  return { out: trimPiece(full, { frames: r.frames, rate: info.rate, audio: info.audio }, frames), cached: false, ...r }
}

/** A capture with its repeated frames filled by model frames, at the stream's rate. Sound is copied. */
export async function fill({ src, out, opts = {}, env = process.env }) {
  const o = { ...DEFAULTS, ...opts }
  const { bin, modelDir } = rifeReady(env, o.model)
  const info = probe(src)
  const tmp = workDir(out)
  try {
    const count = decodePngs(src, path.join(tmp, 'src'))
    const times = frameTimes(src).slice(0, count)
    const grays = grayFrames(src, { w: 480, h: 270 }).slice(0, count)
    const rep = { level: o.repeatLevel, px: o.repeatPx }
    const flags = repeatFlags(grays, rep)
    // jumps between neighbouring keys only
    const keys = flags.map((f, i) => (f ? -1 : i)).filter((i) => i >= 0)
    const jumps = new Set()
    for (let k = 0; k + 1 < keys.length; k++) if (jumpsFrom([grays[keys[k]], grays[keys[k + 1]]], o.jumpDiff).size) jumps.add(keys[k])
    const plan = fillPlan({ times, flags, fps: info.fps, jumps, maxGap: o.maxGapFrames })
    await renderPlan(plan, path.join(tmp, 'src'), path.join(tmp, 'out'), { bin, modelDir, workers: o.workers })
    const audio = info.audio ? { input: ['-i', src], codec: ['-c:a', 'copy'] } : null
    encode(path.join(tmp, 'out'), info.rate, out, { audio, frames: plan.length })
    return { ...tally(plan), before: repeatCount(grays, rep), fps: info.fps }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
}

/** Repeated frames of a file, counted the way fill sees them. */
export function countRepeats(file, opts = {}) {
  const o = { ...DEFAULTS, ...opts }
  return repeatCount(grayFrames(file, { w: 480, h: 270 }), { level: o.repeatLevel, px: o.repeatPx })
}

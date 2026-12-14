// The HyperFrames engine as a second way to render a designed shot (HTML + GSAP + three.js, drawn by headless Chrome).
// Only `render` and `snapshot` are ever called. Every process gets HF_ENV, so nothing phones home, updates or installs skills.
// A composition declares its own size (data-width / data-height on its root). `--resolution` only scales it by a whole
// multiple, so renderProject passes a preset when width x height is one (the aspect must match the composition).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { withRenderLock } from '../../core/lib/render-lock.mjs'
import { MotionError } from './errors.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const motionDir = path.join(here, '..')

export { MotionError }
const fail = m => { throw new MotionError(m) }

export const HF_ENV = Object.freeze({
  HYPERFRAMES_NO_TELEMETRY: '1',
  DO_NOT_TRACK: '1',
  HYPERFRAMES_NO_UPDATE_CHECK: '1',
  HYPERFRAMES_SKIP_SKILLS: '1',
})

// HyperFrames runs its own ffmpeg with -threads <all cores>; this wrapper caps it at 6 (YT_FFMPEG_THREADS)
export const FFMPEG_CAPPED = path.join(motionDir, 'bin', 'ffmpeg-capped')

/** The env that sends the renderer's ffmpeg through the wrapper, and the wrapper on to the real one (an owner's pick is kept). */
export function cappedEnv(env = process.env) {
  const named = env.HYPERFRAMES_FFMPEG_PATH
  const real = named && path.resolve(named) !== FFMPEG_CAPPED ? named : (env.YT_REAL_FFMPEG || 'ffmpeg')
  return { HYPERFRAMES_FFMPEG_PATH: FFMPEG_CAPPED, YT_REAL_FFMPEG: real }
}

const deps = JSON.parse(fs.readFileSync(path.join(motionDir, 'package.json'), 'utf8')).dependencies
// what draws a HyperFrames shot besides its own code: the engine, the libraries scenes import, and esbuild (it bundles them)
export const HF_PINS = Object.freeze(Object.fromEntries(['hyperframes', 'gsap', 'three', 'postprocessing', 'n8ao', 'esbuild'].map(k => [k, deps[k]])))

/**
 * The installed versions of the HyperFrames key packages, read from tools/motion/node_modules/<pkg>/package.json.
 * A render key holds these, so it names what really drew the shot. One that is missing or differs from its pin stops
 * the run: the install is not the one the pins describe.
 */
export function hfVersions({ dir = motionDir, pins = HF_PINS } = {}) {
  const out = {}
  const bad = []
  for (const [k, pin] of Object.entries(pins)) {
    let v = null
    try { v = JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', k, 'package.json'), 'utf8')).version ?? null } catch { /* not installed */ }
    if (v === null) bad.push(`${k} is not installed`)
    else if (v !== pin) bad.push(`${k} ${v} is installed, ${pin} is pinned`)
    out[k] = v
  }
  if (bad.length) fail(`${bad.join('; ')}: run npm ci in tools/motion`)
  return Object.freeze(out)
}

/** Where the HyperFrames CLI keeps its settings (telemetry among them): ~/.hyperframes/config.json, or HYPERFRAMES_CONFIG_DIR. */
export const hfConfigFile = ({ home = os.homedir(), env = process.env } = {}) => path.join(env.HYPERFRAMES_CONFIG_DIR || path.join(home, '.hyperframes'), 'config.json')

// the size presets `hyperframes render --resolution` knows (confirmed in `render --help`, 0.9.40)
const RESOLUTIONS = { '1920x1080': '1080p', '3840x2160': '4k', '2560x1440': '1440p', '1080x1920': 'portrait', '2160x3840': 'portrait-4k', '1080x1080': 'square' }

/** The local CLI. */
export const hfBin = () => path.join(motionDir, 'node_modules', '.bin', 'hyperframes')

/**
 * Writes a project folder: { 'index.html': text, 'vendor/x.js': text | Buffer, 'frames/f0.png': { file: '/abs/f0.png' } }.
 * A { file } value is copied from disk (a clone where the disk can, never a link), so big files never sit in memory.
 * A path that leaves the folder is refused.
 */
export function writeProject(dir, files) {
  const root = path.resolve(dir)
  for (const [rel, data] of Object.entries(files)) {
    const dest = path.resolve(root, rel)
    if (dest !== root && !dest.startsWith(root + path.sep)) fail(`project file ${rel} is outside the project folder`)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    if (typeof data === 'string' || Buffer.isBuffer(data)) fs.writeFileSync(dest, data)
    else if (typeof data?.file === 'string' && fs.existsSync(data.file) && fs.statSync(data.file).isFile()) fs.copyFileSync(data.file, dest, fs.constants.COPYFILE_FICLONE)
    else fail(`project file ${rel} is not text, a Buffer or { file } naming a file that exists`)
  }
}

const envFor = () => ({ ...process.env, ...HF_ENV })
// stderr first, then stdout (the CLI prints some errors there), then the spawn error
const firstLines = r => [r.stderr, r.stdout, r.error?.message].map(s => String(s ?? '').trim()).filter(Boolean).join('\n').split('\n').slice(0, 5).join('\n') || 'no output'

// step names what was running ("render", "snapshot", "mute and cut"), so the message never shows a flag
function call(run, step, cmd, args, cwd, extra = {}) {
  const r = run(cmd, args, { cwd, env: { ...envFor(), ...extra }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error || r.status !== 0) fail(`HyperFrames ${step} failed:\n${firstLines(r)}`)
  return r
}

/** Capture the times in the given order in one HyperFrames browser session. */
export function snapshotFrames(dir, times, out, run = spawnSync) {
  const result = call(run, 'snapshot', hfBin(), ['snapshot', dir, '--at', times.join(','), '--no-end', '--json', '-o', out], dir, cappedEnv())
  let report
  try {
    report = JSON.parse(result.stdout)
  } catch {
    fail(`HyperFrames snapshot returned no frame report: ${firstLines(result)}`)
  }
  if (report.warnings?.length) fail(`HyperFrames snapshot warnings: ${report.warnings.join(', ')}`)
  if (report.frames?.length !== times.length) fail(`HyperFrames wrote ${report.frames?.length ?? 0} of ${times.length} requested snapshots`)
  return report.frames.map(frame => frame.path)
}

/**
 * Renders the project in `dir` to `out`: an mp4 (muted, cut to `seconds`), or, with `still` (a second), one PNG.
 * Nothing is left at `out` unless the whole render worked: the file is written as `<out minus ext>.part<ext>`, then renamed.
 * quality: draft | standard | high (the CLI's -q). workers: how many Chrome processes render frames at once; left out,
 * the engine sizes them itself from the cores and memory.
 * A video render holds the shared render lock (`lock`, tools/core/lib/render-lock.mjs) and its ffmpeg runs at most 6
 * threads (cappedEnv). A still takes no lock: it is one frame.
 */
export function renderProject({ dir, out, width, height, fps, seconds, quality = 'high', still = null, workers = null, format = 'mp4', run = spawnSync, lock = withRenderLock }) {
  const ext = path.extname(out)
  const part = `${out.slice(0, out.length - ext.length)}.part${ext}`
  const scratch = `${part}.work`
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const cleanup = () => { fs.rmSync(part, { force: true }); fs.rmSync(scratch, { recursive: true, force: true }) }
  try {
    const preset = RESOLUTIONS[`${width}x${height}`]
    if (still !== null) {
      call(run, 'snapshot', hfBin(), ['snapshot', dir, '--at', String(still), '--no-end', '-o', scratch], dir)
      const png = fs.readdirSync(scratch).filter(f => f.endsWith('.png')).sort()[0]
      if (!png) fail('snapshot wrote no picture')
      fs.renameSync(path.join(scratch, png), part)
    } else {
      fs.mkdirSync(scratch, { recursive: true })
      const raw = path.join(scratch, `raw${ext}`)
      lock(`a render of ${out}`, () => {
        // mov: ProRes 4444 with alpha (a transparent page, such as a Short's captions overlay)
        call(run, 'render', hfBin(), ['render', dir, '-o', raw, '-f', String(fps), '-q', quality, ...(preset ? ['--resolution', preset] : []), ...(workers ? ['--workers', String(workers)] : []), ...(format === 'mov' ? ['--format', 'mov'] : []), '--quiet'], dir, cappedEnv())
        if (!fs.existsSync(raw)) fail('render wrote no video')
        // drop any audio track and cut to the length; a stream copy, no re-encode
        call(run, 'mute and cut', 'ffmpeg', ['-v', 'error', '-y', '-i', raw, '-an', '-t', String(seconds), '-c:v', 'copy', ...(format === 'mov' ? [] : ['-movflags', '+faststart']), part], dir)
      })
    }
    fs.renameSync(part, out)
  } finally {
    cleanup()
  }
}

const isFile = p => { try { return fs.statSync(p).isFile() } catch { return false } }

/** The Chrome HyperFrames will use: HYPERFRAMES_BROWSER_PATH when it names a file that exists, else the headless one it downloads, or null. */
export function chromePath({ home = os.homedir(), env = process.env, exists = fs.existsSync, list = d => fs.readdirSync(d) } = {}) {
  if (env.HYPERFRAMES_BROWSER_PATH && isFile(env.HYPERFRAMES_BROWSER_PATH)) return env.HYPERFRAMES_BROWSER_PATH
  const bases = [path.join(home, '.cache', 'hyperframes', 'chrome', 'chrome-headless-shell'), path.join(home, '.cache', 'puppeteer', 'chrome-headless-shell')]
  for (const base of bases) {
    let versions
    try { versions = list(base).sort().reverse() } catch { continue }
    for (const v of versions) {
      for (const sub of list(path.join(base, v)).filter(d => d.startsWith('chrome-headless-shell'))) {
        const bin = path.join(base, v, sub, 'chrome-headless-shell')
        if (exists(bin)) return bin
      }
    }
  }
  return null
}

/** Is the pinned CLI installed and a headless Chrome present? { ok, version, chrome, problems }. */
export function checkEngine({ run = spawnSync, exists = fs.existsSync, chrome } = {}) {
  const problems = []
  let version = null
  if (!exists(hfBin())) problems.push('the HyperFrames CLI is not installed in tools/motion')
  else {
    const r = run(hfBin(), ['--version'], { env: envFor(), encoding: 'utf8', timeout: 30000 })
    version = r.status === 0 ? String(r.stdout).trim().split('\n').pop().replace(/^v/, '') : null
    if (!version) problems.push('the HyperFrames CLI does not start')
    else if (version !== HF_PINS.hyperframes) problems.push(`the HyperFrames CLI is ${version}, ${HF_PINS.hyperframes} is pinned`)
  }
  const found = chrome === undefined ? chromePath() : chrome
  if (!found) problems.push('no headless Chrome for HyperFrames (it is fetched on the first render)')
  return { ok: problems.length === 0, version, chrome: found, problems }
}

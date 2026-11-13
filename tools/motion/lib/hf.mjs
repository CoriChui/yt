// The HyperFrames engine as a second way to render a designed shot (HTML + GSAP + three.js, drawn by headless Chrome).
// Only `render` and `snapshot` are ever called. Every process gets HF_ENV, so nothing phones home, updates or installs skills.
// A composition declares its own size (data-width / data-height on its root). `--resolution` only scales it by a whole
// multiple, so renderProject passes a preset when width x height is one (the aspect must match the composition).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

const deps = JSON.parse(fs.readFileSync(path.join(motionDir, 'package.json'), 'utf8')).dependencies
export const HF_VERSIONS = Object.freeze(Object.fromEntries(['hyperframes', 'gsap', 'three', 'postprocessing', 'n8ao'].map(k => [k, deps[k]])))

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
function call(run, step, cmd, args, cwd) {
  const r = run(cmd, args, { cwd, env: envFor(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error || r.status !== 0) fail(`HyperFrames ${step} failed:\n${firstLines(r)}`)
  return r
}

/**
 * Renders the project in `dir` to `out`: an mp4 (muted, cut to `seconds`), or, with `still` (a second), one PNG.
 * Nothing is left at `out` unless the whole render worked: the file is written as `<out minus ext>.part<ext>`, then renamed.
 * quality: draft | standard | high (the CLI's -q). workers: how many Chrome processes render frames at once; left out,
 * the engine sizes them itself from the cores and memory.
 */
export function renderProject({ dir, out, width, height, fps, seconds, quality = 'high', still = null, workers = null, run = spawnSync }) {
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
      call(run, 'render', hfBin(), ['render', dir, '-o', raw, '-f', String(fps), '-q', quality, ...(preset ? ['--resolution', preset] : []), ...(workers ? ['--workers', String(workers)] : []), '--quiet'], dir)
      if (!fs.existsSync(raw)) fail('render wrote no video')
      // drop any audio track and cut to the length; a stream copy, no re-encode
      call(run, 'mute and cut', 'ffmpeg', ['-v', 'error', '-y', '-i', raw, '-an', '-t', String(seconds), '-c:v', 'copy', '-movflags', '+faststart', part], dir)
    }
    fs.renameSync(part, out)
  } finally {
    cleanup()
  }
}

/** The headless Chrome HyperFrames downloads, or null. */
export function chromePath({ home = os.homedir(), exists = fs.existsSync, list = d => fs.readdirSync(d) } = {}) {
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
    else if (version !== HF_VERSIONS.hyperframes) problems.push(`the HyperFrames CLI is ${version}, ${HF_VERSIONS.hyperframes} is pinned`)
  }
  const found = chrome === undefined ? chromePath() : chrome
  if (!found) problems.push('no headless Chrome for HyperFrames (it is fetched on the first render)')
  return { ok: problems.length === 0, version, chrome: found, problems }
}

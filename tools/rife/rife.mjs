#!/usr/bin/env node
// yt rife install [--force] [--zip <file>]
// yt rife status
// yt rife retime <src> (<out.mp4> | --cache <dir>) --in <sec> --dur <sec> --speed <0..1> [--model rife-v4.6] [--workers 4] [--jump 5]
// yt rife fill <src> <out.mp4> [--max-gap 6] [--level 6] [--px 3] [--workers 4] [--jump 5]
// yt rife count <file> [--level 6] [--px 3]
// Smooth slow motion with RIFE frame interpolation (rife-ncnn-vulkan, pinned release and model hashes).
// retime: a slowed piece where the frames between source frames are made by the model, not repeated; a cut or a
// camera snap (gray difference above --jump) is held, never blended. --cache writes <dir>/<key>.mp4 once and prints it.
// fill: a capture's repeated frames (a stalled recorder) replaced by model frames; pauses longer than --max-gap
// frames stay held. count: how many frames repeat the one before.
// yt build calls retime for every footage beat with speed < 1 unless the beat has "rife": false.
// How-to: docs/how-to/smooth-slow-motion.md.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { acquireHeavySlot } from '../core/lib/heavy-lock.mjs'
import { DEFAULTS } from './lib/plan.mjs'
import { PIN, countRepeats, fill, pinProblems, rifeBin, rifeHome, retime, retimeCached, rifeReady } from './lib/run.mjs'

const USAGE = `usage:
  yt rife install [--force] [--zip <file>]
  yt rife status
  yt rife retime <src> (<out.mp4> | --cache <dir>) --in <sec> --dur <sec> --speed <0..1> [--model m] [--workers n] [--jump d]
  yt rife fill <src> <out.mp4> [--max-gap 6] [--level 6] [--px 3] [--workers n] [--jump d]
  yt rife count <file> [--level 6] [--px 3]`
const VALUE = ['in', 'dur', 'speed', 'cache', 'model', 'workers', 'jump', 'max-gap', 'level', 'px', 'zip']
const FLAG = ['force', 'no-lock']

function parseArgs(argv) {
  const o = { files: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { o.files.push(a); continue }
    const k = a.slice(2)
    if (FLAG.includes(k)) { o[k] = true; continue }
    if (!VALUE.includes(k)) throw new Error(`unknown option ${a}`)
    if (argv[i + 1] === undefined) throw new Error(`${a} needs a value`)
    o[k] = argv[++i]
  }
  return o
}

const num = (o, k, { min = -Infinity, max = Infinity } = {}) => {
  if (o[k] === undefined) return undefined
  const v = Number(o[k])
  if (!Number.isFinite(v) || v < min || v > max) throw new Error(`--${k} must be a number from ${min} to ${max}`)
  return v
}

function tuning(o) {
  const t = {}
  if (o.model) t.model = o.model
  for (const [flag, key, max] of [['workers', 'workers', 32], ['jump', 'jumpDiff', 255], ['max-gap', 'maxGapFrames', 600], ['level', 'repeatLevel', 255], ['px', 'repeatPx', 1e6]]) {
    const v = num(o, flag, { min: 0, max })
    if (v !== undefined) t[key] = v
  }
  return t
}

function sh(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  if (r.error || r.status !== 0) throw new Error(`${cmd} failed: ${(r.stderr || String(r.error)).trim().split('\n').slice(-2).join(' ')}`)
  return r.stdout
}

/** Runs one tiny pair through the model, so a broken GPU path shows now, not in the middle of a build. */
export function smokeTest(env = process.env) {
  const { bin, modelDir } = rifeReady(env)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-rife-smoke-'))
  try {
    const a = path.join(dir, 'a.png')
    const b = path.join(dir, 'b.png')
    const out = path.join(dir, 'o.png')
    sh('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=1', '-frames:v', '1', '-y', a])
    sh('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=1', '-vf', 'hflip', '-frames:v', '1', '-y', b])
    sh(bin, ['-0', a, '-1', b, '-o', out, '-m', modelDir, '-s', '0.5'])
    if (!fs.existsSync(out)) throw new Error('the model made no frame from the test pair')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

export function install({ force = false, zip = null, env = process.env, log = console.log }) {
  const home = rifeHome(env)
  if (!force && !pinProblems(env).length) {
    log(`RIFE ${PIN.version} is installed and matches the pin: ${rifeBin(env).bin}`)
    return 0
  }
  fs.mkdirSync(home, { recursive: true })
  let file = zip
  if (!file) {
    file = path.join(home, `${PIN.folder}.zip`)
    log(`downloading ${PIN.url} (about 436 MB)`)
    sh('curl', ['-fL', '--retry', '3', '-o', `${file}.part`, PIN.url])
    fs.renameSync(`${file}.part`, file)
  }
  fs.rmSync(path.join(home, PIN.folder), { recursive: true, force: true })
  sh('unzip', ['-q', '-o', file, '-d', home])
  if (!zip) fs.rmSync(file, { force: true })
  const bin = rifeBin(env).bin
  if (fs.existsSync(bin)) fs.chmodSync(bin, 0o755)
  const problems = pinProblems(env)
  if (problems.length) throw new Error(`the unpacked files do not match the pin:\n  ${problems.join('\n  ')}`)
  smokeTest(env)
  log(`RIFE ${PIN.version} installed, hashes match, test pair ok: ${bin}`)
  return 0
}

function locked(o, what) {
  return o['no-lock'] ? () => {} : acquireHeavySlot(what)
}

export async function main(argv) {
  const [cmd, ...rest] = argv
  let o
  try { o = parseArgs(rest) } catch (e) { console.error(`yt rife: ${e.message}\n${USAGE}`); return 2 }
  try {
    if (cmd === 'install') return install({ force: !!o.force, zip: o.zip ?? null })
    if (cmd === 'status') {
      const p = pinProblems()
      console.log(p.length ? `not ready:\n  ${p.join('\n  ')}` : `ready: ${rifeBin().bin} (${rifeBin().pinned ? `pinned ${PIN.version}` : 'YT_RIFE_BIN, not pinned'})`)
      return p.length ? 1 : 0
    }
    if (cmd === 'count') {
      if (o.files.length !== 1) throw new Error('count takes one file')
      const t = tuning(o)
      const r = countRepeats(o.files[0], t)
      console.log(`${r.repeated} of ${r.frames} frames repeat the one before (${(100 * r.share).toFixed(1)}%)`)
      return 0
    }
    if (cmd === 'retime') {
      const [src, out] = o.files
      if (!src || (!out && !o.cache) || (out && o.cache)) throw new Error('retime takes a source and either an output file or --cache <dir>')
      const inSec = num(o, 'in', { min: 0 }) ?? 0
      const durSec = num(o, 'dur', { min: 0.001 })
      const speed = num(o, 'speed', { min: 0.01, max: 1 })
      if (durSec === undefined || speed === undefined) throw new Error('retime needs --dur and --speed')
      const release = locked(o, 'yt rife retime')
      try {
        const opts = tuning(o)
        if (o.cache) {
          const r = await retimeCached({ src, dir: o.cache, inSec, durSec, speed, opts })
          if (!r.cached) console.error(`made ${r.frames} frames: ${r.rife} by the model, ${r.copy} copied, ${r.hold} held at ${r.jumps} jumps`)
          console.log(r.out)
        } else {
          const r = await retime({ src, out, inSec, durSec, speed, opts })
          console.log(`${out}: ${r.frames} frames, ${r.rife} by the model, ${r.copy} copied, ${r.hold} held at ${r.jumps} jumps`)
        }
      } finally { release() }
      return 0
    }
    if (cmd === 'fill') {
      const [src, out] = o.files
      if (!src || !out) throw new Error('fill takes a source and an output file')
      const release = locked(o, 'yt rife fill')
      try {
        const r = await fill({ src, out, opts: tuning(o) })
        console.log(`${out}: ${r.frames} frames, ${r.rife} filled by the model, ${r.hold} held, ${r.copy} copied (source had ${r.before.repeated} of ${r.before.frames} repeated)`)
      } finally { release() }
      return 0
    }
    console.error(USAGE)
    return 2
  } catch (e) {
    console.error(`yt rife: ${e.message}`)
    return 1
  }
}

export { DEFAULTS }

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.exitCode = await main(process.argv.slice(2))

// yt packaging thumbgen: runs the image tool's CLI (codex exec) on a thumbnail brief, the way that worked on 2026-12-09
// (docs/how-to/make-the-thumbnail.md). The prompt goes on stdin with a trailing "-": with -i and no "-", codex reads the
// prompt as one more image file and exits "No prompt provided via stdin". References are shrunk to 1280 px on the long side
// first: a 4K reference with no reasoning effort set hung with no reply for 5 minutes. Before a fix round the images
// already in the folder are copied into rounds/round-<n>/ with notes.md and run.log, so every round stays on disk.
// Each run uses the owner's ChatGPT weekly limit.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { DEFAULT_EFFORT, DEFAULT_MODEL, assertCodexVersion } from '../../codex/lib/codex.mjs'

export const DEFAULTS = { model: DEFAULT_MODEL, effort: DEFAULT_EFFORT, refMax: 1280, timeoutMin: 40 }
export const IMAGE = /\.(png|jpe?g|webp)$/i
export const REFS_DIR = 'refs'
export const ROUNDS_DIR = 'rounds'

/** The codex argv: model, effort, sandbox, the folder, every reference with -i, then "-" so the prompt is read from stdin. */
export function codexArgs({ dir, refs, model = DEFAULTS.model, effort = DEFAULTS.effort }) {
  return [
    'exec', '-m', model, '-c', `model_reasoning_effort=${effort}`, '--sandbox', 'workspace-write', '--skip-git-repo-check', '-C', dir,
    ...refs.flatMap((r) => ['-i', r]), '-',
  ]
}

/** The prompt: read the brief (and the guide) in full, the references in order, make the images, run the tests, write notes. */
export function defaultPrompt({ brief, refs, dir, extra = '' }) {
  const names = refs.map((r, i) => `${i + 1}. ${path.relative(dir, r)}`).join('\n')
  return [
    `Read ${path.basename(brief)} in this folder in full and follow it exactly, every part of it. If it names a guide or another file to read, read that in full too.`,
    refs.length ? `The ${refs.length} attached image${refs.length > 1 ? 's are references' : ' is reference'} 1 to ${refs.length} in the order the brief lists them, also saved here as:\n${names}` : 'No reference images are attached.',
    'Use your image generation tool. Save every image the brief asks for, at the size it asks for, in this folder, and write your notes to notes.md.',
    'Run the tests the brief names on each result (you may make 168x94 and 320x180 copies with sips) and fix the image before you finish.',
    extra,
  ].filter(Boolean).join('\n\n') + '\n'
}

/** The images at the top of the folder: the outputs of earlier rounds. */
export const topImages = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && IMAGE.test(d.name)).map((d) => d.name).sort() : [])

/**
 * Copies the folder's current images, notes.md and run.log into rounds/round-<n>/ (n one past the last) and moves run.log
 * there, so a new run starts a clean log. Nothing is deleted: the images stay where they are, as the fix round edits them.
 * Returns the round folder, or null when there was nothing to keep.
 */
export function keepRound(dir) {
  const images = topImages(dir)
  const log = path.join(dir, 'run.log')
  if (!images.length && !fs.existsSync(log)) return null
  const base = path.join(dir, ROUNDS_DIR)
  const n = (fs.existsSync(base) ? fs.readdirSync(base).map((d) => Number(/^round-(\d+)$/.exec(d)?.[1])).filter(Number.isInteger) : []).reduce((a, b) => Math.max(a, b), 0) + 1
  const to = path.join(base, `round-${n}`)
  fs.mkdirSync(to, { recursive: true })
  for (const f of [...images, 'notes.md']) if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(to, f))
  if (fs.existsSync(log)) fs.renameSync(log, path.join(to, 'run.log'))
  return to
}

/** { width, height } of an image by ffprobe, or null. */
export function imageSize(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { encoding: 'utf8' })
  const m = /^(\d+)x(\d+)/.exec(String(r.stdout ?? '').trim())
  return r.status === 0 && m ? { width: Number(m[1]), height: Number(m[2]) } : null
}

/**
 * Each reference as refs/ref<k>-<name>.png in the folder, its long side at most max px (ffmpeg, utility priority, 8 threads).
 * A reference already small enough is copied. Returns [{ from, file, width, height, shrunk }]. Throws on an unreadable one.
 */
export function prepareRefs(dir, refs, { max = DEFAULTS.refMax } = {}) {
  const out = path.join(dir, REFS_DIR)
  fs.mkdirSync(out, { recursive: true })
  return refs.map((from, i) => {
    if (!fs.existsSync(from)) throw new Error(`no reference ${from}`)
    const size = imageSize(from)
    if (!size) throw new Error(`ffprobe could not read the reference ${from}`)
    const name = `ref${i + 1}-${path.basename(from).replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '-')}.png`
    const file = path.join(out, name)
    const long = Math.max(size.width, size.height)
    if (long <= max && /\.png$/i.test(from)) {
      fs.copyFileSync(from, file)
      return { from, file, ...size, shrunk: false }
    }
    const scale = size.width >= size.height ? `scale=${Math.min(max, size.width)}:-2:flags=lanczos` : `scale=-2:${Math.min(max, size.height)}:flags=lanczos`
    const argv = ['-v', 'error', '-y', '-threads', '8', '-i', from, '-vf', scale, '-frames:v', '1', file]
    const r = process.platform === 'darwin' ? spawnSync('taskpolicy', ['-c', 'utility', 'ffmpeg', ...argv], { encoding: 'utf8' }) : spawnSync('ffmpeg', argv, { encoding: 'utf8' })
    if (r.error || r.status !== 0) throw new Error(`ffmpeg could not shrink ${from}: ${(r.stderr || String(r.error)).trim()}`)
    const now = imageSize(file) ?? { width: 0, height: 0 }
    return { from, file, ...now, shrunk: long > max }
  })
}

/** Images in the folder whose bytes or time changed since `before` (a map name -> mtime from snapshot). */
export const snapshot = (dir) => new Map(topImages(dir).map((f) => [f, fs.statSync(path.join(dir, f)).mtimeMs]))
export const changedSince = (dir, before) => topImages(dir).filter((f) => before.get(f) !== fs.statSync(path.join(dir, f)).mtimeMs)

/**
 * Runs codex with the prompt on stdin, its output to run.log in the folder, and waits for it to end (or the timeout).
 * bin: the codex binary (YT_CODEX_BIN, else codex on PATH). Resolves { code, signal, timedOut, log }.
 */
export function runCodex({ bin = process.env.YT_CODEX_BIN || 'codex', args, prompt, dir, timeoutMin = DEFAULTS.timeoutMin, echo = null }) {
  const log = path.join(dir, 'run.log')
  try {
    assertCodexVersion(bin)
  } catch (e) {
    fs.appendFileSync(log, `\nyt packaging thumbgen: ${e.message}\n`)
    return Promise.resolve({ code: 127, signal: null, timedOut: false, log, error: e.message })
  }
  const out = fs.openSync(log, 'a')
  return new Promise((resolve) => {
    let timedOut = false
    const child = spawn(bin, args, { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] })
    const write = (b) => { fs.writeSync(out, b); echo?.(b) }
    child.stdout.on('data', write)
    child.stderr.on('data', write)
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM') }, timeoutMin * 60e3)
    child.on('error', (e) => { clearTimeout(timer); fs.writeSync(out, `\nyt packaging thumbgen: could not start ${bin}: ${e.message}\n`); fs.closeSync(out); resolve({ code: 127, signal: null, timedOut, log, error: e.message }) })
    child.on('close', (code, signal) => { clearTimeout(timer); fs.closeSync(out); resolve({ code, signal, timedOut, log }) })
    child.stdin.on('error', () => { /* a tool that exits before reading its stdin */ })
    child.stdin.end(prompt)
  })
}

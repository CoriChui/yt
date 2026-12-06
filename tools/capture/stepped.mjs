// yt capture stepped <shots.json> [--only a,b] [--again]   film pages of this Mac on their own stepped clock, headless
// yt capture sound <shot.json> --cues <cues.json> [--again]   the sound of a stepped shot, mixed from its cue log
// Neither opens a window or plays a sound. See docs/how-to/capture-a-stepped-page.md.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { acquireHeavySlot } from '../core/lib/heavy-lock.mjs'
import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { RATE, decodeMono } from '../audio/lib/pcm.mjs'
import { writeWav } from '../voice/lib/assemble.mjs'
import { chromePath } from '../motion/lib/hf.mjs'
import { clockScript, cuesOf, frameProblem, localUrl, mixCues, shotsProblems, steppedDir, ticksPerFrame } from './lib/stepped.mjs'

const fail = (msg) => {
  console.error(`yt capture: ${msg}`)
  process.exit(1)
}

function setup(args, valued) {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt capture')
  if (isRecording(config, root)) fail('OBS is recording: wait for it to stop')
  const pos = []
  const opt = {}
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--again') opt.again = true
    else if (args[i] === valued && args[i + 1]) opt.value = args[++i]
    else if (args[i].startsWith('--')) fail(`unknown option ${args[i]}`)
    else pos.push(args[i])
  }
  return { root, config, pos, opt }
}

const readJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'))
  } catch (e) {
    return fail(`could not read ${f}: ${e.message}`)
  }
}

const ffmpeg = (a) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...a], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffmpeg: ${String(r.stderr ?? r.error).trim().split('\n').at(-1)}`)
}

/** The seconds of a clip that are black. */
function blackSeconds(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-vf', 'blackdetect=d=0.1:pix_th=0.04', '-an', '-f', 'null', '-'], { encoding: 'utf8' })
  return [...String(r.stderr).matchAll(/black_duration:([\d.]+)/g)].reduce((a, m) => a + Number(m[1]), 0)
}

/** Films one shot. Returns { file, frames, different, log, errors, problem }. */
async function film(browser, spec, s, out) {
  const { width = 1280, height = 720, fps = 30, tick = 60, seed = 1 } = spec
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)))
  const tmp = mkdtempSync(join(tmpdir(), 'yt-stepped-'))
  const ev = (code) => page.evaluate(code)
  const step = (n) => page.evaluate((k) => window.__step(k), n)
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  try {
    await page.setViewport({ width, height, deviceScaleFactor: 1 })
    await page.evaluateOnNewDocument(clockScript, s.seed ?? seed, tick)
    if (spec.before) await page.evaluateOnNewDocument(spec.before)
    await page.goto(localUrl(spec.base, s.url), { waitUntil: 'load', timeout: 45000 })
    // the first frames of a page that is still loading are black: step it slowly until it says it is ready
    for (let i = 0; i < 60; i++) { await step(1); await wait(16) }
    if (s.ready ?? spec.ready) {
      const until = Date.now() + 30000
      while (!(await ev(s.ready ?? spec.ready))) {
        if (Date.now() > until) throw new Error('the page was never ready (its "ready" stayed false for 30 s)')
        await step(1)
        await wait(40)
      }
    }
    if (s.style ?? spec.style) await page.addStyleTag({ content: s.style ?? spec.style })
    if (s.start) await ev(s.start)
    for (let n = Math.round((s.warm ?? 0) * tick); n > 0; n -= 2) {
      if (s.each) await ev(s.each)
      await step(Math.min(2, n))
    }
    const actions = [...(s.actions ?? [])].sort((a, b) => a.t - b.t)
    const frames = Math.round(s.seconds * fps)
    const hashes = []
    const log = []
    for (const [i, n] of ticksPerFrame(frames, { fps, tick, speed: s.speed ?? 1 }).entries()) {
      while (actions.length && actions[0].t <= i / fps + 1e-9) {
        const a = actions.shift()
        if (a.down) await page.keyboard.down(a.down)
        if (a.up) await page.keyboard.up(a.up)
        if (a.press) await page.keyboard.press(a.press)
        if (a.eval) await ev(a.eval)
      }
      if (s.each) await ev(s.each)
      await step(n)
      if (s.log) log.push(await ev(s.log))
      const shot = await page.screenshot({ type: 'jpeg', quality: 95 })
      hashes.push(createHash('sha1').update(shot).digest('hex'))
      writeFileSync(join(tmp, `f${String(i).padStart(5, '0')}.jpg`), shot)
    }
    const problem = frameProblem(hashes, s.minDifferent ?? 0.1)
    ffmpeg(['-framerate', String(fps), '-i', join(tmp, 'f%05d.jpg'), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-threads', '8', '-an', out])
    const black = blackSeconds(out)
    return { frames, different: new Set(hashes).size, log, errors, problem: problem ?? (black > s.seconds / 2 ? `${black.toFixed(1)} of ${s.seconds} s are black` : null) }
  } finally {
    await page.close().catch(() => {})
    rmSync(tmp, { recursive: true, force: true })
  }
}

export async function runStepped(args) {
  const { root, config, pos, opt } = setup(args, '--only')
  if (pos.length !== 1) fail('usage: yt capture stepped <shots.json> [--only a,b] [--again]')
  const spec = readJson(resolve(root, expandHome(pos[0])))
  const bad = shotsProblems(spec)
  if (bad.length) fail(bad.join('\n'))
  const only = opt.value?.split(',')
  const shots = spec.shots.filter((s) => !only || only.includes(s.id))
  if (!shots.length) fail(`no shot named ${opt.value}`)
  const dir = steppedDir(config)
  mkdirSync(dir, { recursive: true })
  const there = shots.filter((s) => existsSync(join(dir, `${s.id}.mp4`)))
  if (there.length && !opt.again) fail(`already filmed: ${there.map((s) => s.id).join(', ')} (--again films them again, next to the old ones)`)
  const executablePath = chromePath() ?? config.browser?.path
  if (!executablePath || !existsSync(executablePath)) fail('no headless Chrome on this Mac (yt doctor says how)')
  const puppeteer = createRequire(new URL('../motion/package.json', import.meta.url))('puppeteer-core')
  const release = acquireHeavySlot('yt capture stepped')
  let failed = 0
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--mute-audio', '--hide-scrollbars'] })
  try {
    for (const s of shots) {
      let name = s.id
      for (let n = 2; existsSync(join(dir, `${name}.mp4`)); n++) name = `${s.id}-${n}`
      const out = join(dir, `${name}.mp4`)
      try {
        const r = await film(browser, spec, s, out)
        writeFileSync(join(dir, `${name}.json`), `${JSON.stringify({ shot: s.id, url: localUrl(spec.base, s.url), seconds: s.seconds, fps: spec.fps ?? 30, frames: r.frames, different: r.different, standin: s.standin ?? null, problem: r.problem, errors: r.errors.slice(0, 5), log: r.log }, null, 1)}\n`)
        if (r.problem) failed++
        console.log(`${r.problem ? 'problem' : 'ok'}  ${out}: ${r.frames} frames, ${r.different} different${r.problem ? `; ${r.problem}` : ''}${r.errors.length ? `; the page threw: ${r.errors[0]}` : ''}`)
      } catch (e) {
        failed++
        console.log(`failed  ${s.id}: ${e.message}`)
      }
    }
  } finally {
    await browser.close().catch(() => {})
    release?.()
  }
  if (failed) fail(`${failed} of ${shots.length} shots need a look`)
}

export function runSound(args) {
  const { root, config, pos, opt } = setup(args, '--cues')
  if (pos.length !== 1 || !opt.value) fail('usage: yt capture sound <shot.json> --cues <cues.json> [--again]')
  const file = resolve(root, expandHome(pos[0]))
  const shot = readJson(file)
  if (!Array.isArray(shot.log) || !shot.log.length) fail(`${file} has no cue log: give the shot a "log" and film it again`)
  const cuesFile = resolve(root, expandHome(opt.value))
  const map = readJson(cuesFile)
  const sounds = new Map()
  const gains = new Map()
  for (const [name, c] of Object.entries(map)) {
    const f = resolve(dirname(cuesFile), expandHome(typeof c === 'string' ? c : String(c?.file ?? '')))
    if (!existsSync(f)) fail(`cue "${name}": no file at ${f}`)
    sounds.set(name, decodeMono(f))
    gains.set(name, Number(c?.gainDb ?? 0))
  }
  const cues = cuesOf(shot.log, shot.fps).map((c) => ({ ...c, gainDb: c.gainDb + (gains.get(c.name) ?? 0) }))
  const { samples, missing } = mixCues(cues, sounds, { seconds: shot.seconds, rate: RATE })
  const out = file.replace(/\.json$/, '.wav')
  if (existsSync(out) && !opt.again) fail(`${out} is there already (--again makes it again)`)
  writeWav(out, samples)
  console.log(`wrote ${out}: ${cues.length} cues${missing.length ? `, no sound for ${missing.join(', ')}` : ''}`)
  if (!cues.length) console.log(`warning: the log of ${basename(file)} has no cue, so this is silence`)
}

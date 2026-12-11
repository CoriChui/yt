// yt capture replay <game.json> --replay <file> --plan <aims.json> --out <dir> [--profile <dir>] [--dpr 3] [--speed <game s per video s>]
//                   [--slow-from <game s>] [--slow-speed <game s per video s>] [--end <game s>] [--ts <k>] [--chrome <path>]
//                   [--preload <file>[=name] | none=<name>]... [--frozen <frames>] [--progress <file>]
//     films a game's replay headless with a camera that follows the plan: <out>/follow.mp4, aims-log.json, clock crops
// yt capture calibrate <game.json> --replay <file> --out <dir> [--profile <dir>] [--dpr 3] [--speed 3.3] [--frames 300]
//     a short run that reads the game clock and finds the page clock scale for the asked speed: <out>/calibration.json
// yt capture queue <log> --when "<text>" [--from-start] [--poll 30] -- <yt capture replay args>
//     waits for a line in a log (a match ending), then films, one capture at a time
// yt capture verify <capture-dir> --events <events.jsonl> [--game <game.json>] [--box halfU,halfV]
//     is each moment's subject inside the camera's frame: <capture-dir>/verify.json
// yt capture plan <track.json> --side <name|both> [--hold 12] [--override t:rx,ry[:why]]... [--out <file>]
//     the camera plan from a game track
// Always headless, ffmpeg at utility priority. How-to: docs/how-to/capture-a-game-replay.md.
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { acquireHeavySlot } from '../core/lib/heavy-lock.mjs'
import { FF_THREADS, heavyCmd } from '../core/lib/ffthreads.mjs'
import { expandHome, loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { loadTemplates, readClock } from './lib/clock-ocr.mjs'
import { calibratedTs, clockTracker, firstTs, gamePerFrame, loadGame, minimapPoint, slowTs, speedOff } from './lib/game.mjs'
import { decodePng } from './lib/png.mjs'
import { endLine, endWatch, openEncoder, parsePreload, waitForLine } from './lib/guard.mjs'
import { parseOverride, planBoth, planSide, trackProblems } from './lib/plan.mjs'
import { parseEvents, summarize, verifyMoments } from './lib/verify.mjs'

const TIMEWARP = readFileSync(new URL('./lib/timewarp.js', import.meta.url), 'utf8')
const CAL = 'calibration.json'
const TOLERANCE = 0.03 // a calibration pass this close to the asked speed is done
const WARN = 0.05 // a capture this far off the asked speed says so

const fail = (msg, code = 1) => {
  console.error(`yt capture: ${msg}`)
  process.exit(code)
}

/** --name value flags; names in `many` may repeat and come back as lists, `bare` ones take no value. */
function parse(args, valued, { many = [], bare = [] } = {}) {
  const pos = []
  const opt = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (bare.includes(a)) opt[a.slice(2)] = true
    else if (valued.includes(a) || many.includes(a)) {
      if (i + 1 >= args.length) return { error: `${a} needs a value` }
      const k = a.slice(2)
      if (many.includes(a)) (opt[k] ??= []).push(args[++i])
      else opt[k] = args[++i]
    } else if (a.startsWith('--')) return { error: `unknown option ${a}` }
    else pos.push(a)
  }
  return { pos, opt }
}

const abs = (p) => resolve(process.cwd(), expandHome(p))
const numOpt = (opt, k, dflt) => {
  if (opt[k] == null) return dflt
  const v = Number(opt[k])
  if (!(v > 0)) fail(`--${k} needs a number over 0`, 2)
  return v
}

/** No heavy job while OBS records, inside a video folder or not. */
function refuseWhileRecording() {
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch { root = null }
  let config
  try { config = loadConfig(root, { lenient: true, failSoft: true }).config } catch { return }
  if (isRecording(config, root)) fail('OBS is recording: a capture is a heavy job, run it after yt rec stop')
}

/** Every headless Chrome the motion tools, Puppeteer or Playwright downloaded, newest version first. */
export function headlessChromes(home = homedir(), env = process.env) {
  const found = []
  const add = (bin) => { if (existsSync(bin) && !found.includes(bin)) found.push(bin) }
  if (env.HYPERFRAMES_BROWSER_PATH) add(env.HYPERFRAMES_BROWSER_PATH)
  const pup = env.PUPPETEER_CACHE_DIR ? join(env.PUPPETEER_CACHE_DIR, 'chrome-headless-shell') : join(home, '.cache', 'puppeteer', 'chrome-headless-shell')
  for (const base of [join(home, '.cache', 'hyperframes', 'chrome', 'chrome-headless-shell'), pup]) {
    let vs = []
    try { vs = readdirSync(base) } catch { continue }
    for (const v of vs) for (const sub of (() => { try { return readdirSync(join(base, v)) } catch { return [] } })()) if (sub.startsWith('chrome-headless-shell')) add(join(base, v, sub, 'chrome-headless-shell'))
  }
  const pw = env.PLAYWRIGHT_BROWSERS_PATH || join(home, 'Library', 'Caches', 'ms-playwright')
  try {
    for (const d of readdirSync(pw).filter((n) => n.startsWith('chromium_headless_shell-'))) for (const sub of readdirSync(join(pw, d))) add(join(pw, d, sub, 'chrome-headless-shell'))
  } catch { /* no Playwright browsers */ }
  const version = (bin) => {
    const m = String(spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 10000 }).stdout).match(/(\d+)\.(\d+)\.(\d+)\.(\d+)/)
    return m ? m.slice(1).map(Number) : [0]
  }
  const withV = found.map((bin) => ({ bin, v: version(bin) }))
  withV.sort((a, b) => { for (let i = 0; i < 4; i++) if ((b.v[i] ?? 0) !== (a.v[i] ?? 0)) return (b.v[i] ?? 0) - (a.v[i] ?? 0); return 0 })
  return withV.map((x) => x.bin)
}

/** Other capture runs on this Mac right now: they slow every screenshot, so a calibration only holds for the same number. */
function othersRunning() {
  const r = spawnSync('pgrep', ['-f', 'capture/capture.mjs (replay|calibrate)'], { encoding: 'utf8' })
  return String(r.stdout).split('\n').filter((p) => p && Number(p) !== process.pid).length
}

/** The arguments every browser run shares, checked: the game, the replay, the profile, the out folder. */
function common(pos, opt, usage) {
  if (pos.length !== 1 || !opt.replay || !opt.out) fail(usage, 2)
  const game = loadGame(abs(pos[0]))
  if (game.problems.length) fail(`${pos[0]}:\n${game.problems.join('\n')}`)
  const replay = abs(opt.replay)
  if (!existsSync(replay)) fail(`no replay at ${replay}`)
  const profile = opt.profile ?? game.cfg.profile
  if (!profile) fail('name the browser profile that holds the game files with --profile (each camera needs its own copy)', 2)
  const prof = abs(profile)
  if (!existsSync(prof) || !statSync(prof).isDirectory()) fail(`no browser profile at ${prof}`)
  const out = abs(opt.out)
  const dpr = numOpt(opt, 'dpr', 3)
  const speed = numOpt(opt, 'speed', game.cfg.speed.default)
  return { game, cfg: game.cfg, replay, prof, out, dpr, speed, fps: game.cfg.fps ?? 25 }
}

/** Opens the game headless on its profile and loads the replay with the config's steps. */
async function openGame({ cfg, replay, prof, dpr, chrome, preload = [] }) {
  const executablePath = chrome ? abs(chrome) : headlessChromes()[0]
  if (!executablePath || !existsSync(executablePath)) fail('no headless Chrome on this Mac (yt doctor says how), or name one with --chrome')
  const puppeteer = createRequire(new URL('../motion/package.json', import.meta.url))('puppeteer-core')
  let browser
  try {
    browser = await puppeteer.launch({
      executablePath, headless: true, userDataDir: prof, defaultViewport: { ...cfg.viewport, deviceScaleFactor: dpr },
      args: [...(cfg.chromeArgs ?? []), '--mute-audio', '--hide-scrollbars'],
    })
  } catch (e) {
    fail(`the browser did not start on ${prof}: ${e.message.split('\n')[0]}. A profile open in another capture is locked: each camera needs its own copy.`)
  }
  const page = (await browser.pages())[0] ?? await browser.newPage()
  await page.evaluateOnNewDocument(TIMEWARP)
  const load = cfg.load
  for (let i = 0; ; i++) {
    try {
      await page.goto(cfg.url, { waitUntil: 'load', timeout: load.timeoutMs ?? 60000 })
      break
    } catch (e) {
      if (i >= (load.retries ?? 4)) throw e
      console.log(`load retry ${i + 1}: ${e.message.split('\n')[0]}`)
      await sleep(load.retryWaitMs ?? 10000)
    }
  }
  await preloadFiles(page, preload, cfg)
  const stem = basename(replay).replace(/\.[^.]+$/, '')
  const fill = (s) => s.replaceAll('{replayStem}', stem).replaceAll('{replayFile}', basename(replay))
  for (const s of load.steps) {
    if (s.clickText != null) await clickText(page, fill(s.clickText), !!s.exact, s.timeoutMs ?? 90000)
    else if (s.upload) {
      const input = await page.waitForSelector(s.upload, { timeout: s.timeoutMs ?? 90000 })
      await input.uploadFile(replay)
    } else if (s.click) await page.mouse.click(...s.click)
    else if (s.press) await page.keyboard.press(s.press)
    if (s.waitMs) await sleep(s.waitMs)
  }
  return { browser, page }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Clicks the middle of the innermost visible element whose text is `text` (or holds it). */
async function clickText(page, text, exact, timeout) {
  const h = await page.waitForFunction((t, ex) => {
    const hit = (e) => { const s = (e.textContent ?? '').trim(); return ex ? s === t : s.includes(t) }
    const all = [...document.querySelectorAll('body *')].filter(hit)
    const inner = all.filter((e) => ![...e.children].some(hit))
    for (const e of inner) {
      const r = e.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) return [r.x + r.width / 2, r.y + r.height / 2]
    }
    return null
  }, { timeout, polling: 500 }, text, exact)
  const [x, y] = await h.jsonValue()
  await page.mouse.click(x, y)
}

/** The ffmpeg that turns piped JPEG frames into an x264 mp4, at utility priority. If it dies, writes stop quietly and dead() says so. */
function encoder(file, fps, crf = 16) {
  const [cmd, args] = heavyCmd('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'faster', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-threads', String(FF_THREADS), file])
  return openEncoder(() => spawn(cmd, args, { stdio: ['pipe', 'inherit', 'inherit'] }), file)
}

/** Puts files into the page's own storage (OPFS) before the game reads it, then reloads: an override file the game
 * must find next to its own files (a custom rules file, say). file null removes the name. */
async function preloadFiles(page, items, cfg) {
  if (!items.length) return
  const specs = items.map((i) => ({ name: i.name, text: i.file ? readFileSync(abs(i.file), 'utf8') : null }))
  const names = await page.evaluate(async (list) => {
    const root = await navigator.storage.getDirectory()
    for (const { name, text } of list) {
      if (text == null) { try { await root.removeEntry(name) } catch (e) { if (e.name !== 'NotFoundError') throw e } }
      else { const fh = await root.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(text); await w.close() }
    }
    const out = []
    for await (const [n] of root.entries()) out.push(n)
    return out
  }, specs)
  console.log(`preload: ${specs.map((x) => `${x.text == null ? 'removed' : 'wrote'} ${x.name}`).join(', ')} | storage: ${names.join(',')}`)
  await page.reload({ waitUntil: 'load', timeout: cfg.load.timeoutMs ?? 60000 })
}

/** What both loops need from the page: the clock and a frame. */
function filmer(page, cfg, templates) {
  const crop = cfg.clock.crop
  return {
    async clock(part = 'elapsed') {
      const png = await page.screenshot({ type: 'png', clip: crop })
      return readClock(decodePng(png), templates, cfg.clock, part)?.seconds ?? null
    },
    saveClock: (file) => page.screenshot({ path: file, type: 'png', clip: crop }),
    frame: () => page.screenshot({ type: 'jpeg', quality: 92 }),
    setTs: (k) => page.evaluate((v) => window.__setTs(v), k),
  }
}

export async function runPlan(args) {
  const usage = 'usage: yt capture plan <track.json> --side <name|both> [--hold 12] [--override t:rx,ry[:why]]... [--out <file>]'
  const { pos, opt, error } = parse(args, ['--side', '--hold', '--out'], { many: ['--override'] })
  if (error) fail(`${error}\n${usage}`, 2)
  if (pos.length !== 1 || !opt.side) fail(usage, 2)
  const file = abs(pos[0])
  let track
  try { track = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { fail(`could not read ${file}: ${e.message}`) }
  const bad = trackProblems(track)
  if (bad.length) fail(bad.join('\n'))
  const hold = numOpt(opt, 'hold', 12)
  let overrides
  try { overrides = (opt.override ?? []).map(parseOverride) } catch (e) { fail(e.message, 2) }
  let aims
  try {
    aims = opt.side === 'both' ? planBoth(track, { hold, overrides }) : planSide(track, opt.side, { hold, overrides })
  } catch (e) { fail(e.message) }
  const out = opt.out ? abs(opt.out) : join(dirname(file), `aims-${opt.side}.json`)
  writeFileSync(out, `${JSON.stringify(aims)}\n`)
  const kinds = {}
  for (const a of aims) kinds[a.why.split('-')[0]] = (kinds[a.why.split('-')[0]] ?? 0) + 1
  console.log(`${out}: ${aims.length} aims for ${opt.side} over game ${aims[0]?.t ?? 0} to ${track.seconds.at(-1).t} s (${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')})`)
}

export async function runCalibrate(args) {
  const usage = 'usage: yt capture calibrate <game.json> --replay <file> --out <dir> [--profile <dir>] [--dpr 3] [--speed 3.3] [--frames 300] [--ts <first guess>] [--chrome <path>]'
  const { pos, opt, error } = parse(args, ['--replay', '--out', '--profile', '--dpr', '--speed', '--frames', '--ts', '--chrome', '--passes'])
  if (error) fail(`${error}\n${usage}`, 2)
  const c = common(pos, opt, usage)
  const frames = Math.round(numOpt(opt, 'frames', 300))
  const passes = Math.round(numOpt(opt, 'passes', 3))
  refuseWhileRecording()
  mkdirSync(c.out, { recursive: true })
  const templates = loadTemplates(c.game.templates)
  const alongside = othersRunning()
  const release = acquireHeavySlot('yt capture calibrate')
  const { browser, page } = await openGame({ ...c, chrome: opt.chrome })
  const f = filmer(page, c.cfg, templates)
  const ff = encoder(join(c.out, 'calibration.mp4'), c.fps)
  const every = c.cfg.clock.every ?? 5
  const maxJump = c.cfg.clock.maxJump ?? 5
  const done = []
  let ts = numOpt(opt, 'ts', firstTs(c.cfg, c.dpr))
  try {
    const clk = clockTracker(Math.max(c.cfg.clock.start ?? 0, (await f.clock()) ?? 0), maxJump)
    let frame = 0
    for (let p = 0; p < passes; p++) {
      await f.setTs(ts)
      const reads = []
      const raw = []
      for (let i = 0; i < frames; i++, frame++) {
        if (frame % every === 0) {
          const v = await f.clock()
          raw.push(v)
          if (clk.take(v)) reads.push({ frame: i, s: v })
        }
        await ff.write(await f.frame())
      }
      const gpf = gamePerFrame(reads)
      if (!gpf) fail(`pass ${p + 1}: the clock did not move in ${frames} frames (${reads.length} good reads after game ${clk.now()} s; it read ${raw.slice(-8).join(', ')}). Is the replay playing? Look at ${join(c.out, 'calibration.mp4')}.`)
      const played = gpf * c.fps
      const next = calibratedTs({ ts, gamePerFrame: gpf, speed: c.speed, fps: c.fps })
      done.push({ ts: +ts.toFixed(5), frames, goodReads: reads.length, gamePerFrame: +gpf.toFixed(5), speed: +played.toFixed(3), nextTs: +next.toFixed(5) })
      console.log(`pass ${p + 1}: page clock ${ts.toFixed(4)} played ${played.toFixed(2)} game s per video s (asked ${c.speed})`)
      if (Math.abs(played / c.speed - 1) <= TOLERANCE) break
      ts = next
    }
  } finally {
    await ff.end().catch((e) => console.error(e.message))
    await browser.close().catch(() => {})
    release?.()
  }
  const last = done.at(-1)
  const hit = Math.abs(last.speed / c.speed - 1) <= TOLERANCE
  const rec = { game: c.cfg.name, dpr: c.dpr, fps: c.fps, speed: c.speed, ts: +(hit ? last.ts : last.nextTs).toFixed(5), verified: hit, alongside, viewport: c.cfg.viewport, at: new Date().toISOString(), passes: done }
  writeFileSync(join(c.out, CAL), `${JSON.stringify(rec, null, 1)}\n`)
  console.log(`${join(c.out, CAL)}: page clock ${rec.ts} for ${c.speed} game s per video s at ${c.dpr}x${hit ? '' : ' (not verified: the last pass was off, run calibrate again)'}${alongside ? `, with ${alongside} other capture running` : ''}`)
}

export async function runReplay(args) {
  const usage = 'usage: yt capture replay <game.json> --replay <file> --plan <aims.json> --out <dir> [--profile <dir>] [--dpr 3] [--speed <game s per video s>] [--slow-from <game s>] [--slow-speed <game s per video s>] [--end <game s>] [--ts <k>] [--chrome <path>] [--preload <file>[=name] | none=<name>]... [--frozen <frames>] [--progress <file>]'
  const { pos, opt, error } = parse(args, ['--replay', '--plan', '--out', '--profile', '--dpr', '--speed', '--slow-from', '--slow-speed', '--end', '--ts', '--chrome', '--crf', '--frozen', '--progress'], { many: ['--preload'] })
  if (error) fail(`${error}\n${usage}`, 2)
  if (!opt.plan) fail(usage, 2)
  const c = common(pos, opt, usage)
  const planFile = abs(opt.plan)
  let plan
  try { plan = JSON.parse(readFileSync(planFile, 'utf8')) } catch (e) { fail(`could not read the plan ${planFile}: ${e.message}`) }
  if (!Array.isArray(plan) || plan.some((a) => ![a?.t, a?.rx, a?.ry].every(Number.isFinite))) fail(`${planFile}: a plan is a list of { t, rx, ry, why } (yt capture plan makes one)`)
  plan = [...plan].sort((a, b) => a.t - b.t)
  const slowFrom = opt['slow-from'] != null ? numOpt(opt, 'slow-from') : 0
  const slowSpeed = numOpt(opt, 'slow-speed', c.cfg.speed.slow ?? c.speed / 3)
  // the page clock scale: --ts, else the calibration in the out folder for this DPR
  let ts = opt.ts != null ? numOpt(opt, 'ts') : null
  const notes = []
  if (ts == null) {
    let cal = null
    try { cal = JSON.parse(readFileSync(join(c.out, CAL), 'utf8')) } catch { cal = null }
    if (!cal) fail(`no ${CAL} in ${c.out}: run yt capture calibrate with the same --out, --dpr and the same other captures running (or give --ts)`)
    if (cal.dpr !== c.dpr) fail(`${CAL} was made at ${cal.dpr}x and this run is ${c.dpr}x: calibrate again at ${c.dpr}x`)
    ts = cal.ts * c.speed / cal.speed
    if (cal.speed !== c.speed) notes.push(`calibrated for ${cal.speed} game s per video s, scaled to ${c.speed}`)
    const now = othersRunning()
    if (now !== cal.alongside) notes.push(`calibrated with ${cal.alongside} other capture running and now ${now}: the speed will be off (two at once ran 15% faster in the first 4K run). Calibrate the same way you film.`)
  }
  for (const n of notes) console.log(`note: ${n}`)
  let preload
  try { preload = (opt.preload ?? []).map(parsePreload) } catch (e) { fail(e.message, 2) }
  for (const p of preload) if (p.file && !existsSync(abs(p.file))) fail(`--preload: no file at ${abs(p.file)}`)
  refuseWhileRecording()
  mkdirSync(join(c.out, 'clock'), { recursive: true })
  const templates = loadTemplates(c.game.templates)
  const label = basename(c.out)
  const progress = opt.progress ? abs(opt.progress) : null
  const say = (text) => {
    console.log(text)
    if (progress) { try { appendFileSync(progress, `${new Date().toTimeString().slice(0, 5)} ${label} ${text}\n`) } catch { /* a progress log that can't be written never stops a capture */ } }
  }
  say('start')
  const release = acquireHeavySlot('yt capture replay')
  const every = c.cfg.clock.every ?? 5
  const maxJump = c.cfg.clock.maxJump ?? 5
  const pad = c.cfg.endPadFrames ?? 100
  const park = c.cfg.mousePark
  const sTs = slowTs(ts, c.speed, slowSpeed)
  const watch = endWatch({ frozenFrames: Math.round(numOpt(opt, 'frozen', c.cfg.endWatch?.frozenFrames ?? 60)), stallReads: c.cfg.endWatch?.stallReads ?? 80 })
  const log = []
  const reads = []
  let frame = 0
  let bad = 0
  let endFrame = -1
  let slowStart = -1
  let end
  let ff
  let browser
  let f
  let clk
  let reason = 'game-end'
  let failure = null
  const t0 = Date.now()
  try {
    const opened = await openGame({ ...c, chrome: opt.chrome, preload })
    browser = opened.browser
    const { page } = opened
    f = filmer(page, c.cfg, templates)
    const first = await f.clock()
    end = opt.end != null ? numOpt(opt, 'end') : await f.clock('total')
    if (!end) throw new Error('could not read the replay\'s total time from its clock: give --end <game s>')
    clk = clockTracker(Math.max(c.cfg.clock.start ?? 0, first ?? 0), maxJump)
    const start = clk.now()
    const maxFrames = Math.ceil(((end - start) / Math.min(c.speed, slowSpeed)) * c.fps * 1.5) + pad + 500
    let next = 0
    while (next + 1 < plan.length && plan[next + 1].t <= clk.now()) next++
    ff = encoder(join(c.out, 'follow.mp4'), c.fps, opt.crf ?? 16)
    await f.setTs(ts)
    say(`filming ${basename(c.replay)} at ${c.dpr}x: game ${start} to ${end} s, page clock ${ts.toFixed(4)}${slowFrom ? `, slow motion from ${slowFrom} s at ${sTs.toFixed(4)}` : ''}`)
    let stop = null
    while (frame < maxFrames && (endFrame < 0 || frame < endFrame + pad)) {
      if (endFrame < 0 && clk.now() >= end - 1) endFrame = frame
      if (next < plan.length && plan[next].t <= clk.now()) {
        const a = plan[next++]
        await page.mouse.click(...minimapPoint(c.cfg.minimap, a.rx, a.ry))
        if (park) await page.mouse.move(...park)
        await f.saveClock(join(c.out, 'clock', `${String(frame).padStart(6, '0')}.png`))
        log.push({ frame, videoS: frame / c.fps, estGame: +clk.now().toFixed(2), aimT: a.t, rx: a.rx, ry: a.ry, why: a.why })
      }
      if (slowFrom && slowStart < 0 && clk.now() >= slowFrom) { slowStart = frame; await f.setTs(sTs) }
      if (frame % every === 0) {
        const v = await f.clock()
        if (clk.take(v)) reads.push({ frame, s: v })
        bad = clk.bad
        stop = watch.clock(v)
      }
      const buf = await f.frame()
      await ff.write(buf)
      if (ff.dead()) { stop = 'encoder-died'; break }
      frame++
      stop ??= watch.frame(buf)
      if (stop) break
      if (frame % 1500 === 0) console.log(`frame ${frame}, game ${clk.now()} s, wall ${((Date.now() - t0) / 1000).toFixed(0)} s`)
    }
    if (stop) { reason = endFrame >= 0 ? `${stop}-after-end` : stop; if (stop === 'encoder-died') throw new Error('ffmpeg died while filming') }
    else if (endFrame < 0) { reason = 'frame-guard'; say(`warning: stopped at the frame guard (${maxFrames}) before game ${end} s`) }
  } catch (e) {
    failure = e
    reason = 'error'
  } finally {
    try { await ff?.end() } catch (e) { if (!failure) { failure = e; reason = 'encoder-died' } else console.error(e.message) }
    await f?.saveClock(join(c.out, 'clock', `end-${frame}.png`)).catch(() => {})
    await browser?.close().catch(() => {})
    release?.()
  }
  const base = gamePerFrame(reads.filter((r) => slowStart < 0 || r.frame < slowStart))
  const slow = slowStart >= 0 ? gamePerFrame(reads.filter((r) => r.frame >= slowStart && (endFrame < 0 || r.frame <= endFrame))) : null
  const measured = { speed: base ? +(base * c.fps).toFixed(3) : null, slowSpeed: slow ? +(slow * c.fps).toFixed(3) : null }
  const warnings = [...notes]
  const w1 = measured.speed && speedOff(c.speed, measured.speed, WARN)
  if (w1) warnings.push(w1)
  const w2 = measured.slowSpeed && speedOff(slowSpeed, measured.slowSpeed, WARN)
  if (w2) warnings.push(`slow motion ${w2}`)
  const early = !failure && endFrame < 0 && reason !== 'frame-guard'
  if (early) warnings.push(`stopped early by ${reason} at game ${clk?.now()} s, before the replay's end at ${end} s`)
  const status = failure ? 'failed' : early || reason === 'frame-guard' ? 'early' : 'ok'
  const ended = { status, reason, game: clk ? +clk.now().toFixed(1) : null, frame, ...(failure ? { error: failure.message.split('\n')[0] } : {}) }
  writeFileSync(join(c.out, 'aims-log.json'), `${JSON.stringify({
    game: c.cfg.name, replay: basename(c.replay), plan: planFile, dpr: c.dpr, fps: c.fps, frames: frame, endFrame, endGame: end ?? null, ended,
    slowFrom, slowStartFrame: slowStart, speed: c.speed, slowSpeed, baseTs: +ts.toFixed(5), slowTs: +sTs.toFixed(5), measured,
    badClockReads: bad, goodClockReads: reads.length, warnings, aims: log,
  }, null, 1)}\n`)
  if (!failure) say(`${join(c.out, 'follow.mp4')}: ${frame} frames (${(frame / c.fps).toFixed(1)} s), ${log.length} aims, played ${measured.speed ?? '?'} game s per video s${measured.slowSpeed ? `, slow ${measured.slowSpeed}` : ''}, ${bad} bad clock reads, wall ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  for (const w of warnings) if (!notes.includes(w)) say(`warning: ${w}`)
  // the end line is always last, whatever ended the run (hook point for yt job: it keeps this line and the exit code)
  say(endLine(ended))
  if (failure) { process.exitCode = 1; throw failure }
}

/** yt capture queue: wait for a line in a log, then film. */
export async function runQueue(args) {
  const usage = 'usage: yt capture queue <log> --when "<text>" [--from-start] [--poll 30] -- <yt capture replay args>'
  const cut = args.indexOf('--')
  if (cut < 0) fail(usage, 2)
  const { pos, opt, error } = parse(args.slice(0, cut), ['--when', '--poll'], { bare: ['--from-start'] })
  if (error) fail(`${error}\n${usage}`, 2)
  if (pos.length !== 1 || !opt.when || cut === args.length - 1) fail(usage, 2)
  const file = abs(pos[0])
  const pollMs = numOpt(opt, 'poll', 30) * 1000
  console.log(`queue: waiting for "${opt.when}" in ${file}`)
  const got = await waitForLine(file, opt.when, { fromEnd: !opt['from-start'], pollMs }).catch((e) => fail(e.message))
  console.log(`queue: line ${got.at}: ${got.line}`)
  // one capture at a time: wait until no other capture runs (the heavy slot then covers the rest)
  while (othersRunning() > 0) await sleep(pollMs)
  await runReplay(args.slice(cut + 1))
}

/** yt capture verify: is each moment's subject inside the camera's frame. */
export async function runVerify(args) {
  const usage = 'usage: yt capture verify <capture-dir> --events <events.jsonl> [--game <game.json>] [--box halfU,halfV]'
  const { pos, opt, error } = parse(args, ['--events', '--game', '--box'])
  if (error) fail(`${error}\n${usage}`, 2)
  if (pos.length !== 1 || !opt.events) fail(usage, 2)
  const dir = abs(pos[0])
  let log, events
  try { log = JSON.parse(readFileSync(join(dir, 'aims-log.json'), 'utf8')) } catch (e) { fail(`no usable aims-log.json in ${dir}: ${e.message}`) }
  try { events = parseEvents(readFileSync(abs(opt.events), 'utf8')) } catch (e) { fail(e.message) }
  let box = null
  if (opt.box) { const [halfU, halfV] = opt.box.split(',').map(Number); if (halfU > 0 && halfV > 0) box = { halfU, halfV } }
  if (!box && opt.game) { const g = loadGame(abs(opt.game)); box = g.cfg?.view ?? null }
  if (!box) fail('the camera box is not known: give --box halfU,halfV (half the view in map diamond units: u = rx - ry, v = rx + ry), or a game config with "view": { halfU, halfV }', 2)
  const rows = verifyMoments(log, events, box)
  writeFileSync(join(dir, 'verify.json'), `${JSON.stringify({ box, at: new Date().toISOString(), summary: summarize(rows), moments: rows }, null, 1)}\n`)
  for (const r of rows) console.log(`${r.id.padEnd(24)} ${r.inFrame.padEnd(8)} ${String(Math.round(r.share * 100)).padStart(3)}%  game ${r.t0}-${r.t1}${r.note ? `  (${r.note})` : ''}`)
  const sum = summarize(rows)
  console.log(`${join(dir, 'verify.json')}: ${sum.yes} yes, ${sum.partial} partial, ${sum.no} no`)
  if (sum.no) process.exitCode = 1
}

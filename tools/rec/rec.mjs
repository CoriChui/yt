#!/usr/bin/env node
// yt rec start [--force] [--wait-window]   check the scene's audio and its shot test, start recording, the watchdog
//                          and caffeinate (no sleep while recording); writes <out>/state/recording.json
// yt rec stop              stop recording, the watchdog and caffeinate; removes recording.json
// yt rec status            recording or not, timecode, speed, scene, watchdog, last log lines
// yt rec check             one capture check of the live scene (repoints a stalled window), then its
//                          capture rate in distinct pictures a second; exit 1 when choppy
// yt rec preflight [--wait-window] [--allow-floating <n>] [--ignore-floating <prefix>]
//                          everything that must be true before an on-camera step; exit 1 on any FAIL
//                          --wait-window (start, preflight): the scene's window opens later; a missing window
//                          is a warning and the capture stays stalled until the watchdog finds it
// yt rec test <scene> [--seconds <n>]
//                          the picture and sound test before a new kind of shot: records n seconds
//                          (default 10), measures the file, keeps it, logs the result for rec start
// yt rec watch             the watchdog (yt rec start runs it in the background)
// How-to: docs/how-to/record-a-session.md.
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { ObsError, obsRequests } from '../obs/lib/obs.mjs'
import { obsProcessRunning } from '../obs/lib/reach.mjs'
import { busyFor } from '../obs/lib/busy.mjs'
import { protect } from './lib/protect.mjs'
import { isRecording } from '../../hooks/lib/context.mjs'
import { createChapter } from '../obs/lib/obs.mjs'
import { addMarker } from '../marker/lib/log.mjs'
import { audioProblems, sceneConfig } from './lib/audio.mjs'
import { start, status, stop } from './lib/control.mjs'
import { preflightLines, runPreflight } from './lib/preflight.mjs'
import { candidatesPreflight, runCandidates } from '../packaging/lib/candidates-run.mjs'
import { makeProbe } from './lib/probe.mjs'
import { preflightOptions } from './lib/session.mjs'
import { appendLog, clearRecording, pidAlive, statePaths } from './lib/state.mjs'
import { readOurPid } from './lib/pids.mjs'
import { fileSettled, measureClip, runShotTest } from './lib/shot-test.mjs'
import { checkCapture, checkCaptureWaiting, createWatchdog, runWatch } from './lib/watchdog.mjs'
import { settingsHash, wallCheck, wallSettingsFiles } from '../wall/lib/wall.mjs'
import { resolve as resolvePath } from 'node:path'
import { classifyRate } from './lib/watch.mjs'
import { exitIfOff } from '../capture/lib/settings.mjs'

// a final video records nothing: the off line before any argument or OBS call
exitIfOff()

const USAGE = 'usage: yt rec start [--force] [--wait-window] | stop [--force] | status | check | preflight [--wait-window] [--allow-floating <n>] [--ignore-floating <prefix>] | test <scene> [--seconds <n>] [--force]'
const [step, ...rest] = process.argv.slice(2)
const STEPS = ['start', 'stop', 'status', 'check', 'preflight', 'test', 'watch']
let floatOpts = {}
let testArgs = null
const usage = (msg = USAGE) => {
  console.error(msg)
  process.exit(2)
}
if (!STEPS.includes(step)) usage()
const force = rest.includes('--force') && ['start', 'stop', 'test'].includes(step)
if (force) rest.splice(rest.indexOf('--force'), 1)
const waitWindow = ['start', 'preflight'].includes(step) && rest.includes('--wait-window')
if (waitWindow) rest.splice(rest.indexOf('--wait-window'), 1)
if (step === 'test') {
  const [scene, ...more] = rest
  if (!scene || scene.startsWith('--') || !(more.length === 0 || (more.length === 2 && more[0] === '--seconds'))) usage('usage: yt rec test <scene> [--seconds <n>] [--force]')
  const seconds = more.length ? Number(more[1]) : null
  if (more.length && !(Number.isInteger(seconds) && seconds >= 3 && seconds <= 120)) usage('yt rec test: --seconds takes a whole number from 3 to 120')
  testArgs = { scene, seconds }
} else if (step === 'preflight') {
  try { floatOpts = preflightOptions(rest) } catch (e) { usage(`yt rec preflight: ${e.message}`) }
} else if (rest.length) usage()
const fail = (msg) => {
  console.error(`yt rec ${step}: ${msg}`)
  process.exit(1)
}

let config
let root
try {
  root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const loaded = loadConfig(root)
  if (loaded.errors.length) fail(loaded.errors.join('\n'))
  config = loaded.config
} catch (e) {
  fail(e.message)
}
const paths = statePaths(config, root)
mkdirSync(paths.dir, { recursive: true })

const obs = (requests) => obsRequests(requests, { config })
const probe = makeProbe(config, obs, root)
const log = (msg) => appendLog(paths.dir, msg)
// the watchdog's markers go into the same log as the owner's, so the edit and moments see them
const marker = async (name) => {
  const m = await addMarker(paths.markers, name, { chapter: (n) => createChapter(n, { config }), source: 'watchdog' })
  if (!m.chapter) log(`marker ${m.id} "${name}" logged without an OBS chapter: ${m.error}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const world = { config, obs, now: () => Date.now(), log, marker, sleep, obsRunning: () => obsProcessRunning(), ...probe, writeRate: (r) => writeFileSync(paths.rate, JSON.stringify({ at: new Date().toISOString(), ...r })), clearRecording: () => clearRecording(paths.dir) }

const ctx = {
  config,
  obs,
  checkCapture: (gapMs) => (waitWindow ? checkCaptureWaiting : checkCapture)(world, gapMs),
  obsRunning: () => obsProcessRunning(),
  protect: (file) => protect(file),
  state: paths.dir,
  alive: pidAlive,
  watchPid: () => readOurPid(paths.watchPid, 'watch'),
  spawnWatch: () => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'watch'], { stdio: 'ignore', detached: true, env: { ...process.env, YT_PROJECT: process.env.YT_PROJECT ?? '' } })
    child.unref()
    writeFileSync(paths.watchPid, String(child.pid))
    return child.pid
  },
  caffeinate: {
    start: () => {
      if (readOurPid(paths.caffeinatePid, 'caffeinate')) return
      const c = spawn('caffeinate', ['-dis'], { stdio: 'ignore', detached: true })
      c.unref()
      writeFileSync(paths.caffeinatePid, String(c.pid))
    },
    stop: () => {
      const pid = readOurPid(paths.caffeinatePid, 'caffeinate')
      if (pid) process.kill(pid)
      rmSync(paths.caffeinatePid, { force: true })
    },
  },
  kill: (pid) => process.kill(pid),
  now: () => new Date(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
}

async function check() {
  const { scene, state, why } = await checkCapture(world)
  const lines = [`rec: ${scene} capture ${state}${why ? `: ${why}` : ''}`]
  const cfg = sceneConfig(config, scene)
  if (cfg?.kind !== 'window' || state === 'stalled, recreated') return { ok: true, lines }
  const rate = await probe.measureRate(cfg)
  const w = config.recording.watch
  const verdict = classifyRate(rate, { minObsPerSec: w.rateMinObsPerSec, windowMoving: w.rateWindowMoving })
  const note = { still: 'the window is not moving enough to judge: make it move and run again', choppy: `CHOPPY: the window moves but OBS gives under ${w.rateMinObsPerSec} pictures a second`, ok: 'ok' }[verdict]
  lines.push(`rec: ${cfg.name} capture rate: ${rate.obs.toFixed(1)} pictures/s in OBS (${note})`)
  return { ok: verdict !== 'choppy', lines }
}

async function preflight() {
  const pf = config.recording.preflight
  const results = await runPreflight({
    ...probe,
    recordStatus: async () => (await obs([['GetRecordStatus']]))[0],
    now: () => Date.now(),
    sleep,
    watchPid: ctx.watchPid,
    checkCapture: () => (waitWindow ? checkCaptureWaiting : checkCapture)(world, 2000),
    audio: async () => {
      const [prog] = await obs([['GetCurrentProgramScene']])
      return audioProblems(obs, sceneConfig(config, prog.currentProgramSceneName ?? prog.sceneName))
    },
    minFreeGb: pf.minFreeGb,
    speedMin: pf.speedMin,
    caffeinateAlive: () => Boolean(readOurPid(paths.caffeinatePid, 'caffeinate')),
    candidates: () => candidatesPreflight(runCandidates({ root, config, fixture: null, mode: 'before' })),
    wall: config.wall?.enabled ? () => wallCheck(paths.dir, settingsHash(wallSettingsFiles({ cwd: resolvePath(root, config.wall.cwd ?? '.'), root }))) : null,
  }, floatOpts)
  const failed = results.filter((r) => !r.ok)
  const lines = preflightLines(results)
  log(`preflight: ${failed.length ? `${failed.length} failed: ${failed.map((r) => r.name).join('; ')}` : 'all clear'}`)
  return { ok: failed.length === 0, lines }
}

async function shotTest() {
  const shotCtx = { config, obs, state: paths.dir, sleep, now: () => new Date(), fileReady: (f) => fileSettled(f, sleep), measure: measureClip }
  const r = await runShotTest(shotCtx, testArgs.scene, { seconds: testArgs.seconds ?? config.recording.test?.seconds ?? 10 })
  log(`test: ${testArgs.scene} ${r.ok ? 'passed' : 'failed'}`)
  return r
}

async function watch() {
  writeFileSync(paths.watchPid, String(process.pid))
  log('watch: started')
  const end = await runWatch(createWatchdog(world), { sleep, log, marker, intervalMs: config.recording.watch.intervalMs })
  rmSync(paths.watchPid, { force: true })
  rmSync(paths.rate, { force: true })
  return { ok: end === 'done', lines: [] }
}

// someone else using OBS: commands that change it keep out (reading ones never do), unless --force
if (['start', 'stop', 'test'].includes(step)) {
  try {
    const reasons = await busyFor({ config, root, watchPid: ctx.watchPid(), forStop: step === 'stop', recordingFile: paths.recording, recordingNow: async () => (await obs([['GetRecordStatus']]))[0].outputActive })
    if (reasons.length && !force) fail(`OBS is busy: ${reasons.join('; ')}. Wait for it, or use --force.`)
    if (reasons.length) console.log(`rec: going past a busy OBS (--force): ${reasons.join('; ')}`)
  } catch (e) {
    if (!(e instanceof ObsError)) throw e // OBS out of reach: the step itself says why
  }
}

try {
  const run = { start, stop, status }[step]
  const r = run ? await run(ctx, { force }) : await { check, preflight, test: shotTest, watch }[step]()
  for (const line of r.lines) console.log(line)
  process.exit(r.ok ? 0 : 1)
} catch (e) {
  if (!(e instanceof ObsError)) throw e
  fail(e.message)
}

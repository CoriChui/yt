#!/usr/bin/env node
// yt obs scene <name>     switch OBS to a scene (case doesn't matter); live switching by hand uses OBS hotkeys
// yt obs window <scene>   point a scene's window capture at the newest window matching its pattern
// yt obs window <scene> --pid <pid> [--title <part>]   ... at the window a process owns (one whose title keeps
//                          changing, like an agent's own terminal window). A process with several windows
//                          is refused unless --title narrows it to one.
// yt obs window <scene> --self   ... at the window the caller types in (walks up to its terminal app; if
//                          the app has several windows, marks the caller's tty with a unique title)
// yt obs setup [--apply]   the scenes and inputs recording.scenes needs: prints what is missing, and
//                          with --apply creates it. Never edits or removes what is there.
// Scenes, inputs and window patterns come from recording.scenes in the video's config.
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { ObsError, obsRequests, repointWindow, resolveScene, windowRegex } from './lib/obs.mjs'
import { applySetup, describe, displayUuid, needsDisplayUuid, planSetup, readObsState } from './lib/setup.mjs'
import { busyFor } from './lib/busy.mjs'
import { listWindows, pickByPid, selfWindow } from './lib/pidwindow.mjs'
import { dropTarget, saveTarget } from './lib/target.mjs'
import { readOurPid } from '../rec/lib/pids.mjs'
import { statePaths } from '../rec/lib/state.mjs'

const USAGE = 'usage: yt obs scene <name> | window <scene> [--pid <pid> [--title <part>] | --self] | setup [--apply]  (--force: change OBS even while something else uses it)'
const [step, ...args] = process.argv.slice(2)
const force = args.includes('--force')
const argv = args.filter((a) => a !== '--force')
// window options: --pid <n>, --title <part>, --self
const opt = { pid: null, title: null, self: false }
const rest = []
let optsOk = true
for (let i = 0; i < argv.length; i++) {
  if (step === 'window' && argv[i] === '--self') opt.self = true
  else if (step === 'window' && (argv[i] === '--pid' || argv[i] === '--title')) {
    const v = argv[++i]
    if (v === undefined) optsOk = false
    else if (argv[i - 1] === '--pid') (/^\d+$/.test(v) ? (opt.pid = Number(v)) : (optsOk = false))
    else opt.title = v
  } else rest.push(argv[i])
}
if (opt.self && (opt.pid !== null || opt.title !== null)) optsOk = false
if (opt.title !== null && opt.pid === null) optsOk = false
const okArgs = optsOk && (step === 'setup' ? rest.length === 0 || (rest.length === 1 && rest[0] === '--apply') : ['scene', 'window'].includes(step) && rest.length === 1)
if (!okArgs) {
  console.error(USAGE)
  process.exit(2)
}
const fail = (msg) => {
  console.error(`yt obs ${step}: ${msg}`)
  process.exit(1)
}

let config
let root = null
try {
  root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  const loaded = loadConfig(root)
  if (loaded.errors.length) fail(loaded.errors.join('\n'))
  config = loaded.config
} catch (e) {
  fail(e.message)
}
const obs = (requests) => obsRequests(requests, { config })
const realIo = {
  ps: () => spawnSync('ps', ['-A', '-o', 'pid=,ppid=,tty=,command='], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).stdout ?? '',
  windows: listWindows,
  writeTty: (tty, text) => { try { writeFileSync(`/dev/${tty}`, text) } catch {} },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  marker: () => `yt-self-${process.pid}-${Date.now()}`,
}

// someone else using OBS: switching scenes, repointing and setup keep out, unless --force
if (!force && (step !== 'setup' || rest[0] === '--apply')) {
  try {
    const reasons = await busyFor({ config, root, watchPid: readOurPid(statePaths(config, root).watchPid, 'watch'), recordingNow: async () => (await obs([['GetRecordStatus']]))[0].outputActive })
    if (reasons.length) fail(`OBS is busy: ${reasons.join('; ')}. Wait for it, or use --force.`)
  } catch (e) {
    if (!(e instanceof ObsError)) throw e
  }
}

try {
  if (step === 'scene') {
    const [{ scenes }] = await obs([['GetSceneList']])
    const name = resolveScene(scenes, rest[0])
    await obs([['SetCurrentProgramScene', { sceneName: name }]])
    console.log(`scene: ${name}`)
  } else if (step === 'setup') {
    const state = await readObsState(obs, config)
    let plan = planSetup(state, config)
    if (needsDisplayUuid(plan, config)) plan = planSetup(state, config, { displayUuid: displayUuid() })
    if (!plan.length) console.log('setup: OBS has every scene and input recording.scenes needs')
    else {
      for (const a of plan) console.log(`${rest[0] === '--apply' ? 'doing' : 'would'}: ${describe(a)}`)
      if (rest[0] === '--apply') {
        await applySetup(obs, plan)
        console.log(`setup: done, ${plan.length} change${plan.length === 1 ? '' : 's'}. Point window captures at their windows with yt obs window <scene>.`)
      } else console.log('setup: nothing changed. Run yt obs setup --apply to make these changes.')
    }
  } else {
    const scenes = config.recording?.scenes ?? {}
    const key = Object.keys(scenes).find((k) => k.toLowerCase() === rest[0].toLowerCase())
    if (!key) fail(`no scene "${rest[0]}" in recording.scenes (have: ${Object.keys(scenes).join(', ')})`)
    const targets = statePaths(config, root).windowTargets
    if (opt.self || opt.pid !== null) {
      const found = opt.self
        ? await selfWindow({ io: realIo, from: process.pid })
        : pickByPid(listWindows(), opt.pid, opt.title)
      if (found.error) fail(found.error)
      const id = await repointWindow(obs, scenes[key], null, { windowId: found.id, verifyFrame: true })
      saveTarget(targets, key, { pid: opt.self ? found.app : opt.pid, id, ...(opt.title ? { title: opt.title } : {}) })
      console.log(`window: "${scenes[key].input}" captures window ${id} of process ${opt.self ? found.app : opt.pid} (the watchdog repoints it by that process)`)
    } else {
      const id = await repointWindow(obs, scenes[key], windowRegex(scenes[key], config))
      dropTarget(targets, key)
      console.log(`window: "${scenes[key].input}" captures window ${id}`)
    }
  }
} catch (e) {
  if (!(e instanceof ObsError)) throw e
  fail(e.message)
}

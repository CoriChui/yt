#!/usr/bin/env node
// yt obs scene <name>     switch OBS to a scene (case doesn't matter); live switching by hand uses OBS hotkeys
// yt obs window <scene>   point a scene's window capture at the newest window matching its pattern
// yt obs setup [--apply]   the scenes and inputs recording.scenes needs: prints what is missing, and
//                          with --apply creates it. Never edits or removes what is there.
// Scenes, inputs and window patterns come from recording.scenes in the video's config.
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { ObsError, obsRequests, repointWindow, resolveScene, windowRegex } from './lib/obs.mjs'
import { applySetup, describe, planSetup, readObsState } from './lib/setup.mjs'

const USAGE = 'usage: yt obs scene <name> | window <scene> | setup [--apply]'
const [step, ...rest] = process.argv.slice(2)
const okArgs = step === 'setup' ? rest.length === 0 || (rest.length === 1 && rest[0] === '--apply') : ['scene', 'window'].includes(step) && rest.length === 1
if (!okArgs) {
  console.error(USAGE)
  process.exit(2)
}
const fail = (msg) => {
  console.error(`yt obs ${step}: ${msg}`)
  process.exit(1)
}

let config
try {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  const loaded = loadConfig(root)
  if (loaded.errors.length) fail(loaded.errors.join('\n'))
  config = loaded.config
} catch (e) {
  fail(e.message)
}
const obs = (requests) => obsRequests(requests, { config })

try {
  if (step === 'scene') {
    const [{ scenes }] = await obs([['GetSceneList']])
    const name = resolveScene(scenes, rest[0])
    await obs([['SetCurrentProgramScene', { sceneName: name }]])
    console.log(`scene: ${name}`)
  } else if (step === 'setup') {
    const plan = planSetup(await readObsState(obs, config), config)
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
    const id = await repointWindow(obs, scenes[key], windowRegex(scenes[key], config))
    console.log(`window: "${scenes[key].input}" captures window ${id}`)
  }
} catch (e) {
  if (!(e instanceof ObsError)) throw e
  fail(e.message)
}

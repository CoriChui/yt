#!/usr/bin/env node
// yt obs scene <name>     switch OBS to a scene (case doesn't matter); live switching by hand uses OBS hotkeys
// yt obs window <scene>   point a scene's window capture at the newest window matching its pattern
// Scenes, inputs and window patterns come from recording.scenes in the video's config.
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { ObsError, obsRequests, repointWindow, resolveScene, windowRegex } from './lib/obs.mjs'

const USAGE = 'usage: yt obs scene <name> | window <scene>'
const [step, ...rest] = process.argv.slice(2)
if (!['scene', 'window'].includes(step) || rest.length !== 1) {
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

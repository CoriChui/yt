#!/usr/bin/env node
// yt motion render <motion.json> [options]   render the motion list's shots (HyperFrames)
// yt motion render <motion.json> --part intro --chain   a quick test of one part: its shots joined in cut order into one silent mp4 (640x360, 30 fps; --full for the 720p draft) and a join sheet
// yt motion check <motion.json> [options]    read the renders back at phone size
// The motion list defaults to motion.json in the video folder.
// yt motion measure <shot.mp4|shot> [--per-frame] [--json]   every frame of a render: blinks, blank or muddy frames, text size, edges, empty areas
// yt motion starters                        list the starter scenes (working 3D, light and shader-transition scenes to copy), with their status
// yt motion library [--port N]               open the motion library page: browse, stack components, save a recipe
// yt motion recipes                          list the saved recipes
// yt motion prompt <recipe> [--target video|hyperframes|still] [--length <sec>]   print the composed prompt
// yt motion use <recipe>                     in a video folder: write the recipe and its prompt into motion.json ("recipe")
// yt motion suggest "<shot>" [--screen] [--pick id,id,...]   propose a stack from the catalog, save it as a draft recipe
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { resolveProjectRoot } from '../core/lib/project.mjs'
import { LIBRARY_COMMANDS, LIBRARY_USAGE, libraryMain } from './lib/library/cli.mjs'

const USAGE = `usage: yt motion render|check [motion.json] [--only a,b] [--part name] [--chain [--full]] [--still] [--final]\n       yt motion measure <shot.mp4|shot> [--per-frame] [--json]\n${LIBRARY_USAGE}`
const [sub, ...rest] = process.argv.slice(2)
if (LIBRARY_COMMANDS.includes(sub)) {
  try {
    process.exit(await libraryMain(sub, rest))
  } catch (e) {
    console.error(`yt motion: ${e.message}`)
    process.exit(1)
  }
}
if (sub === 'starters') {
  const { listStarters, startersText } = await import('./lib/starters.mjs')
  console.log(startersText(listStarters(join(import.meta.dirname, 'hf'))))
  process.exit(0)
}
if (sub === 'measure') {
  try {
    const { main } = await import('./measure.mjs')
    process.exit((await main(rest)) ? 0 : 1)
  } catch (e) {
    console.error(`yt motion: ${e.message}`)
    process.exit(1)
  }
}
if (sub !== 'render' && sub !== 'check') {
  console.error(USAGE)
  process.exit(2)
}
// the motion list: the first argument that is a file, else the video folder's motion.json
if (!rest[0] || rest[0].startsWith('--')) {
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { console.error(`yt motion: ${e.message}`); process.exit(1) }
  if (!root || !existsSync(join(root, 'motion.json'))) {
    console.error('yt motion: give a motion list, or run it in a video folder with motion.json')
    process.exit(1)
  }
  rest.unshift(join(root, 'motion.json'))
}
try {
  const { main } = await import(sub === 'render' ? './render.mjs' : './check.mjs')
  process.exit((await main(rest)) ? 0 : 1)
} catch (e) {
  console.error(`yt motion: ${e.message}`)
  process.exit(1)
}

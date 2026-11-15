#!/usr/bin/env node
// yt motion render <motion.json> [options]   render the motion list's shots (HyperFrames, or Remotion for a shot that says "engine": "remotion")
// yt motion check <motion.json> [options]    read the renders back at phone size
// The motion list defaults to motion.json in the video folder.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { resolveProjectRoot } from '../core/lib/project.mjs'

const USAGE = 'usage: yt motion render|check [motion.json] [--only a,b] [--still] [--final]'
const [sub, ...rest] = process.argv.slice(2)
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

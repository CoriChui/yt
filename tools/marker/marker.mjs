#!/usr/bin/env node
// yt marker <name>   a chapter marker in the OBS recording running now, logged with its time and id
// yt marker undo     void the newest marker (OBS can't remove a chapter, so the log wins; the edit
//                    reads the log)
// How-to: docs/how-to/record-a-session.md.
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { createChapter } from '../obs/lib/obs.mjs'
import { statePaths } from '../rec/lib/state.mjs'
import { addMarker, undoMarker } from './lib/log.mjs'
import { exitIfOff } from '../capture/lib/settings.mjs'

// a final video records nothing: the off line before any argument or OBS call
exitIfOff()

const args = process.argv.slice(2)
const name = args.join(' ').trim()
if (!name) {
  console.error('usage: yt marker <name> | yt marker undo')
  process.exit(2)
}
const fail = (msg) => {
  console.error(`yt marker: ${msg}`)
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
const file = statePaths(config, root).markers

if (args.length === 1 && args[0] === 'undo') {
  const m = await undoMarker(file)
  if (!m) fail('no marker to undo')
  console.log(`voided marker ${m.id} "${m.name}" (${m.at}). The OBS chapter stays in the file; the edit skips it.`)
} else {
  const m = await addMarker(file, name, { chapter: (n) => createChapter(n, { config }), source: 'owner' })
  if (m.chapter) console.log(`marker ${m.id} "${m.name}" logged. Undo: yt marker undo`)
  else {
    console.error(`marker ${m.id} "${m.name}" logged, but OBS has no chapter for it: ${m.error}. Undo: yt marker undo`)
    process.exit(1)
  }
}

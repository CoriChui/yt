#!/usr/bin/env node
// yt eval snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>] [--replace]
//   freezes a video's cut list and config into <output base>/_eval/<name>/, with a manifest of the media it uses
//   (path, size, mtime, hash; the media itself is never copied). Refuses to write over a snapshot unless --replace.
// yt eval pipeline [<name>] [--full] [--accept "<why>"]
//   runs the light golden run (--full adds preview and qa, heavy) on a snapshot and compares it with its saved good run.
//   Exit 0 same as the baseline, 1 differences or a refusal (OBS recording, another heavy job, an invalid cut), 2 the snapshot is broken or
//   there is no usable baseline yet. The baseline changes only with --accept. --full also runs the replays in <snapshot>/replays.json.
//   Every run is refused while OBS records or another heavy job runs.
// The files written: cut.json, video.json (its output pointed inside the snapshot), audio/, verify/ocr-cache.json,
// packaging/ (text files only), manifest.json and notes.md (what was changed in the copy).
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { heavyOutsiders } from '../rec/lib/session.mjs'

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { evalRoot } from './lib/paths.mjs'
import { heavyGuard } from './lib/pipeline.mjs'
import { runPipeline } from './lib/run-pipeline.mjs'
import { snapshot } from './lib/snapshot.mjs'

const fail = (msg) => {
  console.error(`yt eval: ${msg}`)
  process.exit(1)
}

const FLAGS = new Set(['--cut', '--video', '--audio', '--ocr', '--packaging'])

function parse(args) {
  const opts = { replace: false }
  const names = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--replace') opts.replace = true
    else if (FLAGS.has(a)) {
      if (args[i + 1] === undefined || args[i + 1].startsWith('--')) fail(`${a} needs a value`)
      opts[a.slice(2)] = resolve(process.cwd(), args[++i])
    } else if (a.startsWith('-')) fail(`unknown option ${a}`)
    else names.push(a)
  }
  return { opts, names }
}

const [sub, ...rest] = process.argv.slice(2)
if (sub === 'snapshot') {
  const { opts, names } = parse(rest)
  if (names.length !== 1 || !/^[a-z0-9][a-z0-9-]*$/.test(names[0])) fail('usage: yt eval snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>] [--replace] (name: lowercase letters, digits, dashes)')
  if (!opts.cut || !opts.video) fail('--cut and --video are both needed')
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
  const { config } = loadConfigOrExit(root, 'yt eval')
  const dest = join(evalRoot(config), names[0])
  try {
    const r = snapshot({ name: names[0], cutFile: opts.cut, videoFile: opts.video, audioDir: opts.audio, ocrCache: opts.ocr, packagingDir: opts.packaging, dest, replace: opts.replace })
    console.log(`froze ${names[0]} in ${dest}: ${r.manifest.files.length} media files in the manifest, ${r.mapped.length} change${r.mapped.length === 1 ? '' : 's'} to the cut list`)
    if (r.missing.length) console.log(`${r.missing.length} media file${r.missing.length === 1 ? ' was' : 's were'} not on disk (listed in notes.md)`)
  } catch (e) {
    fail(e.message)
  }
} else if (sub === 'pipeline') {
  const names = []
  let full = false
  let accept = null
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (a === '--full') full = true
    else if (a === '--accept') {
      if (rest[i + 1] === undefined || rest[i + 1].startsWith('--') || !rest[i + 1].trim()) fail('--accept needs a reason in words: --accept "<why>"')
      accept = rest[++i]
    } else if (a.startsWith('-')) fail(`unknown option ${a}`)
    else names.push(a)
  }
  const name = names[0] ?? 'ep1'
  if (names.length > 1 || !/^[a-z0-9][a-z0-9-]*$/.test(name)) fail('usage: yt eval pipeline [<name>] [--full] [--accept "<why>"]')
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
  const { config } = loadConfigOrExit(root, 'yt eval')
  const evalDir = evalRoot(config)
  // every run is guarded, light too: the timeline step can run ffmpeg
  const busy = () => {
    const ps = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,%cpu=,comm='], { encoding: 'utf8' }).stdout ?? ''
    return heavyGuard({ recording: isRecording(config, root), heavy: heavyOutsiders(ps) })
  }
  let r
  try {
    const { buildSteps } = await import('../roughcut/build.mjs')
    r = runPipeline({ buildStepsFn: buildSteps, snapshotDir: join(evalDir, name), evalDir, name, full, accept, busy })
  } catch (e) {
    fail(e.message)
  }
  for (const l of r.lines) (r.refused ? console.error : console.log)(l)
  process.exit(r.exit)
} else {
  fail(`usage: yt eval snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>] [--replace] | pipeline [<name>] [--full] [--accept "<why>"]`)
}

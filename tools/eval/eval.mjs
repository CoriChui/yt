#!/usr/bin/env node
// yt eval snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>] [--replace]
//   freezes a video's cut list and config into <output base>/_eval/<name>/, with a manifest of the media it uses
//   (path, size, mtime, hash; the media itself is never copied). Refuses to write over a snapshot unless --replace.
// yt eval pipeline [<name>] [--full] [--accept "<why>"]
//   runs the light golden run (--full adds preview and qa, heavy) on a snapshot and compares it with its saved good run.
//   Exit 0 same as the baseline, 1 differences or a refusal (OBS recording, another heavy job, an invalid cut), 2 the snapshot is broken or
//   there is no usable baseline yet. The baseline changes only with --accept. --full also runs the replays in <snapshot>/replays.json.
//   Every run is refused while OBS records or another heavy job runs.
// yt eval agents prepare [--kind <k>] [--only <id,...>]   one folder per case in <eval folder>/runs/<date>-<n>/, inputs and a brief each (no agent is run)
// yt eval agents score <run>   scores the helpers' output.json / output.2.json, appends one agents row to the history, prints the compare
// yt eval agents due           the kinds never scored, or whose agent files changed since their last scored run
// yt eval glitch [<video folder>] "<m:ss.s>" "<what>" [--owner "<words>"] [--rule <id>]
//   appends one row to <video folder>/glitches.jsonl (the folder defaults to the current video folder)
// The files written: cut.json, video.json (its output pointed inside the snapshot), audio/, verify/ocr-cache.json,
// packaging/ (text files only), manifest.json and notes.md (what was changed in the copy).
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isRecording } from '../../hooks/lib/context.mjs'
import { heavyOutsiders } from '../rec/lib/session.mjs'

import { findProjectRoot, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { evalRoot } from './lib/paths.mjs'
import { scoreRun } from './lib/agents.mjs'
import { readCase } from './lib/cases.mjs'
import { glitchRow } from './lib/glitch.mjs'
import { readHistory } from './lib/history.mjs'
import { AGENT_FILES, KINDS, dueKinds, gitChangedSince, nextRunDir, prepareRun } from './lib/prepare.mjs'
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
} else if (sub === 'agents') {
  const [action, ...args] = rest
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
  const { config } = loadConfigOrExit(root, 'yt eval')
  const evalDir = evalRoot(config)
  const casesDir = join(evalDir, 'cases')
  const historyFile = join(evalDir, 'history.jsonl')
  if (action === 'prepare') {
    let kind = null
    let only = null
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--kind' || args[i] === '--only') {
        if (args[i + 1] === undefined || args[i + 1].startsWith('--')) fail(`${args[i]} needs a value`)
        if (args[i] === '--kind') kind = args[++i]
        else only = args[++i].split(',').map((s) => s.trim()).filter(Boolean)
      } else fail(`unknown option ${args[i]}`)
    }
    if (kind && !KINDS.includes(kind)) fail(`--kind must be one of ${KINDS.join(', ')}`)
    const ids = existsSync(casesDir) ? readdirSync(casesDir).filter((d) => existsSync(join(casesDir, d, 'case.json'))).sort() : []
    const all = ids.map((d) => ({ ...readCase(join(casesDir, d)), dir: join(casesDir, d) }))
    const bad = all.filter((c) => c.problems.length)
    if (bad.length) fail(`cases with problems: ${bad.map((c) => `${basename(c.dir)} (${c.problems.join('; ')})`).join(' | ')}`)
    if (only) {
      const missing = only.filter((id) => !all.some((c) => c.case.id === id))
      if (missing.length) fail(`no such case: ${missing.join(', ')}`)
    }
    const picked = all.filter((c) => (!kind || c.case.kind === kind) && (!only || only.includes(c.case.id)))
    if (!picked.length) fail(`no cases to prepare in ${casesDir}`)
    const runDir = nextRunDir(join(evalDir, 'runs'))
    try { for (const f of prepareRun(picked, runDir)) console.log(join(f, 'brief.md')) } catch (e) { fail(e.message) }
    console.log(`run folder: ${runDir}`)
  } else if (action === 'score') {
    if (args.length !== 1) fail('usage: yt eval agents score <run folder or run name>')
    const runDir = isAbsolute(args[0]) || existsSync(resolve(process.cwd(), args[0])) ? resolve(process.cwd(), args[0]) : join(evalDir, 'runs', args[0])
    try {
      const r = scoreRun({ runDir, casesDir, historyFile, config, root })
      for (const l of r.lines) console.log(l)
      for (const n of r.notes) console.log(`note: ${n}`)
    } catch (e) { fail(e.message) }
  } else if (action === 'due') {
    const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
    let due
    try { due = dueKinds(readHistory(historyFile), (paths, since) => gitChangedSince(repo, paths, since)) } catch (e) { fail(e.message) }
    if (!due.length) console.log('no kind is due')
    for (const k of due) console.log(`${k} is due (${AGENT_FILES[k].join(', ')})`)
  } else fail('usage: yt eval agents prepare [--kind <k>] [--only <id,...>] | score <run> | due')
} else if (sub === 'glitch') {
  const pos = []
  let owner
  let rule
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (a === '--owner' || a === '--rule') {
      if (rest[i + 1] === undefined) fail(`${a} needs a value`)
      if (a === '--owner') owner = rest[++i]
      else rule = rest[++i]
    } else if (a.startsWith('--')) fail(`unknown option ${a}`)
    else pos.push(a)
  }
  const usage = 'usage: yt eval glitch [<video folder>] "<m:ss.s>" "<what>" [--owner "<words>"] [--rule <id>]'
  let folder = null
  if (pos.length === 3) {
    const d = resolve(process.cwd(), pos.shift())
    if (!existsSync(d) || !statSync(d).isDirectory() || !existsSync(join(d, 'video.json'))) fail(`${d} is not a video folder (no video.json)`)
    folder = d
  } else if (pos.length === 2) {
    try { folder = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
    if (!folder) fail('not in a video folder (no video.json here or above); give the folder first')
  } else fail(usage)
  let row
  try { row = glitchRow({ time: pos[0], what: pos[1], owner, rule, now: new Date() }) } catch (e) { fail(e.message) }
  appendFileSync(join(folder, 'glitches.jsonl'), `${JSON.stringify(row)}\n`)
  console.log(`logged a glitch at ${row.time} in ${join(folder, 'glitches.jsonl')}`)
} else {
  fail(`usage: yt eval snapshot <name> --cut <file> --video <file> [--audio <dir>] [--ocr <file>] [--packaging <dir>] [--replace] | pipeline [<name>] [--full] [--accept "<why>"] | agents prepare|score|due | glitch [<video folder>] "<m:ss.s>" "<what>" [--owner "<words>"] [--rule <id>]`)
}

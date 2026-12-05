#!/usr/bin/env node
// yt trace run <shot.trace.json> [steps] [--keys=1,6]   trace a pose sheet onto the rig: steps any of split, register, body, fit,
//                                                     polish, hands, score (default: all but split, in order)
// yt trace split <shot.trace.json>                    each pose of the sheet as pose-<key>.png, and poses.json (blob and cell boxes)
// yt trace eyes <shot.trace.json>                     every key's eye white and pupil -> <out>/eyes.json (after body)
// yt trace lint <shot.mjs>                            every drawing of a traced shot: reach, locked straight, wrist bend, the
//                                                     shot's props(t), propLint, the page's draw, and leg length against
//                                                     body height at the shot's framing (exit 1 on any flag)
// yt trace contact <shot.mp4> <out.png> <x0,y0,x1,y1> <t0:t1> [step 12] [cols 6] [camera s,cx,cy]   every drawing cropped, timed
// yt trace sil <out.png> <label=still.png>...         silhouette stills side by side, labelled
//
// The character's body colour (trace.body.color), the glove library (trace.gloves) and the traced-hands file (trace.hands)
// come from the video's and channel's config. See docs/how-to/trace-a-pose-sheet.md.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { findProjectRoot, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { PY_DIR, pyEnv, traceSettings } from './lib/config.mjs'
import { lintShotFile } from './lib/lint.mjs'

const USAGE = 'usage: yt trace run <shot.trace.json> [steps] [--keys=a,b] | split <shot.trace.json> | eyes <shot.trace.json> | lint <shot.mjs> | contact <shot.mp4> <out.png> <x0,y0,x1,y1> <t0:t1> [step] [cols] [camera] | sil <out.png> <label=still.png>...'
const STEPS = ['split', 'register', 'body', 'fit', 'polish', 'hands', 'score']

const fail = (m, code = 1) => {
  console.error(`yt trace: ${m}`)
  process.exit(code)
}

/** the video folder for a file argument: the one holding the file, else the one the shell is in */
function rootFor(file) {
  return (file && findProjectRoot(path.dirname(path.resolve(file)))) ?? resolveProjectRoot({ cwd: process.cwd(), env: process.env })
}

function settingsFor(file) {
  const root = rootFor(file)
  const { config } = loadConfigOrExit(root, 'yt trace')
  return traceSettings(config, { root })
}

/** runs a python step at utility priority (a fit is a heavy job); returns its exit code */
function py(script, args, settings) {
  const cmd = process.platform === 'darwin' ? 'taskpolicy' : 'python3'
  const argv = [...(process.platform === 'darwin' ? ['-c', 'utility', 'python3'] : []), '-B', path.join(PY_DIR, script), ...args]
  const r = spawnSync(cmd, argv, { stdio: 'inherit', env: pyEnv(settings) })
  if (r.error) fail(`could not start python3: ${r.error.message}`)
  return r.status ?? 1
}

const [sub, ...rest] = process.argv.slice(2)
const needFile = (f, what) => {
  if (!f || f.startsWith('--')) fail(USAGE, 2)
  if (!fs.existsSync(f)) fail(`no ${what} at ${f}`)
}

if (sub === 'run' || sub === 'split') {
  const [cfg, ...more] = rest
  needFile(cfg, 'trace config')
  const steps = sub === 'split' ? ['split'] : more[0] && !more[0].startsWith('--') ? more[0].split(',') : null
  for (const s of steps ?? []) if (!STEPS.includes(s)) fail(`unknown step "${s}". Steps: ${STEPS.join(', ')}`, 2)
  const keys = more.find((a) => a.startsWith('--keys='))
  process.exit(py('trace_shot.py', [path.resolve(cfg), ...(steps ? [steps.join(',')] : []), ...(keys ? [keys] : [])], settingsFor(cfg)))
} else if (sub === 'eyes') {
  needFile(rest[0], 'trace config')
  process.exit(py('trace_eyes.py', [path.resolve(rest[0])], settingsFor(rest[0])))
} else if (sub === 'lint') {
  needFile(rest[0], 'shot module')
  let out
  try {
    out = await lintShotFile(rest[0], { proportion: settingsFor(rest[0]).proportion })
  } catch (e) {
    fail(e.message)
  }
  console.log(out.legs)
  console.log(out.length ? out.join('\n') : 'lint clean')
  console.log(`${out.length} flags`)
  process.exit(out.length ? 1 : 0)
} else if (sub === 'contact' || sub === 'sil') {
  if (rest.length < (sub === 'contact' ? 4 : 2)) fail(USAGE, 2)
  process.exit(py('sheets.py', [sub, ...rest], settingsFor(null)))
} else fail(USAGE, 2)

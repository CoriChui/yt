#!/usr/bin/env node
// yt cut lint [cut.json]           the cut list against its schema; every problem placed on the timeline
// yt cut story [cut.json] [--json] the story shape checks, thresholds from config
// The cut list defaults to cut.json in the video folder. yt build runs these in order.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { readCut } from './lib/cut.mjs'
import { lint } from './lib/lint.mjs'
import { analyzeStory, formatReport } from './lib/story.mjs'
import { timelineStarts } from './lib/timeline.mjs'

const USAGE = 'usage: yt cut lint|story [cut.json] [--json]'

function fail(msg, code = 1) {
  console.error(`yt cut: ${msg}`)
  process.exit(code)
}

function context(args) {
  let root
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { fail(e.message) }
  if (!root) fail(`run yt cut in a video folder (no video.json in ${process.cwd()} or above)`)
  const { config, errors } = loadConfig(root)
  for (const e of errors) console.error(`yt cut: config problem, defaults used: ${e}`)
  const file = resolve(args.find(a => !a.startsWith('--')) ?? resolve(root, 'cut.json'))
  let raw
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    fail(`could not read the cut list ${file}: ${e.message}`)
  }
  return { root, config, file, raw }
}

function runLint(args) {
  const { config, file, raw } = context(args)
  const { problems } = lint(raw, { config })
  if (!problems.length) {
    console.log(`yt cut lint: ${file} is clean`)
    return
  }
  console.log(problems.join('\n'))
  fail(`${problems.length} problem(s) in ${file}`)
}

function runStory(args) {
  const { config, raw } = context(args)
  let starts
  try {
    starts = timelineStarts(readCut(raw, { config }))
  } catch (e) {
    fail(`${e.message}\nrun yt cut lint first`)
  }
  const result = analyzeStory(raw, { ...config.story, starts })
  console.log(args.includes('--json') ? JSON.stringify(result, null, 2) : formatReport(result))
  if (result.findings.some(f => f.level === 'error')) process.exit(1)
}

const [sub, ...rest] = process.argv.slice(2)
if (sub === 'lint') runLint(rest)
else if (sub === 'story') runStory(rest)
else fail(USAGE, 2)

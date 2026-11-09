#!/usr/bin/env node
// yt cut lint [cut.json]           the cut list against its schema; every problem placed on the timeline
// yt cut story [cut.json] [--json] the story shape checks, thresholds from config
// yt cut coverage [cut.json]       every decision in scratchpad.md maps to a beat or an explicit cut
// yt cut honesty [cut.json]        every beat says what it shows; spoken numbers and names are on screen
// The cut list defaults to cut.json in the video folder. yt build runs these in order.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { readCut } from './lib/cut.mjs'
import { lint, rawPlacer } from './lib/lint.mjs'
import { coverage, decisionsFrom } from './lib/coverage.mjs'
import { honesty } from './lib/honesty.mjs'
import { linePicture } from './lib/picture.mjs'
import { analyzeStory, formatReport } from './lib/story.mjs'
import { timelineStarts } from './lib/timeline.mjs'

const USAGE = 'usage: yt cut lint|story|coverage|honesty [cut.json] [--json]'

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
  report('lint', lint(raw, { config }).problems, file)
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

// Prints the problems and exits 1, or says the step is clean.
function report(step, problems, file) {
  if (!problems.length) {
    console.log(`yt cut ${step}: ${file} is clean`)
    return
  }
  console.log(problems.join('\n'))
  fail(`${problems.length} ${step} problem(s) in ${file}`)
}

function runCoverage(args) {
  const { root, config, file, raw } = context(args)
  const pad = join(root, 'scratchpad.md')
  if (!existsSync(pad)) fail(`${pad} does not exist; the Decisions list lives there`)
  const where = rawPlacer(raw, config)
  const { uncovered, unknown } = coverage(decisionsFrom(readFileSync(pad, 'utf8')), raw)
  report('coverage', [
    ...uncovered.map(d => `${d.id} (${d.at}) "${d.text}" maps to no beat and no explicit cut; add it to a beat's decisions or to cuts with the reason`),
    ...unknown.map(u => `${u.beat ? where(u.beat - 1) : 'an explicit cut'} names ${u.id}, which is not in the Decisions list of scratchpad.md`),
  ], file)
}

function motionShots(root) {
  const file = join(root, 'motion.json')
  if (!existsSync(file)) return []
  try { return JSON.parse(readFileSync(file, 'utf8')).shots ?? [] } catch (e) { fail(`could not read ${file}: ${e.message}`) }
}

function runHonesty(args) {
  const { root, config, file, raw } = context(args)
  const shots = motionShots(root)
  report('honesty', [...honesty(raw, { config, shots }), ...linePicture(raw, { config, shots })], file)
}

const [sub, ...rest] = process.argv.slice(2)
if (sub === 'lint') runLint(rest)
else if (sub === 'story') runStory(rest)
else if (sub === 'coverage') runCoverage(rest)
else if (sub === 'honesty') runHonesty(rest)
else fail(USAGE, 2)

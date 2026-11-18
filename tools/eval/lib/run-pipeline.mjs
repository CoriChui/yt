// yt eval pipeline: runs the light (or full) build steps on a snapshot and compares the result with its saved good run.
// Each run is its own small project folder, <snapshot>/runs/<stamp>/: a copy of the cut and config with the output inside the
// run, the voice and packaging folders and the OCR cache copied in. So a run never writes over another.
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, isAbsolute } from 'node:path'

import { readCut } from '../../roughcut/lib/cut.mjs'
import { timelineStarts, fmtTimeline } from '../../roughcut/lib/timeline.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { acceptBaseline, appendHistory, readBaseline } from './history.mjs'
import { checkManifest } from './manifest.mjs'
import { FULL_STEPS, LIGHT_STEPS, compareRuns, evalSteps, formatDiff, normalize, qaFindings, readReplays, replayVerdict, runResult, storyFindings } from './pipeline.mjs'
import { parseTimeline } from './timeline-clips.mjs'
import { HEAVY_QOS } from '../../core/lib/ffthreads.mjs'

const p2 = (n) => String(n).padStart(2, '0')
export const stampOf = (d) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`

const TASKPOLICY = '/usr/sbin/taskpolicy'

/** The command for a step: node with its argv, at heavy-job priority (taskpolicy -c utility) when taskpolicy is there. */
export function wrapCommand(argv, { taskpolicy = existsSync(TASKPOLICY) ? TASKPOLICY : null } = {}) {
  return taskpolicy ? { cmd: taskpolicy, args: ['-c', HEAVY_QOS, process.execPath, ...argv] } : { cmd: process.execPath, args: argv }
}

/** Runs node with the argv in the run folder, as the yt CLI would; every step, light or full, runs under taskpolicy. */
export function execStep(step, { cwd, env }) {
  const { cmd, args } = wrapCommand(step.argv)
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env, YT_PROJECT: cwd }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return { ok: r.status === 0 && !r.error, output: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}` }
}

/** The run folder as a project: cut, config, voice and packaging copied (so no step can write into the frozen snapshot), OCR cache in place. */
function prepareRun(snapshotDir, run) {
  mkdirSync(join(run, 'out', 'verify'), { recursive: true })
  const video = JSON.parse(readFileSync(join(snapshotDir, 'video.json'), 'utf8'))
  // outputBase too: the timeline step writes its Resolve hand-off file (next-import.lua) to <outputBase>, which must never be the real one
  video.paths = { ...video.paths, output: join(run, 'out'), outputBase: join(run, 'base') }
  writeFileSync(join(run, 'video.json'), `${JSON.stringify(video, null, 2)}\n`)
  copyFileSync(join(snapshotDir, 'cut.json'), join(run, 'cut.json'))
  if (existsSync(join(snapshotDir, 'scratchpad.md'))) copyFileSync(join(snapshotDir, 'scratchpad.md'), join(run, 'scratchpad.md'))
  for (const d of ['audio', 'packaging']) if (existsSync(join(snapshotDir, d))) cpSync(join(snapshotDir, d), join(run, d), { recursive: true })
  if (existsSync(join(snapshotDir, 'verify', 'ocr-cache.json'))) copyFileSync(join(snapshotDir, 'verify', 'ocr-cache.json'), join(run, 'out', 'verify', 'ocr-cache.json'))
}

/** The beats of a replay as timeline times (m:ss.s), from the cut copy it ran on; [] when the cut cannot be read. */
function beatTimes(cutFile, beats, config) {
  try {
    const starts = timelineStarts(readCut(JSON.parse(readFileSync(cutFile, 'utf8')), { config }))
    return beats.filter((n) => starts[n - 1]).map((n) => fmtTimeline(starts[n - 1].start))
  } catch { return [] }
}

/** Runs one replay: its cut list copied into the run, then yt cut qa on its beats with the gate. Never throws; a replay that cannot run fails with its reason. */
function runReplay(rep, { snapshotDir, run, config, yt, exec, ownPreview }) {
  const src = resolve(snapshotDir, rep.cutFile)
  const rel = relative(snapshotDir, src)
  if (rel.startsWith('..') || isAbsolute(rel)) return { id: rep.id, pass: false, why: `the replay's cut file ${rep.cutFile} is outside the snapshot`, at: [] }
  if (!existsSync(src)) return { id: rep.id, pass: false, why: `the replay's cut file ${rep.cutFile} is not in the snapshot`, at: [] }
  // the picture to check: the run's own preview for the run's own cut, else the replay's `preview` file. None: not run, never a fail.
  let preview = null
  if (rep.preview) {
    const p = resolve(snapshotDir, rep.preview)
    const pr = relative(snapshotDir, p)
    if (!pr.startsWith('..') && !isAbsolute(pr) && existsSync(p)) preview = p
  } else if (src === join(snapshotDir, 'cut.json') && ownPreview && existsSync(ownPreview)) preview = ownPreview
  if (!preview) return { id: rep.id, pass: null, why: 'not run: no preview', at: [] }
  const copy = join(run, `replay-${rep.id}.json`)
  copyFileSync(src, copy)
  const step = { name: `replay-${rep.id}`, argv: [yt, 'cut', 'qa', copy, '--beats', rep.beats.join(','), '--gate', '--preview', preview] }
  const r = exec(step, { cwd: run, env: {} })
  writeFileSync(join(run, `${step.name}.log`), r.output)
  let report = null
  const reportFile = join(config.paths.output, 'qa', `replay-${rep.id}-qa.json`)
  if (existsSync(reportFile)) try { report = JSON.parse(readFileSync(reportFile, 'utf8')) } catch { /* an unreadable report is no report */ }
  return { ...replayVerdict(rep, report), at: beatTimes(copy, rep.beats, config) }
}

/**
 * Returns { exit, lines, diffs, result? }. exit 0: same as the baseline (or accepted); 1: differences, or a refusal (OBS
 * recording, another heavy job, an invalid cut, a step the build does not have: one "yt eval:" line and a history row with
 * the reason); 2: the snapshot is broken, or there is no usable baseline (a corrupt one counts as none).
 * buildStepsFn is buildSteps from tools/roughcut/build.mjs (passed in, so this file loads without the motion tools' packages).
 * busy() returns a refusal line or null; the CLI builds it with heavyGuard, for light runs too. A failing step never stops the
 * run. Nothing is written when the snapshot is broken.
 */
export function runPipeline({ snapshotDir, evalDir, name, full = false, accept = null, exec = execStep, buildStepsFn, now = new Date(), busy = () => null }) {
  const historyFile = join(evalDir, 'history.jsonl')
  const row = (exit, diffs, extra = {}) => appendHistory(historyFile, { at: now.toISOString(), type: 'pipeline', name, full, diffs, exit, ...extra })
  const refuse = (why, runFolder = null) => {
    if (runFolder) rmSync(runFolder, { recursive: true, force: true })
    row(1, 0, { refused: why })
    return { exit: 1, lines: [`yt eval: ${why}`], diffs: [], refused: why }
  }
  if (!existsSync(join(snapshotDir, 'manifest.json'))) return { exit: 2, lines: [`no snapshot named ${name} at ${snapshotDir}: run yt eval snapshot first`], diffs: [] }
  const { missing, changed } = checkManifest(JSON.parse(readFileSync(join(snapshotDir, 'manifest.json'), 'utf8')))
  if (missing.length || changed.length) {
    return { exit: 2, lines: ['snapshot broken: the media changed since it was frozen, so a comparison would mean nothing.', ...missing.map((f) => `  missing: ${f}`), ...changed.map((f) => `  changed: ${f}`), 'Freeze it again with yt eval snapshot --replace if the change is wanted.'], diffs: [] }
  }
  const why = busy()
  if (why) return refuse(why)
  try {
    const raw = JSON.parse(readFileSync(join(snapshotDir, 'cut.json'), 'utf8'))
    if (!Array.isArray(raw?.beats)) throw new Error('no beats list')
  } catch (e) {
    return refuse(`the cut list in the snapshot is not usable (${e.message})`)
  }
  let replays = []
  try { if (full) replays = readReplays(snapshotDir) } catch (e) { return refuse(e.message) }

  let run = join(snapshotDir, 'runs', stampOf(now))
  for (let n = 2; existsSync(run); n++) run = join(snapshotDir, 'runs', `${stampOf(now)}-${n}`)
  prepareRun(snapshotDir, run)
  const { config } = loadConfig(run)
  const cutFile = join(run, 'cut.json')
  let all
  try { all = buildStepsFn(cutFile, { config, root: run, all: true, verify: true }) } catch (e) { return refuse(`the build steps could not be made: ${e.message}`, run) }
  const lacking = (full ? FULL_STEPS : LIGHT_STEPS).filter((n) => !all.some((s) => s.name === n))
  if (lacking.length) return refuse(`the build has no ${lacking.join(', ')} step, so the run cannot be compared`, run)
  const steps = evalSteps(all, { full, packaging: existsSync(join(snapshotDir, 'packaging', 'upload.json')) })
  const roots = [run, snapshotDir]

  const done = []
  for (const step of steps) {
    const r = exec(step, { cwd: run, env: {} })
    writeFileSync(join(run, `${step.name}.log`), r.output)
    done.push({ name: step.name, ok: r.ok, lines: normalize(r.output, { roots }) })
  }
  const findings = []
  const storyStep = all.find((s) => s.name === 'story')
  const storyJson = exec({ name: 'story-json', argv: [...storyStep.argv, '--json'] }, { cwd: run, env: {} })
  try { findings.push(...storyFindings(JSON.parse(storyJson.output))) } catch { /* the story step already says why it failed */ }
  if (full) {
    const qa = join(config.paths.output, 'qa', 'cut-qa.json')
    if (existsSync(qa)) try { findings.push(...qaFindings(JSON.parse(readFileSync(qa, 'utf8')))) } catch { /* an unreadable report shows as a failed qa step */ }
  }
  const previewOk = done.find((d) => d.name === 'preview')?.ok === true
  const replayResults = replays.map((rep) => runReplay(rep, { snapshotDir, run, config, yt: all[0].argv[0], exec, ownPreview: previewOk ? join(config.paths.output, 'preview', 'cut-focus.mp4') : null }))
  const fcpxml = join(config.paths.output, 'cut.fcpxml')
  const tl = existsSync(fcpxml) ? parseTimeline(readFileSync(fcpxml, 'utf8')) : { fps: 60, clips: [] }
  const qaStep = done.find((s) => s.name === 'qa')
  const result = runResult({ steps: done, findings, clips: tl.clips, gate: qaStep ? (qaStep.ok ? 'pass' : 'fail') : null, fps: tl.fps, replays: replayResults })
  const resultFile = join(run, 'result.json')
  writeFileSync(resultFile, `${JSON.stringify(result, null, 2)}\n`)

  let baseline = null
  try { baseline = readBaseline(snapshotDir) } catch { /* a corrupt baseline counts as none */ }
  if (!baseline) {
    if (accept === null) {
      row(2, 0)
      return { exit: 2, lines: ['no baseline yet: run with --accept "<why>" to save this run as the baseline', `this run is in ${run}`], diffs: [], result }
    }
    acceptBaseline({ snapshotDir, resultFile, why: accept, historyFile, name, now })
    row(0, 0)
    return { exit: 0, lines: [`baseline saved from ${run}`], diffs: [], result }
  }
  const diffs = compareRuns(baseline, result)
  const lines = [formatDiff(diffs)]
  if (accept !== null) {
    acceptBaseline({ snapshotDir, resultFile, why: accept, historyFile, name, now })
    lines.push(`baseline replaced by this run (${run})`)
    row(0, diffs.length)
    return { exit: 0, lines, diffs, result }
  }
  row(diffs.length ? 1 : 0, diffs.length)
  return { exit: diffs.length ? 1 : 0, lines, diffs, result }
}

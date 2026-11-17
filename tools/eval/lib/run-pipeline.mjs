// yt eval pipeline: runs the light (or full) build steps on a snapshot and compares the result with its saved good run.
// Each run is its own small project folder, <snapshot>/runs/<stamp>/: a copy of the cut and config with the output inside the
// run, the voice and packaging folders linked from the snapshot, the OCR cache copied in. So a run never writes over another.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { loadConfig } from '../../core/lib/project.mjs'
import { acceptBaseline, appendHistory, readBaseline } from './history.mjs'
import { checkManifest } from './manifest.mjs'
import { compareRuns, evalSteps, formatDiff, normalize, qaFindings, runResult, storyFindings } from './pipeline.mjs'
import { parseTimeline } from './timeline-clips.mjs'

const p2 = (n) => String(n).padStart(2, '0')
export const stampOf = (d) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`

/** Runs node with the argv in the run folder, as the yt CLI would; on the efficiency cores when taskpolicy is there. */
export function execStep(step, { cwd, env }) {
  const bg = existsSync('/usr/sbin/taskpolicy')
  const r = spawnSync(bg ? '/usr/sbin/taskpolicy' : process.execPath, bg ? ['-c', 'background', process.execPath, ...step.argv] : step.argv, { cwd, env: { ...process.env, ...env, YT_PROJECT: cwd }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return { ok: r.status === 0 && !r.error, output: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}` }
}

/** The run folder as a project: cut and config copied (output inside the run), voice and packaging linked, OCR cache in place. */
function prepareRun(snapshotDir, run) {
  mkdirSync(join(run, 'out', 'verify'), { recursive: true })
  const video = JSON.parse(readFileSync(join(snapshotDir, 'video.json'), 'utf8'))
  // outputBase too: the timeline step writes its Resolve hand-off file (next-import.lua) to <outputBase>, which must never be the real one
  video.paths = { ...video.paths, output: join(run, 'out'), outputBase: join(run, 'base') }
  writeFileSync(join(run, 'video.json'), `${JSON.stringify(video, null, 2)}\n`)
  copyFileSync(join(snapshotDir, 'cut.json'), join(run, 'cut.json'))
  if (existsSync(join(snapshotDir, 'scratchpad.md'))) copyFileSync(join(snapshotDir, 'scratchpad.md'), join(run, 'scratchpad.md'))
  for (const d of ['audio', 'packaging']) if (existsSync(join(snapshotDir, d))) symlinkSync(join(snapshotDir, d), join(run, d))
  if (existsSync(join(snapshotDir, 'verify', 'ocr-cache.json'))) copyFileSync(join(snapshotDir, 'verify', 'ocr-cache.json'), join(run, 'out', 'verify', 'ocr-cache.json'))
}

/**
 * Returns { exit, lines, diffs, result? }. exit 0: same as the baseline (or accepted); 1: differences; 2: the snapshot is broken,
 * or there is no baseline yet. buildStepsFn is buildSteps from tools/roughcut/build.mjs (passed in, so this file loads without the motion tools' packages). A failing step never stops the run. Nothing is written when the snapshot is broken.
 */
export function runPipeline({ snapshotDir, evalDir, name, full = false, accept = null, exec = execStep, buildStepsFn, now = new Date(), busy = () => null }) {
  const historyFile = join(evalDir, 'history.jsonl')
  const row = (exit, diffs) => appendHistory(historyFile, { at: now.toISOString(), type: 'pipeline', name, full, diffs, exit })
  if (!existsSync(join(snapshotDir, 'manifest.json'))) return { exit: 2, lines: [`no snapshot named ${name} at ${snapshotDir}: run yt eval snapshot first`], diffs: [] }
  const { missing, changed } = checkManifest(JSON.parse(readFileSync(join(snapshotDir, 'manifest.json'), 'utf8')))
  if (missing.length || changed.length) {
    return { exit: 2, lines: ['snapshot broken: the media changed since it was frozen, so a comparison would mean nothing.', ...missing.map((f) => `  missing: ${f}`), ...changed.map((f) => `  changed: ${f}`), 'Freeze it again with yt eval snapshot --replace if the change is wanted.'], diffs: [] }
  }
  const why = busy()
  if (why) return { exit: 2, lines: [why], diffs: [] }

  let run = join(snapshotDir, 'runs', stampOf(now))
  for (let n = 2; existsSync(run); n++) run = join(snapshotDir, 'runs', `${stampOf(now)}-${n}`)
  prepareRun(snapshotDir, run)
  const { config } = loadConfig(run)
  const cutFile = join(run, 'cut.json')
  const all = buildStepsFn(cutFile, { config, root: run, all: true, verify: true })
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
  const fcpxml = join(config.paths.output, 'cut.fcpxml')
  const tl = existsSync(fcpxml) ? parseTimeline(readFileSync(fcpxml, 'utf8')) : { fps: 60, clips: [] }
  const qaStep = done.find((s) => s.name === 'qa')
  const result = runResult({ steps: done, findings, clips: tl.clips, gate: qaStep ? (qaStep.ok ? 'pass' : 'fail') : null, fps: tl.fps })
  const resultFile = join(run, 'result.json')
  writeFileSync(resultFile, `${JSON.stringify(result, null, 2)}\n`)

  const baseline = readBaseline(snapshotDir)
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

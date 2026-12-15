#!/usr/bin/env node
// yt qa run [--video <folder>] [--part <name> | --from <s> --to <s>]
// Run the mechanical gate and judge sampled frames of the built cut.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs, readChecklist, verdictProblems } from './core.mjs'
import { FOUNDATION_ROOT, runtimeName } from '../core/lib/foundation.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { readCut } from '../roughcut/lib/cut.mjs'
import { timelineStarts } from '../roughcut/lib/timeline.mjs'
import { builtPreview } from '../storyboard/lib/built.mjs'
import { jsonOf, runCodex, taskArgs } from '../codex/lib/codex.mjs'
import { LimitError, markOut, noteUsed, routeOf } from '../codex/lib/route.mjs'
import { modelCallFull } from '../voice/lib/model-call.mjs'

export const FRAME_CAP = 120
const read = f => JSON.parse(readFileSync(f, 'utf8'))
const command = (bin, args, cwd) => {
  const r = spawnSync(bin, args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20 })
  return { command: args.join(' '), code: r.status ?? 1, output: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error?.message ?? ''}` }
}
export function plan(raw, config, motion, opts) {
  const spans = timelineStarts(readCut(raw, { config }))
  const shots = motion?.shots ?? []
  const matching = spans.filter((s, i) => raw.beats[i].part === opts.part || shots.some(x => x.part === opts.part && x.name === raw.beats[i].shot))
  if (opts.part && !matching.length) throw new Error(`no beats in part ${opts.part}`)
  const from = opts.part ? matching[0].start : opts.from ?? 0
  const to = opts.part ? matching.at(-1).end : opts.to ?? spans.at(-1).end
  if (from >= spans.at(-1).end || to > spans.at(-1).end + 1e-6) throw new Error('range is outside the cut')
  const selected = spans.filter(s => s.end > from && s.start < to)
  const times = new Set()
  const add = t => { if (t >= from && t < to) times.add(Math.round(t * 1000) / 1000) }
  const sample = (start, end, offset, limit) => {
    const a = Math.max(from, offset + start), b = Math.min(to, limit, offset + end)
    if (b < a || a >= to) return
    add(a); add((a + b) / 2); add(Math.max(a, b - 1 / 30))
  }
  const visit = (value, offset, limit, key = '') => {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) { for (const item of value) visit(item, offset, limit, key); return }
    const kind = String(value.k ?? value.kind ?? value.type ?? value.do ?? '')
    if (/marks?|rings?|brackets?|push/i.test(key + ' ' + kind) || ((key === 'camera' || key === 'cam') && (value.scale !== undefined || value.zoom !== undefined || value.s !== undefined))) {
      const start = Number(value.t ?? value.at ?? value.start ?? 0)
      const end = Number(value.end ?? (start + Number(value.duration ?? value.seconds ?? value.dur ?? 0)))
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) sample(start, end, offset, limit)
    }
    for (const [k, v] of Object.entries(value)) if (typeof v === 'object') visit(v, offset, limit, k)
  }
  for (const s of selected) {
    sample(0, s.end - s.start, s.start, s.end)
    for (let t = Math.max(from, s.start); t < Math.min(to, s.end); t += 0.25) add(t)
    const beat = raw.beats[s.beat - 1]
    const shot = shots.find(x => x.name === beat.shot)
    visit(beat, s.start, s.end)
    visit(shot?.props, s.start, s.end)
  }
  const all = [...times].sort((a, b) => a - b)
  const timesCapped = all.length > FRAME_CAP
  const chosen = timesCapped ? Array.from({ length: FRAME_CAP }, (_, i) => all[Math.round(i * (all.length - 1) / (FRAME_CAP - 1))]) : all
  return { from, to, spans: selected, times: chosen, sampling: { requested: all.length, cap: FRAME_CAP, omitted: all.length - chosen.length } }
}
export async function run(opts, { cwd = process.cwd(), out = console.log, say = console.error } = {}) {
  const root = opts.video ? resolve(cwd, opts.video) : resolveProjectRoot({ cwd, env: process.env })
  if (!root || !existsSync(join(root, 'video.json'))) throw new Error('run in a video folder or give --video <folder>')
  const config = loadConfig(root, { lenient: true }).config
  const cutFile = join(root, 'cut.json'), raw = read(cutFile)
  const motionFile = join(root, 'motion.json'), motion = existsSync(motionFile) ? read(motionFile) : null
  const range = plan(raw, config, motion, opts)
  const preview = builtPreview({ config, file: cutFile, raw, root })
  if (preview.problem) throw new Error(preview.problem)
  const yt = process.env.YT_QA_YT || join(FOUNDATION_ROOT, 'bin/yt')
  const videoRules = command(yt, ['rules', 'list-video'], root)
  if (videoRules.code) throw new Error(`video rules could not be read: ${videoRules.output}`)
  const ruleLines = videoRules.output.split('\n').filter(x => /^v\d+\s/.test(x)).map(x => `- ${x}`).join('\n')
  const rules = readChecklist(root, join(FOUNDATION_ROOT, 'skills/video-qa/rules.md'), ruleLines)
  const checks = [['cut', 'lint'], ['cut', 'qa', '--gate', '--final']].map(a => command(yt, a, root))
  const stage = mkdtempSync(join(tmpdir(), 'yt-qa-'))
  try {
    const frames = range.times.map((t, i) => ({ time: t, name: `frame-${String(i + 1).padStart(4, '0')}.jpg` }))
    for (const f of frames) {
      const args = ['-c', 'utility', process.env.YT_QA_FFMPEG || 'ffmpeg', '-threads', '4', '-ss', String(f.time), '-i', preview.file, '-frames:v', '1', '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease', '-y', join(stage, f.name)]
      const r = command(process.env.YT_QA_TASKPOLICY || 'taskpolicy', args, root)
      if (r.code || !existsSync(join(stage, f.name))) throw new Error(`frame extraction failed at ${f.time}: ${r.output.slice(-300)}`)
    }
    const slice = range.spans.map(s => ({ ...s, data: raw.beats[s.beat - 1] }))
    const packet = JSON.stringify({ rules, cut: slice, frames }, null, 2)
    const system = 'Judge each rule using the supplied cut and frames. Return only JSON {"verdicts":[{"id":"...","verdict":"pass|fail|n.a.","frame":"frame name or null","needsFrame":true|false,"reason":"one line"}]}. A frame name is one of the names in frames, never a rule id. A rule judged from the cut text alone gets frame null and needsFrame false. Give exactly one verdict per rule. Use n.a. when evidence is insufficient. Taste is a candidate, never a pass.'
    const cfg = { ...config, models: { ...config.models, judge: 'balance' } }
    let answer, backend, model
    for (const spec of routeOf(cfg, 'judge')) {
      if (spec.out) continue
      try {
        say(`judging QA on ${spec.backend}`)
        if (spec.backend === 'codex') {
          const args = taskArgs({ dir: stage, model: spec.model, effort: spec.effort, skipGitCheck: true })
          for (const f of frames) args.push('-i', join(stage, f.name))
          args.push('-')
          const result = await runCodex({ args, cwd: stage, user: `${system}\n${packet}`, tools: true })
          answer = jsonOf(result.text); model = result.model
        } else {
          const help = command(process.env.YT_MODEL_BIN || runtimeName(), ['--help'], stage)
          const frameAccess = help.code === 0 && /--add-dir\b/.test(help.output) && /--allowed-?tools\b/i.test(help.output)
          const instruction = frameAccess
            ? `Read the images in ${stage} with the Read tool before judging visual rules. Frame names are relative to that folder.`
            : 'You have no frame access. For every verdict add needsFrame: true if the rule requires seeing frames, otherwise false. Judge text-only rules from the cut text, with frame null. For frame rules use n.a. and reason "not judged: no frame access".'
          const r = await modelCallFull({ backend: 'default', model: 'opus', effort: 'medium', system: `${system} ${instruction}`, user: packet, ...(frameAccess ? { readDir: stage } : {}) })
          answer = jsonOf(r.text); model = r.model
          if (!frameAccess) for (const v of answer.verdicts ?? []) {
            if (typeof v.needsFrame !== 'boolean') throw new Error('default verdict must identify whether it needs a frame')
            v.frame = null
            if (v.needsFrame) { v.verdict = 'n.a.'; v.reason = 'not judged: no frame access' }
          }
          answer.frameAccess = frameAccess
        }
        const errors = verdictProblems(answer, rules, frames.map(f => f.name), { textOnly: spec.backend === 'default' && !answer.frameAccess })
        if (errors.length) throw new Error(errors.slice(0, 4).join('; '))
        backend = spec.backend; noteUsed(root, 'qa', backend, model); break
      } catch (e) {
        if (e instanceof LimitError) markOut(spec.backend, { resetAt: e.resetAt, message: e.message })
        say(`${spec.backend} failed: ${e.message.slice(0, 200)}`)
      }
    }
    if (!backend) throw new Error('no backend judged QA')
    const report = { at: new Date().toISOString(), range: { from: range.from, to: range.to, part: opts.part }, preview: preview.file, checks, rules, frames, sampling: range.sampling, backend, model, verdicts: answer.verdicts }
    const dir = join(root, 'qa'); mkdirSync(dir, { recursive: true })
    const name = `${report.at.replace(/[:.]/g, '-')}-${range.from}-${range.to}.json`
    const file = join(dir, name); writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`)
    for (const v of answer.verdicts.filter(v => v.verdict === 'fail')) out(`fail ${v.id} ${v.frame}: ${v.reason}`)
    const failures = answer.verdicts.filter(v => v.verdict === 'fail').length
    const unjudged = answer.verdicts.filter(v => v.verdict === 'n.a.').length
    out(`QA: ${failures} fails, ${unjudged} n.a.; ${checks.filter(c => c.code).length} mechanical checks failed; ${backend}`)
    if (range.sampling.omitted) out(`frame cap: omitted ${range.sampling.omitted} of ${range.sampling.requested} samples`)
    out(`report: ${file}`)
    return { code: failures || checks.some(c => c.code) || unjudged ? 1 : 0, report, file }
  } finally { rmSync(stage, { recursive: true, force: true }) }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  Promise.resolve().then(() => run(parseArgs(process.argv.slice(2)))).then(r => { process.exitCode = r.code }, e => { console.error(`yt qa: ${e.message}`); process.exitCode = 1 })
}

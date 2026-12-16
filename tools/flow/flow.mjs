#!/usr/bin/env node
// yt flow [--json]                           where this video stands: every stage and the next step
// yt flow start <stage>                      a step begins (its inputs are noted, its tokens count from here)
// yt flow end <stage> [--failed "<why>"]     it ended; a stage that is still not done is a failed run
// yt flow pause "<the owner's words>"        the owner said to stop the flow
// yt flow resume ["<the owner's words>"]     and to go on; the words are needed after the first look at flow/baseline.json
// yt flow accept <stage> "<owner's words>"   the owner takes a failed or stale stage as it is (a brief or data check: lets it run again)
// For agents and hooks; the owner never needs it. See docs/how-to/follow-the-flow.md.
import { pathToFileURL } from 'node:url'

import { runtimeName } from '../core/lib/foundation.mjs'
import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { flowOf } from './lib/config.mjs'
import { beatsSource } from './lib/inputs.mjs'
import { previewStateOf, staleLine } from '../roughcut/lib/preview-fresh.mjs'
import { leaseHolder } from './lib/lease.mjs'
import { overCap, runSpent, totalsOf, transcriptsOf, units } from './lib/spend.mjs'
import { boundaryAt, endRun, ensureBaseline, isStage, newestHandoff, noteSpent, readState, startRun, writeState } from './lib/state.mjs'
import { nextStep, ORDER, readStages, RETRY_ONLY } from './lib/stages.mjs'
import { codexStage, rulesWarnings, stageBlockers } from './lib/rules-check.mjs'
import { flowText } from './lib/text.mjs'
import { flowWarning } from '../refs/lib/status.mjs'
import { RULES_DIR } from '../rules/lib/bank.mjs'

const USAGE = 'usage: yt flow [--json] | start <stage> | end <stage> [--failed "<why>"] | pause "<the owner\'s words>" | resume ["<the owner\'s words>"] | accept <stage> "<the owner\'s words>"'
const NO_ACCEPT = new Set(['storyboard', 'build'])

export function main(argv, { cwd = process.cwd(), env = process.env, log = console.log, now = Date.now(), rulesDir = RULES_DIR } = {}) {
  const fail = (msg, code = 1) => Object.assign(new Error(msg), { exit: code })
  const root = resolveProjectRoot({ cwd, env })
  if (!root) throw fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt flow')
  const flow = flowOf(config)
  const [sub, ...rest] = argv[0] === '--json' ? ['--json'] : argv
  if (!flow) {
    log(sub === '--json' ? JSON.stringify({ on: false }) : 'yt flow: off for this video (video.json has no "flow")')
    return 0
  }
  const session = env[`${runtimeName().toUpperCase()}_CODE_SESSION_ID`] ?? null
  const raw = () => { try { const b = beatsSource(root, config); return b.kind === 'cut' ? b.raw : null } catch { return null } }
  let state = readState(root)
  const baseline = ensureBaseline({ root, config, stages: readStages({ root, config, now }), rawCut: raw(), now })
  state = readState(root)
  const stages = readStages({ root, config, state, baseline, now })
  const stageOf = (id) => {
    if (!isStage(id)) throw fail(`no stage "${id ?? ''}" (${ORDER.join(', ')})`, 2)
    return stages.find((s) => s.id === id)
  }

  // what runs that just ended cost: the transcripts are read outside the state's lock
  const note = (s, runs) => {
    if (!runs.length) return
    const files = transcriptsOf(root, { env, session })
    for (const run of runs) run.spent = runSpent({ run, state: s, files, now })
    noteSpent(root, runs.map((run) => [run, run.spent]))
  }

  if (sub === undefined || sub === '--json') {
    let beats = null
    try { const b = beatsSource(root, config); beats = { file: b.file, kind: b.kind, hash: b.hash } } catch { /* the stage names the file */ }
    const files = state.runs.some((r) => !r.end) ? transcriptsOf(root, { env, session }) : []
    const totals = totalsOf({ root, state, now, files })
    const over = overCap(flow, totals)
    const boundary = session ? boundaryAt({ stages, state, session, handoff: newestHandoff(root) }) : null
    if (sub) log(JSON.stringify({ on: true, root, paused: state.paused, spent: totals, over, boundary: boundary?.id ?? null, next: nextStep(stages), beats, stages, preview: (({ state, file, builtAt }) => ({ state, file, builtAt }))(previewStateOf(root, config)) }, null, 2))
    else {
      log(flowText(stages, { baseline, paused: state.paused, over, boundary, max: 6000 }))
      for (const w of rulesWarnings({ root, config, stages, rulesDir })) log(w)
      for (const st of stages.filter((x) => x.state === 'done')) for (const w of codexStage({ root, config, stageId: st.id, rulesDir }).warn) log(`warning: ${w}`)
      const stale = staleLine(previewStateOf(root, config))
      if (stale) log(`warning: ${stale}`)
      const refsLine = flowWarning(root, config)
      if (refsLine) log(`warning: ${refsLine}`)
      log(`spent by the flow: ${units(totals.between)} of ${units(flow.cap.between)} since the owner's last message, ${units(totals.video)} of ${units(flow.cap.video)} on this video`)
    }
    return 0
  }

  if (sub === 'start' && rest.length === 1) {
    const stage = stageOf(rest[0])
    // the script is written in a style: no draft before the owner's pick
    const style = stages.find((s) => s.id === 'style')
    if (stage.id === 'draft' && style && !['done', 'skipped'].includes(style.state)) throw fail(`pick a voice style first: ${style.why}. ${style.how}`)
    let r
    const after = writeState(root, (s) => { r = startRun(s, stage, { session, now, holder: leaseHolder(root, now) }) })
    if (r.error) throw fail(r.error)
    note(after, r.closed)
    log(`started ${stage.id}${stage.how ? `: ${stage.how}` : ''}`)
    return 0
  }

  if (sub === 'end' && (rest.length === 1 || (rest.length === 3 && rest[1] === '--failed' && rest[2].trim()))) {
    stageOf(rest[0])
    // judged by its files, not by an older mismatch or failure
    const stage = readStages({ root, config, state: { ...state, mismatch: {}, runs: state.runs.filter((r) => r.stage !== rest[0] || r.ok) }, baseline, now }).find((s) => s.id === rest[0])
    // a stage that reads as done (or was done and reopened for its rules) is accepted by this end: its rules check and the judge's scores must stand first
    const blockers = rest[1] === '--failed' || (stage.state !== 'done' && !stage.reopened) ? [] : stageBlockers({ root, config, stageId: stage.id, rulesDir })
    if (blockers.length) throw fail(`${stage.title} is not ended: ${blockers.join('; ')}`)
    for (const w of codexStage({ root, config, stageId: stage.id, rulesDir }).warn) log(`warning: ${w}`)
    let r
    const ended = writeState(root, (s) => { r = endRun(s, stage, { failed: rest[2]?.trim() ?? null, session, now }) })
    if (r.error) throw fail(r.error)
    note(ended, [r.run])
    const after = readStages({ root, config, state: readState(root), baseline, now })
    const next = nextStep(after)
    log(`ended ${stage.id}: ${r.run.ok ? 'done' : `not done (${r.run.why})`}, ${units(r.run.spent)} token units`)
    if (next) log(`next (${next.by}): ${next.title}, ${next.why}`)
    return r.run.ok ? 0 : 1
  }

  if (sub === 'pause' && rest.length === 1 && rest[0].trim()) {
    writeState(root, (s) => { s.paused = { words: rest[0].trim(), why: 'owner', at: new Date(now).toISOString() } })
    log('paused')
    return 0
  }
  if (sub === 'resume' && rest.length < 2) {
    const words = rest[0]?.trim() ?? ''
    if (state.baselineOpen && !words) throw fail('the owner has not seen flow/baseline.json yet: show it, then yt flow resume "<their words>"', 2)
    writeState(root, (s) => {
      s.paused = null
      if (s.baselineOpen && words) Object.assign(s, { baselineOpen: false, baselineWords: words })
    })
    log('on')
    return 0
  }
  if (sub === 'accept' && rest.length === 2 && rest[1].trim()) {
    const stage = stageOf(rest[0])
    if (NO_ACCEPT.has(stage.id)) throw fail(`${stage.title} has its own yes; it is not accepted here`)
    if (!['failed', 'stale'].includes(stage.state)) throw fail(`${stage.title} is ${stage.state}; only a failed or stale stage is accepted`)
    if (RETRY_ONLY.has(stage.id) && stage.state === 'stale') throw fail(`${stage.title} is stale: run it again`)
    const blockers = stageBlockers({ root, config, stageId: stage.id, rulesDir })
    if (blockers.length) throw fail(`${stage.title} is not accepted: ${blockers.join('; ')}`)
    for (const w of codexStage({ root, config, stageId: stage.id, rulesDir }).warn) log(`warning: ${w}`)
    writeState(root, (s) => {
      s.accepted[stage.id] = { hash: stage.hash, words: rest[1].trim(), at: new Date(now).toISOString() }
      delete s.mismatch[stage.id]
    })
    log(RETRY_ONLY.has(stage.id) ? `${stage.id} may run again; its file still has to be made` : `accepted ${stage.id}`)
    return 0
  }
  throw fail(USAGE, 2)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    console.error(`yt flow: ${e.message}`)
    process.exitCode = e.exit ?? 1
  }
}

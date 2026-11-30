// The flow's half of the hooks, in folders whose video.json has "flow": the stage list at session start, one line on a
// prompt when a stage changed, one line per video for a session started above them, and, with flow.drive on, the word that
// sends a stopping session on. Loaded by guard.mjs only when one of those can be said, inside a try: an error blocks nothing.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve } from 'node:path'

import { addLogRow } from '../../tools/capture/lib/flow.mjs'
import { loadConfig } from '../../tools/core/lib/project.mjs'
import { startNote, stopCheck } from '../../tools/flow/lib/agent-files.mjs'
import { flowOf } from '../../tools/flow/lib/config.mjs'
import { busy, decide, openTasks, sendKey } from '../../tools/flow/lib/drive.mjs'
import { beatsSource } from '../../tools/flow/lib/inputs.mjs'
import { renewLease, takeLease } from '../../tools/flow/lib/lease.mjs'
import { overCap, runSpent, totalsOf, transcriptsOf } from '../../tools/flow/lib/spend.mjs'
import { nextStep, readStages } from '../../tools/flow/lib/stages.mjs'
import { boundaryAt, closeDriveRuns, ensureBaseline, newestHandoff, noteSpent, openDriveRun, readBaseline, readState, sessionOf, writeState } from '../../tools/flow/lib/state.mjs'
import { clip, flowText, promptLine, SESSION_MAX, snapshot, stopReason } from '../../tools/flow/lib/text.mjs'
import { asksSomething, readTurn } from '../../tools/flow/lib/turn.mjs'
import { ownerWord } from '../../tools/flow/lib/word.mjs'
import { isWrappedPrompt } from './capture.mjs'
import { videoFolders } from './flow-scan.mjs'

const FLOW_MAX = 900 // what the stage list may take of the session start, so today's summary keeps its part
const LINE_MAX = 110
const LINES = 12
const PEER = /^\s*(?:<(?:cross-session-message|teammate-message)\b|Another\b[^\n]{0,60}\bsent (?:a |you a )?message)/i

const on = (ctx) => (ctx?.kind === 'video' ? flowOf(ctx.config) : null)

/** The session start text of a video folder: today's summary, then the stages. Off: the summary as it is. */
export function flowSessionStart(ctx, input, summary, { now = Date.now(), home = homedir() } = {}) {
  const flow = on(ctx)
  if (!flow) return summary
  const { root, config } = ctx
  let state = readState(root)
  const baseline = ensureBaseline({ root, config, stages: readStages({ root, config, now }), rawCut: cutOf(root, config), now })
  const stages = readStages({ root, config, state, baseline, now })
  const session = String(input?.session_id ?? '')
  state = writeState(root, (s) => {
    if (!session) return
    const fresh = ['startup', 'clear'].includes(input?.source)
    const mine = sessionOf(s, session, now, { fresh })
    // a fresh or cleared session has crossed every boundary behind it; a compacted or resumed one has not
    if (fresh) mine.startedAt = now
    mine.printed = snapshot(stages)
  })
  renewLease(root, session, now)
  const boundary = session ? boundaryAt({ stages, state, session, handoff: newestHandoff(root, home) }) : null
  const over = overCap(flow, totalsOf({ root, state, now, files: [] })) // open runs are counted at their end
  const text = flowText(stages, { baseline, paused: state.paused, over, boundary, max: FLOW_MAX })
  const head = summary.split('\n').map((l) => clip(l, LINE_MAX)).join('\n')
  return `${clip(head, SESSION_MAX - text.length - 1)}\n${text}`
}

function cutOf(root, config) {
  try {
    const b = beatsSource(root, config)
    return b.kind === 'cut' ? b.raw : null
  } catch {
    return null
  }
}

/** The line on a prompt, or null. Notes when the owner last spoke, and whether they said to hold or asked something. */
export function flowPrompt(ctx, input, { now = Date.now() } = {}) {
  if (!on(ctx)) return null
  const { root, config } = ctx
  const words = String(input?.prompt ?? '')
  const owner = !PEER.test(words) && !isWrappedPrompt(words)
  const session = String(input?.session_id ?? '')
  if (!session || !words.trim()) return null
  const before = readState(root)
  const stages = readStages({ root, config, state: before, baseline: readBaseline(root), now })
  let line = null
  writeState(root, (s) => {
    const mine = sessionOf(s, session, now)
    line = promptLine(mine.printed, stages)
    mine.printed = snapshot(stages)
    if (!owner) return
    s.ownerAt = now
    mine.word = ownerWord(words)
  })
  renewLease(root, session, now)
  return line
}

/** One line per video with the flow on and not shipped, in the folders under cwd, three levels down. Writes nothing. */
export function flowFolders(cwd, { home = homedir(), now = Date.now() } = {}) {
  const out = []
  for (const d of videoFolders(cwd, home)) {
    const line = folderLine(resolve(cwd), d, now)
    if (line && out.push(line) >= LINES) break
  }
  return out
}

function folderLine(top, root, now) {
  try {
    const { config } = loadConfig(root, { lenient: true, failSoft: true })
    if (!flowOf(config) || existsSync(join(root, 'measure', 'shipped.json'))) return null
    const step = nextStep(readStages({ root, config, state: readState(root), baseline: readBaseline(root), now }))
    return clip(`yt flow: ${relative(top, root)}: ${step ? `next (${step.by}) ${step.title}, ${step.why}` : 'nothing is left'}`, 160)
  } catch {
    return null
  }
}

/** The line for an agent about to start, or null. */
export function flowAgentStart(ctx, input, { now = Date.now() } = {}) {
  if (!on(ctx)) return null
  renewLease(ctx.root, String(input?.session_id ?? ''), now)
  return startNote(input?.tool_input)
}

/** A finished agent against its file: the line to show, or null. A wrong one is logged and marks its stage; a right one clears it. */
export function flowAgentStop(ctx, input, { now = Date.now() } = {}) {
  if (!on(ctx)) return null
  const { root } = ctx
  renewLease(root, String(input?.session_id ?? ''), now)
  const found = stopCheck(input)
  if (!found) return null
  const { stage, ok, line } = found
  if (stage && ok !== null) {
    writeState(root, (s) => {
      if (ok) delete s.mismatch[stage]
      else s.mismatch[stage] = { line, at: new Date(now).toISOString() }
    })
  }
  if (!line) return null
  if (ok === false) addLogRow(root, { what: `agent: ${line}`, fix: stage ? 'run it again as its own type, or accept it' : '', note: '' })
  const next = ok === false && stage ? ` The ${stage} stage counts as failed until it runs again, or the owner accepts it (yt flow accept ${stage}).` : ''
  return `yt flow: ${line}.${next}`
}

/**
 * A session about to stop: { decision: 'block', reason } sends it on, { systemMessage } says a cap once, null lets it stop.
 * Only the session itself, never a helper of it.
 */
export function flowStop(ctx, input, { now = Date.now(), home = homedir(), env = process.env, alive } = {}) {
  const flow = on(ctx)
  const session = String(input?.session_id ?? '')
  if (!flow?.drive || !session || input?.agent_id) return null
  const { root, config } = ctx
  renewLease(root, session, now)
  // a session started above the folder never had the session start that takes the baseline
  const baseline = ensureBaseline({ root, config, stages: readStages({ root, config, now }), rawCut: cutOf(root, config), now })
  // the turn this session was sent on for ends here
  let ended = []
  let state = readState(root)
  if (state.runs.some((r) => r.by && r.session === session && !r.end)) {
    state = writeState(root, (s) => { ended = closeDriveRuns(s, session, now) })
    const files = transcriptsOf(root, { home, env, session })
    for (const run of ended) run.spent = runSpent({ run, state, files, now })
    noteSpent(root, ended.map((run) => [run, run.spent]))
  }
  if (!state.sessions[session]) state = writeState(root, (s) => { sessionOf(s, session, now) })
  const stages = readStages({ root, config, state, baseline, now })
  const mine = state.sessions[session]
  const since = state.ownerAt ?? 0
  let over = null
  const verdict = decide({
    drive: flow.drive,
    paused: state.paused,
    word: mine.word ?? null,
    stage: nextStep(stages),
    boundary: boundaryAt({ stages, state, session, handoff: newestHandoff(root, home) }),
    turn: readTurn(String(input.transcript_path ?? ''), root),
    asks: asksSomething(input.last_assistant_message),
    planMode: input.permission_mode === 'plan',
    tasks: openTasks(input.background_tasks).length > 0,
    recording: ctx.recording === true,
    busy: busy({ env, home, now, ...(alive ? { alive } : {}) }),
    sent: Array.isArray(mine.sent) ? mine.sent : [],
    blocks: mine.blocks?.since === since ? mine.blocks.n : 0,
    over: () => (over = overCap(flow, totalsOf({ root, state, now }))),
    lease: () => takeLease(root, session, now),
  })
  if (verdict.block) {
    const n = (mine.blocks?.since === since ? mine.blocks.n : 0) + 1
    writeState(root, (s) => {
      const m = sessionOf(s, session, now)
      m.sent.push(sendKey(verdict.block))
      m.blocks = { since, n }
      openDriveRun(s, verdict.block, { session, now })
    })
    return { decision: 'block', reason: stopReason(verdict.block) }
  }
  // once for each of the owner's messages, and once more when the numbers in the cap change
  const key = `${since}:${flow.cap.between}:${flow.cap.video}`
  if (!over || state.saidCap === key) return null
  writeState(root, (s) => { s.saidCap = key })
  return { systemMessage: `yt flow: ${over}` }
}

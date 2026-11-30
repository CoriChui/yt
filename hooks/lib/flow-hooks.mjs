// The flow's half of the hooks, in folders whose video.json has "flow": the stage list at session start, one line on a
// prompt when a stage changed, and one line per video for a session started above them. Loaded by guard.mjs only when one
// of those can be said, inside a try: nothing here ever blocks a session or a prompt.
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve } from 'node:path'

import { addLogRow } from '../../tools/capture/lib/flow.mjs'
import { loadConfig } from '../../tools/core/lib/project.mjs'
import { startNote, stopCheck } from '../../tools/flow/lib/agent-files.mjs'
import { flowOf } from '../../tools/flow/lib/config.mjs'
import { beatsSource } from '../../tools/flow/lib/inputs.mjs'
import { overCap, totalsOf } from '../../tools/flow/lib/spend.mjs'
import { nextStep, readStages } from '../../tools/flow/lib/stages.mjs'
import { boundaryAt, ensureBaseline, newestHandoff, readBaseline, readState, sessionOf, writeState } from '../../tools/flow/lib/state.mjs'
import { clip, flowText, promptLine, SESSION_MAX, snapshot } from '../../tools/flow/lib/text.mjs'
import { isWrappedPrompt } from './capture.mjs'

const FLOW_MAX = 900 // what the stage list may take of the session start, so today's summary keeps its part
const LINE_MAX = 110
const DEPTH = 3
const FOLDERS_READ = 400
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
    const mine = sessionOf(s, session, now)
    // a fresh or cleared session has crossed every boundary behind it; a compacted or resumed one has not
    if (['startup', 'clear'].includes(input?.source)) mine.startedAt = now
    mine.printed = snapshot(stages)
  })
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

/** The line on a prompt, or null. Notes whose message started the turn, and when the owner last spoke. */
export function flowPrompt(ctx, input, { now = Date.now() } = {}) {
  if (!on(ctx)) return null
  const { root, config } = ctx
  const words = String(input?.prompt ?? '')
  const kind = PEER.test(words) ? 'peer' : isWrappedPrompt(words) ? 'note' : 'owner'
  const session = String(input?.session_id ?? '')
  if (!session || !words.trim()) return null
  const before = readState(root)
  const stages = readStages({ root, config, state: before, baseline: readBaseline(root), now })
  let line = null
  writeState(root, (s) => {
    const mine = sessionOf(s, session, now)
    line = promptLine(mine.printed, stages)
    mine.printed = snapshot(stages)
    mine.turn = { at: now, kind }
    if (kind === 'owner') s.ownerAt = now
  })
  return line
}

/** One line per video with the flow on and not shipped, in the folders under cwd, three levels down. Writes nothing. */
export function flowFolders(cwd, { home = homedir(), now = Date.now() } = {}) {
  const top = resolve(cwd)
  if (top === '/' || top === resolve(home) || resolve(home).startsWith(`${top}/`)) return []
  const out = []
  let read = 0
  let level = [top]
  for (let depth = 0; depth < DEPTH && level.length; depth++) {
    const next = []
    for (const dir of level) {
      if (read++ >= FOLDERS_READ) return out
      let names = []
      try {
        names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map((e) => join(dir, e.name))
      } catch { /* a folder nobody may read */ }
      for (const d of names.sort()) {
        if (!existsSync(join(d, 'video.json'))) {
          next.push(d)
          continue
        }
        const line = folderLine(top, d, now)
        if (line && out.push(line) >= LINES) return out
      }
    }
    level = next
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
export const flowAgentStart = (ctx, input) => (on(ctx) ? startNote(input?.tool_input) : null)

/** A finished agent against its file: the line to show, or null. A wrong one is logged and marks its stage; a right one clears it. */
export function flowAgentStop(ctx, input, { now = Date.now() } = {}) {
  if (!on(ctx)) return null
  const { root } = ctx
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

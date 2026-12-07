// The context cap for helper agents (owner, 2026-12-07: a cap with a handoff, then compaction; picked 200k).
// Every message re-reads the whole context, and the runs between 150k and 330k were three quarters of a week's spend.
// After each tool call inside a helper agent this reads the agent's own transcript and, at most once per mark:
//   at WARN_AT it tells the agent to finish its step, write a handoff and end, so the lead starts a fresh one from it;
//   at URGENT_AT it says so again, now;
//   after a compaction (the agents' autoCompactWindow, CAP) it tells the agent to re-read its handoff first.
// It works in any folder, video or not, and never blocks: a main session (no agent_id) or any error says nothing.
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { runtimeName } from '../../tools/core/lib/foundation.mjs'

export const CAP = 200_000
export const WARN_AT = 150_000
export const URGENT_AT = 180_000
const TAIL = 4 * 1024 * 1024

/** The helper agent's own transcript: <session folder>/subagents/agent-<id>.jsonl next to the session's transcript. */
export function agentTranscript({ transcript_path: tp = '', session_id: sid = '', agent_id: id = '' }) {
  if (!id || !tp) return null
  if (tp.includes(id)) return tp
  const dir = join(dirname(tp), sid || basename(tp, '.jsonl'), 'subagents')
  const named = join(dir, `agent-${id}.jsonl`)
  if (existsSync(named)) return named
  try {
    const hit = readdirSync(dir).find((f) => f.endsWith('.jsonl') && f.includes(id))
    return hit ? join(dir, hit) : null
  } catch {
    return null
  }
}

function tail(file) {
  const fd = openSync(file, 'r')
  try {
    const size = fstatSync(fd).size
    const len = Math.min(size, TAIL)
    const buf = Buffer.alloc(len)
    readSync(fd, buf, 0, len, size - len)
    return buf.toString('utf8')
  } finally {
    closeSync(fd)
  }
}

/** The context of the agent's last message, and how many compactions its transcript holds (in the tail read). */
export function readAgent(file) {
  const text = tail(file)
  let context = 0
  let compactions = 0
  for (const line of text.split('\n')) {
    if (line.includes('"compact_boundary"')) compactions++
    if (!line.includes('"usage"') || !line.includes('"assistant"')) continue
    try {
      const u = JSON.parse(line)?.message?.usage
      if (u) context = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
    } catch {}
  }
  return { context, compactions }
}

/** Where the agent writes its handoff: the runtime's handoffs folder, one file per agent run. */
export function handoffPath({ cwd = '', agent_type: type = '', agent_id: id = '' }, home = homedir()) {
  const name = (type || 'agent').replace(/^.*:/, '').replace(/[^A-Za-z0-9_-]/g, '-')
  return join(home, `.${runtimeName()}`, 'handoffs', basename(cwd || 'session'), 'agents', `${name}-${String(id).slice(0, 8)}.md`)
}

const k = (n) => `${Math.round(n / 1000)}k`

/** What to tell the agent now, given its state and what it was told before. Returns { text, state }; text '' says nothing. */
export function decide({ context, compactions }, before = {}, path) {
  const state = { warned: before.warned ?? 0, compactions: before.compactions ?? 0 }
  if (compactions > state.compactions) {
    state.compactions = compactions
    state.warned = 0
    return { state, text: `yt: your context was compacted. Read your handoff ${path} before anything else (if you did not write one, write it now from the summary), then go on from its next steps.` }
  }
  const mark = context >= URGENT_AT ? 2 : context >= WARN_AT ? 1 : 0
  if (mark <= state.warned) return { state, text: '' }
  state.warned = mark
  const write = `write your handoff to ${path} (under 60 lines: the task, done, not done, files changed, frames already judged, next steps), send your final report with that path in it, and end. The lead starts a fresh agent from the handoff`
  return {
    state,
    text: mark === 2
      ? `yt: context ${k(context)}, near the ${k(CAP)} cap. Stop after this step: ${write}. At ${k(CAP)} the context is compacted.`
      : `yt: context ${k(context)} of the ${k(CAP)} cap (every message re-reads all of it). Finish the step you are on, then ${write}. Read no more images than the step needs.`,
  }
}

/** The whole hook: input in, the line for the agent out ('' for nothing). stateDir keeps what each agent was told. */
export function agentContextNote(input, { home = homedir(), stateDir } = {}) {
  if (!input?.agent_id) return ''
  const file = agentTranscript(input)
  if (!file || !existsSync(file)) return ''
  const dir = stateDir ?? join(home, `.${runtimeName()}`, 'yt-agent-context')
  const stateFile = join(dir, `${String(input.agent_id).replace(/[^A-Za-z0-9_-]/g, '')}.json`)
  let before = {}
  try { before = JSON.parse(readFileSync(stateFile, 'utf8')) } catch {}
  const path = handoffPath(input, home)
  const { text, state } = decide(readAgent(file), before, path)
  if (text) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(stateFile, JSON.stringify(state))
    mkdirSync(dirname(path), { recursive: true })
  }
  return text
}

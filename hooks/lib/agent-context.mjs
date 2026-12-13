// The context cap for helper agents (owner, 2026-12-07: a cap with a handoff, then compaction; picked 200k).
// Every message re-reads the whole context, and the runs between 150k and 330k were three quarters of a week's spend.
// After each tool call inside a helper agent this reads the agent's own transcript and, at most once per mark:
//   at WARN_AT it tells the agent to finish its step, write a handoff and end, so the lead starts a fresh one from it;
//   at URGENT_AT it says so again, now;
//   at NO_OUTPUT_AT, once, if the agent has written nothing yet: write the first change now or split the task (reading is where helpers burn the cap);
//   after a compaction (the agents' autoCompactWindow, CAP) it tells the agent to re-read its handoff first.
// The editor reads cut.json, so it gets more room (owner, 2026-12-14): handoff at 200k, compaction at 250k (CAPS, capsFor).
// A main session (no agent_id) is never capped or compacted here: at MAIN_WARN_AT and every MAIN_STEP after it, it is
// nudged once to offer the owner a handoff and a clear at its next stop (owner, 2026-12-08: "add warning").
// From MAIN_URGENT_AT the nudge says to start nothing new and hand off now, and the Stop hook (mainStopLine) tells the
// owner in one line at every stop (owner, 2026-12-14: a session ran to 360k because "at the next stop" never came).
// It works in any folder, video or not, and never blocks: any error says nothing.
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { runtimeName } from '../../tools/core/lib/foundation.mjs'

export const CAP = 200_000
export const WARN_AT = 150_000
export const URGENT_AT = 180_000
export const NO_OUTPUT_AT = 90_000 // 60% of WARN_AT: reading with nothing written yet
export const MAIN_WARN_AT = 150_000
export const MAIN_STEP = 50_000
export const MAIN_URGENT_AT = 250_000
// Per agent type (the name after "yt:"); a type not listed here has the helper default above. The agent's autoCompactWindow matches its cap.
const CAPS = { editor: { warn: 200_000, urgent: 230_000, cap: 250_000 } }
export const capsFor = (type = '') => ({ ...(CAPS[String(type ?? '').replace(/^.*:/, '')] ?? { warn: WARN_AT, urgent: URGENT_AT, cap: CAP }) })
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

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
// a Bash command that makes or changes a file: a build, a redirect (not 2>&1, not /dev/null), tee, sed -i
const WRITING_BASH = /\byt (build|motion (render|save)|cut src)\b|\btee\b|\bsed -i\b|(?<![\d&])>>?\s*(?!&|\/dev\/null)[\w./~"'$]/

/** Has the agent written anything yet: a Write or Edit under its working folder, or a Bash command that writes. Reads the whole transcript. */
export function wroteSomething(file, cwd) {
  let text
  try { text = readFileSync(file, 'utf8') } catch { return true }
  for (const line of text.split('\n')) {
    if (!line.includes('"tool_use"')) continue
    try {
      for (const b of JSON.parse(line)?.message?.content ?? []) {
        if (b?.type !== 'tool_use') continue
        const i = b.input ?? {}
        if (WRITE_TOOLS.has(b.name) && typeof i.file_path === 'string' && (!cwd || i.file_path.startsWith(cwd))) return true
        if (b.name === 'Bash' && typeof i.command === 'string' && WRITING_BASH.test(i.command)) return true
      }
    } catch {}
  }
  return false
}

const k = (n) => `${Math.round(n / 1000)}k`

/** What to tell the agent now, given its state and what it was told before. Returns { text, state }; text '' says nothing. */
export function decide({ context, compactions, wrote }, before = {}, path, caps = capsFor()) {
  const { warn: warnAt, urgent: urgentAt, cap } = caps
  const state = { warned: before.warned ?? 0, compactions: before.compactions ?? 0 }
  if (before.noOutput) state.noOutput = true
  if (compactions > state.compactions) {
    state.compactions = compactions
    state.warned = 0
    delete state.noOutput
    return { state, text: `yt: your context was compacted. Read your handoff ${path} before anything else (if you did not write one, write it now from the summary), then go on from its next steps.` }
  }
  if (wrote === false && !state.noOutput && context >= NO_OUTPUT_AT && context < warnAt) {
    state.noOutput = true
    return { state, text: `yt: context ${k(context)} and no output yet (nothing written under the video folder): write the first change now or split the task (by beat range: \`yt cut digest --range 20-40\`) and report what is done. Read digests, not whole files: \`yt cut digest\`, \`yt moments digest --ids a,b\`, \`yt cut notes --last 2\`.` }
  }
  const mark = context >= urgentAt ? 2 : context >= warnAt ? 1 : 0
  if (mark <= state.warned) return { state, text: '' }
  state.warned = mark
  const write = `write your handoff to ${path} (under 60 lines, first line "changed so far: <files or none>", then the task, done, not done, files changed, frames already judged, next steps), send your final report with that path in it, and end. The lead starts a fresh agent from the handoff`
  return {
    state,
    text: mark === 2
      ? `yt: context ${k(context)}, near the ${k(cap)} cap. Stop after this step: ${write}. At ${k(cap)} the context is compacted.`
      : `yt: context ${k(context)} of the ${k(cap)} cap (every message re-reads all of it). Finish the step you are on, then ${write}. Read no more images than the step needs.`,
  }
}

/** Where a main session's handoff goes: the runtime's handoffs folder under the working folder's name (AGENTS.md). */
export function mainHandoffDir({ cwd = '' }, home = homedir()) {
  return join(home, `.${runtimeName()}`, 'handoffs', basename(cwd || 'session'))
}

/** What to tell a main session now. A nudge, never a stop: one note at MAIN_WARN_AT and one per MAIN_STEP after it;
 *  under MAIN_WARN_AT (after a clear or a compaction) the marks start again. Returns { text, state }. */
export function decideMain({ context }, before = {}, dir) {
  const state = { warned: before.warned ?? 0 }
  if (context < MAIN_WARN_AT) return { state: { warned: 0 }, text: '' }
  const mark = 1 + Math.floor((context - MAIN_WARN_AT) / MAIN_STEP)
  if (mark <= state.warned) return { state, text: '' }
  state.warned = mark
  const handoff = `write a handoff to ${dir}/<topic>.md (under 60 lines, first line "changed so far: <files or none>", then the task, done, not done, files, next steps)`
  return {
    state,
    text: context >= MAIN_URGENT_AT
      ? `yt: this main session is at ${k(context)} context, past the ${k(MAIN_URGENT_AT)} line, and every message re-reads all of it. Start no new agent and no new task. Finish the step you are on, ${handoff}, tell the owner in one line, and ask them to /clear and say "Read <handoff> and continue".`
      : `yt: this main session is at ${k(context)} context, and every message re-reads all of it. Plan to hand off at the next stop (the task done, or a phase boundary): tell the owner in one line, ${handoff}, and suggest they /clear and say "Read <handoff> and continue". Before ${k(MAIN_URGENT_AT)}, start no agent that needs a long brief.`,
  }
}

/** The Stop hook's line for the owner: a main session at MAIN_URGENT_AT or more says so at every stop. '' for an agent or a smaller session. */
export function mainStopLine(input, { home = homedir() } = {}) {
  if (!input || input.agent_id) return ''
  const file = input.transcript_path
  if (!file || !existsSync(file)) return ''
  const { context } = readAgent(file)
  if (context < MAIN_URGENT_AT) return ''
  return `yt: this main session is at ${k(context)} context. Handoff to ${mainHandoffDir(input, home)}/<topic>.md, then /clear and say "Read <handoff> and continue".`
}

function mainContextNote(input, { home, stateDir }) {
  const file = input.transcript_path
  if (!file || !input.session_id || !existsSync(file)) return ''
  const dir = stateDir ?? join(home, `.${runtimeName()}`, 'yt-agent-context')
  const stateFile = join(dir, `main-${String(input.session_id).replace(/[^A-Za-z0-9_-]/g, '')}.json`)
  let before = {}
  try { before = JSON.parse(readFileSync(stateFile, 'utf8')) } catch {}
  const { text, state } = decideMain(readAgent(file), before, mainHandoffDir(input, home))
  if (text || (before.warned ?? 0) !== state.warned) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(stateFile, JSON.stringify(state))
  }
  return text
}

/** The whole hook: input in, the line for the agent out ('' for nothing). stateDir keeps what each agent was told. */
export function agentContextNote(input, { home = homedir(), stateDir } = {}) {
  if (!input?.agent_id) return input ? mainContextNote(input, { home, stateDir }) : ''
  const file = agentTranscript(input)
  if (!file || !existsSync(file)) return ''
  const dir = stateDir ?? join(home, `.${runtimeName()}`, 'yt-agent-context')
  const stateFile = join(dir, `${String(input.agent_id).replace(/[^A-Za-z0-9_-]/g, '')}.json`)
  let before = {}
  try { before = JSON.parse(readFileSync(stateFile, 'utf8')) } catch {}
  const path = handoffPath(input, home)
  const read = readAgent(file)
  if (read.context >= NO_OUTPUT_AT && read.context < capsFor(input.agent_type).warn && !before.noOutput) read.wrote = wroteSomething(file, input.cwd)
  const caps = capsFor(input.agent_type)
  const { text, state } = decide(read, before, path, caps)
  if (text) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(stateFile, JSON.stringify(state))
    mkdirSync(dirname(path), { recursive: true })
  }
  return text
}

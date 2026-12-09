// Which agent file a run should follow, and whether it did. An agent can be started as its own type (yt:script-writer) or as a
// general one told to act as it; the second runs at the session's effort, not the file's. Reading only.
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs'
import { join } from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const AGENTS = join(FOUNDATION_ROOT, 'agents')
const HEAD_BYTES = 256 * 1024
const TAIL_BYTES = 512 * 1024

/** The stage whose work an agent does. An agent with none (editor, critic) is checked, but marks no stage. */
export const STAGE_OF = { 'script-writer': 'draft', 'moments-miner': 'moments', 'sound-designer': 'sound', 'beat-checker': 'data', analyst: 'readings', 'scenario-writer': 'scenario', 'scenario-checker': 'scenario' }

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

/** { name, model, effort, effortMax } from the front matter of agents/<name>.md, or null. effortMax: the highest a launcher may raise it to. */
export function agentFile(name, dir = AGENTS) {
  if (!/^[a-z][a-z-]*$/.test(String(name ?? ''))) return null
  const file = join(dir, `${name}.md`)
  if (!existsSync(file)) return null
  const head = /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
  const field = (k) => new RegExp(`^${k}:\\s*["']?([\\w.-]+)`, 'm').exec(head)?.[1] ?? null
  return { name, model: field('model'), effort: field('effort'), effortMax: field('effortMax') }
}

const agentNames = (dir = AGENTS) => readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3))
const ownType = (type) => /^yt:([a-z-]+)$/.exec(String(type ?? ''))?.[1] ?? null

/**
 * The agent a prompt tells its reader to be, or null: "follow agents/x.md", "your instructions are the file .../agents/x.md",
 * "you are the x", "act as x". A prompt that only names the file (a builder who edits it, a reviewer who reads it) is none.
 */
export function actsAs(prompt, dir = AGENTS) {
  const text = String(prompt ?? '').slice(0, 20000)
  const hits = agentNames(dir).flatMap((name) => {
    const path = `agents/${name}\\.md`
    const words = name.replace(/-/g, '[- ]')
    const found = [
      new RegExp(`\\b(?:follow|obey)\\s+(?:the\\s+(?:file|rules|instructions)\\s+(?:in\\s+|at\\s+)?)?[\`"']?[^\\s\`"']*${path}`, 'i'),
      new RegExp(`\\binstructions\\s+(?:are|is|live)\\b[^.\\n]{0,40}?[\`"']?[^\\s\`"']*${path}`, 'i'),
      new RegExp(`\\b(?:read|open)\\s+[\`"']?[^\\s\`"']*${path}[\`"']?[^.\\n]{0,30}\\b(?:and|then)\\s+(?:follow|do)\\b`, 'i'),
      new RegExp(`\\b(?:you are|act(?:ing)? as|work(?:ing)? as)\\s+(?:the\\s+)?(?:yt[: ])?${words}\\b`, 'i'),
    ].map((re) => text.search(re)).filter((i) => i >= 0)
    return found.length ? [{ name, at: Math.min(...found) }] : []
  })
  return hits.sort((a, b) => a.at - b.at)[0]?.name ?? null
}

const wantedText = (f) => [f.model, f.effort && `effort ${f.effort}`].filter(Boolean).join(', ')

/** One line for a general agent about to be started in one of our roles, or null. Never a refusal. */
export function startNote(toolInput, dir = AGENTS) {
  if (ownType(toolInput?.subagent_type)) return null
  const name = actsAs(toolInput?.prompt, dir)
  if (!name) return null
  return `yt flow: this prompt is the ${name}'s job. Start it as yt:${name} (${wantedText(agentFile(name, dir))}): a general agent runs at the session's effort. If this session has no such type, open a new one.`
}

function part(file, bytes, fromEnd) {
  const fd = openSync(file, 'r')
  try {
    const { size } = fstatSync(fd)
    const n = Math.min(size, bytes)
    const buf = Buffer.alloc(n)
    readSync(fd, buf, 0, n, fromEnd ? size - n : 0)
    return buf.toString('utf8')
  } finally {
    closeSync(fd)
  }
}
const parse = (l) => {
  try {
    return JSON.parse(l)
  } catch {
    return null
  }
}

/** What an agent's log says: { prompt, effort, model }, each null when it is not there. */
export function readLog(file) {
  if (!file || !existsSync(file)) return { prompt: null, effort: null, model: null }
  const first = parse(part(file, HEAD_BYTES, false).split('\n')[0])
  const c = first?.message?.content
  const prompt = typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x?.text ?? '').join('\n') : null
  let effort = null
  let model = null
  for (const l of part(file, TAIL_BYTES, true).split('\n').reverse()) {
    const o = parse(l)
    if (!o) continue
    effort ??= typeof o.effort === 'string' ? o.effort : null
    const m = o.message?.model
    model ??= typeof m === 'string' && !m.startsWith('<') ? m : null
    if (effort && model) break
  }
  return { prompt, effort, model }
}

/** Which of our agents just ended, and when it started (ms, or null): { agent, startedAt }, or null when it is none of ours. */
export function stoppedAgent(input, dir = AGENTS) {
  const log = input?.agent_transcript_path ?? null
  let meta = null
  try {
    meta = JSON.parse(readFileSync(String(log).replace(/\.jsonl$/, '.meta.json'), 'utf8'))
  } catch { /* older runs have none */ }
  const type = meta?.spawnedAgentType ?? meta?.agentType ?? input?.agent_type ?? null
  const agent = ownType(type) ?? ownType(input?.agent_type) ?? actsAs(readLog(log).prompt, dir)
  if (!agent) return null
  let startedAt = null
  if (log && existsSync(log)) {
    const first = parse(part(log, HEAD_BYTES, false).split('\n')[0])
    startedAt = Date.parse(first?.timestamp ?? '') || null
  }
  return { agent, startedAt }
}

/**
 * A finished agent against its file, from the stop hook's input: { agent, stage, known, ok, line }, or null when it is none of
 * ours. known: the effort was found somewhere. line: the one sentence to say, null when all is right. Without an effort only
 * the type is checked, and ok is null (nothing is marked or cleared).
 */
export function stopCheck(input, dir = AGENTS) {
  const log = input?.agent_transcript_path ?? null
  let meta = null
  try {
    meta = JSON.parse(readFileSync(String(log).replace(/\.jsonl$/, '.meta.json'), 'utf8'))
  } catch { /* older runs have none */ }
  const type = meta?.spawnedAgentType ?? meta?.agentType ?? input?.agent_type ?? null
  const own = ownType(type) ?? ownType(input?.agent_type)
  const said = readLog(log)
  const agent = own ?? actsAs(said.prompt, dir)
  const want = agent ? agentFile(agent, dir) : null
  if (!want) return null
  const effort = input?.effort?.level ?? meta?.effort ?? said.effort
  const model = said.model ?? meta?.model ?? null
  const stage = STAGE_OF[agent] ?? null
  const wrongModel = Boolean(want.model && want.model !== 'inherit' && model && !model.includes(want.model))
  const raised = Boolean(want.effortMax && EFFORTS.indexOf(effort) > EFFORTS.indexOf(want.effort) && EFFORTS.indexOf(effort) <= EFFORTS.indexOf(want.effortMax))
  const wrongEffort = Boolean(want.effort && effort && want.effort !== effort && !raised)
  const known = Boolean(effort) || !want.effort
  const as = own ? '' : ' as a general agent'
  if (wrongModel || wrongEffort) {
    const got = [wrongModel && 'another model', wrongEffort && `effort ${effort}`].filter(Boolean).join(' and ')
    return { agent, stage, known, ok: false, line: `${agent} ran${as} at ${got}; its file says ${wantedText(want)}` }
  }
  if (!known) return { agent, stage, known, ok: null, line: own ? null : `${agent} ran${as}, at an effort nobody could read; start it as yt:${agent}` }
  return { agent, stage, known, ok: true, line: null }
}

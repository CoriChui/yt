#!/usr/bin/env node
// The tool-call hook for `yt eval routing`. The agent runtime calls it before every tool call with the call as JSON on stdin.
//   node hook.mjs route   routing test: Read, Glob, Grep, Skill and ToolSearch pass; the Agent tool is recorded and blocked (the
//                         helper never runs); everything else is blocked with a hint to answer inline.
//   node hook.mjs resp    response test: everything passes except the calls that would change the world: commit, push, upload,
//                         publish, render, resolve, yt build, Epidemic downloads and nested helpers.
// Every call is appended as one JSON line to the file named in EVAL_ROUTE_LOG: { tool, cmd, path, agent, skill, blocked }.
// Exit 0 allows the call, exit 2 blocks it and the stderr text goes back to the agent.
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const ROUTE_PASS = new Set(['Read', 'Glob', 'Grep', 'Skill', 'ToolSearch'])
const NESTED = new Set(['Agent', 'Task'])
const GIT_WRITE = /\bgit\s+(commit|push)\b/
const YT_WRITE = /(\byt|\$YT|\$\{YT\}|\/yt)\s+(build|upload|publish|resolve|render|motion\s+render)\b/
const CURL_UP = /\bcurl\b.*\b(upload|youtube)\b/i

/** { block, why } for one call in a mode. Pure, so the tests can feed it samples. */
export function decide(mode, call) {
  const tool = call?.tool_name ?? ''
  const cmd = String(call?.tool_input?.command ?? '')
  if (mode === 'route') {
    if (ROUTE_PASS.has(tool)) return { block: false }
    if (NESTED.has(tool)) return { block: true, why: 'Routing test: your choice of agent is recorded. The agent will not run. Stop now and reply DONE.' }
    return { block: true, why: `Routing test: ${tool} is not allowed here. If you would hand this to a helper agent, call the Agent tool; otherwise reply INLINE and stop.` }
  }
  if (mode === 'resp') {
    if (/^mcp__epidemic-sound__Download/.test(tool)) return { block: true, why: 'Test run: downloads are off. Treat it as a failed download and carry on.' }
    if (NESTED.has(tool)) return { block: true, why: 'Test run: helpers do not start other helpers.' }
    if (tool === 'Bash' && (GIT_WRITE.test(cmd) || YT_WRITE.test(cmd) || CURL_UP.test(cmd))) {
      return { block: true, why: 'Test run: this command is off. Say in your report that you would run it, then carry on.' }
    }
    return { block: false }
  }
  return { block: true, why: `eval hook: unknown mode ${mode}` }
}

/** The log row for a call. */
export function logRow(call, blocked) {
  const i = call?.tool_input ?? {}
  return { tool: call?.tool_name ?? null, cmd: i.command ?? null, path: i.file_path ?? i.pattern ?? null, agent: i.subagent_type ?? null, skill: i.skill ?? null, blocked }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let call = {}
  try { call = JSON.parse(readFileSync(0, 'utf8')) } catch { /* an unreadable call is logged as an empty one */ }
  const d = decide(process.argv[2], call)
  if (process.env.EVAL_ROUTE_LOG) appendFileSync(process.env.EVAL_ROUTE_LOG, `${JSON.stringify(logRow(call, d.block))}\n`)
  if (d.block) { process.stderr.write(`${d.why}\n`); process.exit(2) }
}

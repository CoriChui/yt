#!/usr/bin/env node
// Guard hook entry: node hooks/guard.mjs <pre-bash|pre-write|pre-read|session-start|prompt|pre-agent|agent-stop|stop|post-tool>.
// post-tool (PostToolUse) is the helper agents' context cap (and the main session's handoff nudge) and pre-read their limit on big pictures, both in every folder,
// and neither blocks on an error: see hooks/lib/agent-context.mjs and hooks/lib/image-gate.mjs.
// Reads the hook's JSON from stdin. Prints nothing outside video folders and
// this repo, so other projects are not touched. Inside a video folder an internal
// error still denies a command that looks dangerous (see RISKY); a harmless one
// goes through with a warning, so a parse bug in the guard never blocks plain work.
// prompt (the UserPromptSubmit event) and the capture half of pre-write never block: see hooks/lib/capture.mjs.
// pre-agent, agent-stop and stop are the flow's alone and never block on an error: see hooks/lib/flow-hooks.mjs.
// Capture also follows a session that cds out of its video folder (hooks/lib/session-video.mjs).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { findProjectRoot } from '../tools/core/lib/project.mjs'
import { capturePreWrite, capturePrompt } from './lib/capture.mjs'
import { buildContext, videoRoot } from './lib/context.mjs'
import { anyFlow } from './lib/flow-scan.mjs'
import { decideAgentScope } from './lib/agent-scope.mjs'
import { tiedRoot, tieSession } from './lib/session-video.mjs'
import { decidePreBash, decidePreWrite, sessionStartSummary, spinLoopDecision, visibleBrowserDecision, visibleBrowserWriteDecision } from './lib/decide.mjs'

const event = process.argv[2]
const FLOW_ONLY = ['pre-agent', 'agent-stop', 'stop']
const MAX = 512 * 1024 * 1024

function emit(result) {
  if (result.decision === 'allow') {
    return
  }
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: result.decision, permissionDecisionReason: result.reason },
  }))
}

// One line for the agent's context, with no decision in it.
function note(hookEventName, additionalContext) {
  if (additionalContext) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext } }))
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX })
}

// What a commit will record, read the way the commit itself will read it.
function commitDiff({ dir, all, paths }) {
  const tail = paths.length ? ['--', ...paths] : []
  if (!all && !paths.length) {
    return { diff: git(['diff', '--cached', '-U0'], dir), names: git(['diff', '--cached', '--name-only'], dir).split('\n').filter(Boolean) }
  }
  try {
    return { diff: git(['diff', 'HEAD', '-U0', ...tail], dir), names: git(['diff', 'HEAD', '--name-only', ...tail], dir).split('\n').filter(Boolean) }
  } catch {
    // No commit yet: the index plus the working tree.
    const diff = git(['diff', '--cached', '-U0', ...tail], dir) + git(['diff', '-U0', ...tail], dir)
    const names = (git(['diff', '--cached', '--name-only', ...tail], dir) + git(['diff', '--name-only', ...tail], dir)).split('\n').filter(Boolean)
    return { diff, names }
  }
}

// Words a command needs to do harm the guard exists to stop. Only used when the guard itself fails.
const RISKY = /\bgit\s+(?:-\S+\s+)*(?:push|commit|reset|rebase|clean|filter-branch|update-ref|branch\s+-D|checkout\s+--|restore)\b|\brm\b|\bunlink\b|\btruncate\b|\bshred\b|\bdd\b|\bcurl\b|\bwget\b|\bscp\b|\brsync\b|\bupload|\bpublish|\bmv\b|\bxargs\b|\beval\b|\b(?:ba|z)?sh\s+-c\b|\bnode\s+-e\b|\bpython3?\b|\bperl\b|\bruby\b|\bffmpeg\b|\bsudo\b|>\s*\S|\byt\s+(?:upload|publish|post|release|render|build|draft|motion\s+render|voice|qa)\b|\brun-tests\b|\bhyperframes\b|\b(?:cp|tee|ln|chmod|chown|install|osascript)\b|\bfind\b[^|;&]*\s-(?:delete|exec|execdir|ok)\b/i

// The flow's half of a hook (hooks/lib/flow-hooks.mjs). It loads the stage reader, so only where something can be said, and it
// never stops a session or a prompt: an error is the fallback.
async function flow(fn, fallback) {
  try {
    return fn(await import('./lib/flow-hooks.mjs'))
  } catch {
    return fallback
  }
}

async function prompt(input, ctx) {
  const lines = [capturePrompt(input, ctx), ctx?.config?.flow ? await flow((m) => m.flowPrompt(ctx, input), null) : null]
  note('UserPromptSubmit', lines.filter(Boolean).join('\n'))
}

// The one flow hook that can hold a session, and only with flow.drive on. An error lets it stop and says so.
async function stop(input, ctx) {
  if (ctx.config.flow.drive !== true) return
  let out
  try {
    if (process.env.YT_GUARD_FAIL_FOR_TEST) throw new Error('forced failure for the tests')
    out = (await import('./lib/flow-hooks.mjs')).flowStop(ctx, input)
  } catch (e) {
    out = { systemMessage: `yt flow: the next step could not be read (${String(e.message).split('\n')[0]}), so nothing was sent on` }
  }
  if (out) process.stdout.write(JSON.stringify(out))
}

// A driven session's commands and edits keep its lease, so a long turn never loses it.
async function renew(input, ctx) {
  if (ctx?.config?.flow?.drive !== true) return
  try { (await import('../tools/flow/lib/lease.mjs')).renewLease(ctx.root, String(input.session_id ?? '')) } catch {}
}

// An agent that ends a rules step without its verdict file gets one line, with or without the flow.
async function rulesLine(input, ctx) {
  if (ctx?.kind !== 'video') return null
  try {
    const [{ stoppedAgent }, { rulesStopLine }] = await Promise.all([import('../tools/flow/lib/agent-files.mjs'), import('../tools/rules/lib/agent-rules.mjs')])
    return rulesStopLine(ctx.root, stoppedAgent(input))
  } catch {
    return null
  }
}

async function flowOnly(input, ctx) {
  if (event === 'stop') {
    // a main session at 250k or more tells the owner in one line, with or without the flow (hooks/lib/agent-context.mjs)
    let line = ''
    try { line = (await import('./lib/agent-context.mjs')).mainStopLine(input) } catch {}
    if (line) {
      process.stdout.write(JSON.stringify({ systemMessage: line }))
      return
    }
  }
  if (event === 'agent-stop') {
    const lines = [ctx?.config?.flow ? await flow((m) => m.flowAgentStop(ctx, input), null) : null, await rulesLine(input, ctx)].filter(Boolean)
    if (lines.length) process.stdout.write(JSON.stringify({ systemMessage: lines.join('\n') }))
    return
  }
  if (!ctx?.config?.flow) return
  if (event === 'stop') return stop(input, ctx)
  if (event === 'pre-agent') note('PreToolUse', await flow((m) => m.flowAgentStart(ctx, input), null))
}

let input = null
try {
  input = JSON.parse(readFileSync(0, 'utf8') || '{}')
  if (event === 'pre-read') {
    try { emit((await import('./lib/image-gate.mjs')).decideRead(input)) } catch {}
    process.exit(0)
  }
  if (event === 'post-tool') {
    try { note('PostToolUse', (await import('./lib/agent-context.mjs')).agentContextNote(input)) } catch {}
    process.exit(0)
  }
  // what a helper agent may touch, everywhere (hooks/lib/agent-scope.mjs)
  const scoped = decideAgentScope(event, input)
  if (scoped) {
    emit(scoped)
    process.exit(0)
  }
  // OBS work in any folder waits for the yt:record skill (hooks/lib/obs-skill.mjs)
  if (event === 'pre-bash') {
    const obs = (await import('./lib/obs-skill.mjs')).obsSkillDecision(input)
    if (obs) {
      emit(obs)
      process.exit(0)
    }
  }
  const cwd = input.cwd ?? process.cwd()
  const file = input.tool_input?.file_path
  const ctx = buildContext({ cwd, env: process.env })
  // capture follows the session, not only the cwd: see hooks/lib/session-video.mjs
  const fileRoot = event === 'pre-write' && typeof file === 'string' && file ? findProjectRoot(dirname(resolve(cwd, file))) : null
  for (const root of [ctx?.kind === 'video' ? ctx.root : null, fileRoot]) {
    if (root) try { tieSession(input.session_id, root, process.env) } catch {}
  }
  const captureCtx = () => {
    if (ctx?.kind === 'video') return ctx
    const root = fileRoot ?? tiedRoot(input.session_id, process.env)
    const c = root ? buildContext({ cwd: root, env: process.env }) : null
    return c?.kind === 'video' ? { ...c, cwd: resolve(cwd) } : null
  }
  if (event === 'pre-bash' || event === 'pre-write') await renew(input, captureCtx())
  if (FLOW_ONLY.includes(event)) await flowOnly(input, captureCtx())
  else if (ctx) {
    if (event === 'pre-bash' && process.env.YT_GUARD_FAIL_FOR_TEST) throw new Error('forced failure for the tests')
    if (event === 'pre-bash') emit(decidePreBash(input.tool_input?.command ?? '', ctx, commitDiff))
    else if (event === 'pre-write') {
      const verdict = decidePreWrite(file, ctx, input.tool_input)
      if (verdict.decision === 'allow') note('PreToolUse', capturePreWrite(file, captureCtx()))
      else emit(verdict)
    } else if (event === 'prompt') await prompt(input, captureCtx())
    else if (event === 'session-start' && ctx.kind === 'video') {
      const pad = join(ctx.root, 'scratchpad.md')
      const summary = sessionStartSummary(ctx, existsSync(pad) ? readFileSync(pad, 'utf8') : '')
      process.stdout.write(ctx.config.flow ? await flow((m) => m.flowSessionStart(ctx, input, summary), summary) : summary)
    }
  }
  // outside any yt folder only loops that only spin (they load the whole machine, and every render on it) and visible browser windows (they take the
  // owner's focus, and the scripts that open them often sit in a scratchpad) are held
  else if (event === 'pre-bash') {
    const command = input.tool_input?.command ?? ''
    const held = spinLoopDecision(command) ?? visibleBrowserDecision(command)
    if (held) emit(held)
  } else if (event === 'prompt') await prompt(input, captureCtx())
  else if (event === 'pre-write') {
    const held = visibleBrowserWriteDecision(input.tool_input)
    if (held) emit(held)
    else note('PreToolUse', capturePreWrite(file, captureCtx()))
  } else if (event === 'session-start' && anyFlow(cwd)) process.stdout.write((await flow((m) => m.flowFolders(cwd), [])).join('\n'))
} catch (e) {
  // a prompt is never blocked, and neither is an agent or the end of a turn
  if (event === 'prompt' || FLOW_ONLY.includes(event)) process.exit(0)
  let inVideo = false
  try { inVideo = Boolean(videoRoot({ cwd: input?.cwd ?? process.cwd(), env: process.env })) } catch { inVideo = true }
  if (inVideo) {
    const reason = `the yt guard failed (${e.message}), so it blocks this call. Run yt doctor.`
    if (event === 'session-start') process.stdout.write(`yt guard problem: ${e.message}`)
    else if (event === 'pre-bash' && input && !RISKY.test(String(input?.tool_input?.command ?? ''))) {
      process.stdout.write(JSON.stringify({ systemMessage: `yt guard problem (call let through, nothing risky in it): ${e.message}. Run yt doctor.` }))
    } else emit({ decision: 'deny', reason })
  }
}

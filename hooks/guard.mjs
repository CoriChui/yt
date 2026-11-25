#!/usr/bin/env node
// Guard hook entry: node hooks/guard.mjs <pre-bash|pre-write|session-start|prompt>.
// Reads the hook's JSON from stdin. Prints nothing outside video folders and
// this repo, so other projects are not touched. Inside a video folder an internal
// error still denies a command that looks dangerous (see RISKY); a harmless one
// goes through with a warning, so a parse bug in the guard never blocks plain work.
// prompt (the UserPromptSubmit event) and the capture half of pre-write never block: see hooks/lib/capture.mjs.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { capturePreWrite, capturePrompt } from './lib/capture.mjs'
import { buildContext, videoRoot } from './lib/context.mjs'
import { decidePreBash, decidePreWrite, sessionStartSummary, spinLoopDecision, youtubeWriteDecision } from './lib/decide.mjs'

const event = process.argv[2]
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

let input = null
try {
  input = JSON.parse(readFileSync(0, 'utf8') || '{}')
  const ctx = buildContext({ cwd: input.cwd ?? process.cwd(), env: process.env })
  if (ctx) {
    if (event === 'pre-bash' && process.env.YT_GUARD_FAIL_FOR_TEST) throw new Error('forced failure for the tests')
    if (event === 'pre-bash') emit(decidePreBash(input.tool_input?.command ?? '', ctx, commitDiff))
    else if (event === 'pre-write') {
      const verdict = decidePreWrite(input.tool_input?.file_path, ctx)
      if (verdict.decision === 'allow') note('PreToolUse', capturePreWrite(input.tool_input?.file_path, ctx))
      else emit(verdict)
    } else if (event === 'prompt') note('UserPromptSubmit', capturePrompt(input, ctx))
    else if (event === 'session-start' && ctx.kind === 'video') {
      const pad = join(ctx.root, 'scratchpad.md')
      process.stdout.write(sessionStartSummary(ctx, existsSync(pad) ? readFileSync(pad, 'utf8') : ''))
    }
  }
  // outside any yt folder only the channel writes (they reach the live channel from anywhere) and loops that
  // only spin (they load the whole machine, and every render on it) are held
  else if (event === 'pre-bash') {
    const command = input.tool_input?.command ?? ''
    const held = youtubeWriteDecision(command, input.cwd ?? process.cwd()) ?? spinLoopDecision(command)
    if (held) emit(held)
  }
} catch (e) {
  // a prompt is never blocked
  if (event === 'prompt') process.exit(0)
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

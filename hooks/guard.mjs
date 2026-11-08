#!/usr/bin/env node
// Guard hook entry: node hooks/guard.mjs <pre-bash|pre-write|session-start>.
// Reads the hook's JSON from stdin. Prints nothing outside video folders and
// this repo, so other projects are not touched.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildContext } from './lib/context.mjs'
import { decidePreBash, decidePreWrite, sessionStartSummary, shellParts } from './lib/decide.mjs'

const event = process.argv[2]
let input = {}
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}') } catch { process.exit(0) }

const ctx = buildContext({ cwd: input.cwd ?? process.cwd(), env: process.env })
if (!ctx) process.exit(0)

function emit(result) {
  if (result.decision === 'allow') return
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: result.decision, permissionDecisionReason: result.reason },
  }))
}

function stagedDiff(cwd) {
  try { return execFileSync('git', ['diff', '--cached', '-U0'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return '' }
}

if (event === 'pre-bash') {
  const command = input.tool_input?.command ?? ''
  const isCommit = shellParts(command).some(w => w[0] === 'git' && w.includes('commit'))
  emit(decidePreBash(command, ctx, isCommit ? { diff: stagedDiff(ctx.cwd) } : undefined))
} else if (event === 'pre-write') {
  emit(decidePreWrite(input.tool_input?.file_path, ctx))
} else if (event === 'session-start' && ctx.kind === 'video') {
  const pad = join(ctx.root, 'scratchpad.md')
  process.stdout.write(sessionStartSummary(ctx, existsSync(pad) ? readFileSync(pad, 'utf8') : ''))
}

// One the runtime's headless mode (`-p`) call on the owner's runtime login: no tools, no MCP, no settings, no session, run from an empty
// folder so no instructions file is read. No API key anywhere. The binary is the runtime's binary, or YT_MODEL_BIN (the tests' fake).
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runtimeName } from '../../core/lib/foundation.mjs'

export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000

/** The arguments of one call. The prompt for the user turn goes on stdin. */
export const modelArgs = ({ model, effort, system }) => ['-p', '--model', model, '--effort', effort, '--system-prompt', system, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--output-format', 'json']

/** Sends `user` and returns the model's text. Throws one clear line on an error reply, a bad reply, a timeout or a missing binary. */
export function modelCall({ model, effort = 'medium', system, user, bin = process.env.YT_MODEL_BIN || runtimeName(), timeoutMs = DEFAULT_TIMEOUT_MS }) {
  return new Promise((resolve, reject) => {
    const cwd = mkdtempSync(join(tmpdir(), 'yt-model-'))
    const p = spawn(bin, modelArgs({ model, effort, system }), { cwd, detached: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      try {
        process.kill(-p.pid, 'SIGKILL')
      } catch {
        /* gone */
      }
      reject(new Error(`the model call took over ${Math.round(timeoutMs / 1000)} s`))
    }, timeoutMs)
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('error', (e) => {
      clearTimeout(timer)
      reject(new Error(`could not run ${bin}: ${e.message}`))
    })
    p.on('close', (code) => {
      clearTimeout(timer)
      let d
      try {
        d = JSON.parse(out)
      } catch {
        return reject(new Error(`the model call exited ${code}: ${(err || out).slice(0, 200)}`))
      }
      if (d.is_error) return reject(new Error(`model call: ${String(d.result).slice(0, 200)}`))
      resolve(String(d.result ?? '').trim())
    })
    p.stdin.on('error', () => {})
    p.stdin.end(user)
  })
}

/** The JSON object in a reply (the model may wrap it in a fence or a sentence). Throws when there is none. */
export function jsonIn(text) {
  const a = text.indexOf('{')
  const b = text.lastIndexOf('}')
  if (a < 0 || b < a) throw new Error(`the reply has no JSON: ${text.slice(0, 120)}`)
  try {
    return JSON.parse(text.slice(a, b + 1))
  } catch (e) {
    throw new Error(`the reply's JSON does not parse: ${e.message}`)
  }
}

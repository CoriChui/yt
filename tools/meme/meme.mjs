#!/usr/bin/env node
// yt meme search|fetch|process|vault <args>   run the meme scripts (python3, exit codes pass through)
// Later stages add their own subcommands to HANDLERS.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { PY_SCRIPTS, pyArgs } from './lib/py.mjs'

const USAGE = 'usage: yt meme search|fetch|process|vault <args>'

function passthrough(sub, args, { config }) {
  const { cmd, argv, env } = pyArgs(sub, args, { config })
  const r = spawnSync(cmd, argv, { env, stdio: 'inherit' })
  if (r.error) {
    console.error(`yt meme: could not run ${cmd}: ${r.error.message}`)
    return 1
  }
  return r.status ?? 1
}

// subcommand -> (args, { config, root }) => exit code
export const HANDLERS = {
  ...Object.fromEntries(PY_SCRIPTS.map(s => [s, (args, ctx) => passthrough(s, args, ctx)])),
}

export async function main(argv) {
  const [sub, ...args] = argv
  if (!sub || !Object.hasOwn(HANDLERS, sub)) {
    console.error(sub ? `yt meme: unknown subcommand "${sub}"\n${USAGE}` : USAGE)
    return 2
  }
  // Outside a video folder (or with a broken video.json) the defaults apply, so the vault commands work anywhere.
  let root = null
  try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch { /* defaults */ }
  const { config } = loadConfig(root)
  return HANDLERS[sub](args, { config, root })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)))

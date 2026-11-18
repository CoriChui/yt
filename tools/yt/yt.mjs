#!/usr/bin/env node
// yt <tool> [args...]: one entry for every foundation tool.
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TOOLS, helpText, resolveTool, scoutArgsError, scoutChannel } from './lib/dispatch.mjs'

const toolsDir = dirname(dirname(fileURLToPath(import.meta.url)))
const [name, ...rest] = process.argv.slice(2)

if (!name || name === 'help' || name === '--help' || name === '-h') {
  console.log('usage: yt <tool> [args...]')
  for (const t of Object.keys(TOOLS)) console.log(`  ${t}`)
  process.exit(0)
}

const found = resolveTool(name)
if (found.error) {
  console.error(found.error)
  process.exit(2)
}
// --help or -h prints the tool's usage comment and never runs it: few tools parse it, and some would start work
if (found.entry && rest.some(a => a === '--help' || a === '-h')) {
  console.log(helpText(found.entry))
  process.exit(0)
}
const bad = name === 'scout' ? scoutArgsError(rest) : null
if (bad) {
  console.error(bad)
  process.exit(2)
}
let args = rest
let env = process.env
if (name === 'scout') {
  const sc = scoutChannel(rest)
  if (sc.error) {
    console.error(`yt scout: ${sc.error}`)
    process.exit(2)
  }
  args = sc.args
  env = sc.env
  if (sc.ignoredEnv) console.error(`yt scout: YT_CHANNEL=${sc.ignoredEnv} is ignored here; the channel is the video folder's, or --channel <id>, else agent-devlog`)
}
const r = found.exec
  ? spawnSync(join(dirname(toolsDir), found.exec), args, { stdio: 'inherit', env })
  : spawnSync(process.execPath, [join(toolsDir, found.entry), ...rest], { stdio: 'inherit' })
process.exit(r.status ?? 1)

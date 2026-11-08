#!/usr/bin/env node
// One-time setup. Safe to run again. Writes the untracked runtime files, shows
// the shell profile block and adds it only after a yes, then runs yt doctor.
//   ./install [--no-profile]
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { FOUNDATION_ROOT, rtPaths } from '../core/lib/foundation.mjs'
import { applyProfileBlock, npmInstalls, profileBlock, renderHooks, renderManifest } from './lib/render.mjs'

const args = new Set(process.argv.slice(2))
const pkg = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'package.json'), 'utf8'))
const rt = rtPaths()

function step(name, fn) {
  process.stdout.write(`- ${name} ... `)
  const note = fn()
  console.log(note ?? 'ok')
}

async function askYes(question) {
  if (!process.stdin.isTTY) return false
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const a = (await rl.question(`${question} [y/N] `)).trim().toLowerCase()
  rl.close()
  return a === 'y' || a === 'yes'
}

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 12)) {
  console.error(`Node ${process.versions.node} is too old; need 22.12 or newer`)
  process.exit(1)
}

// Later phases add steps here (OCR helper, Resolve import script).
const STEPS = [
  ...npmInstalls().map(({ label, args }) => [label, () => { execFileSync('npm', args, { cwd: FOUNDATION_ROOT, stdio: 'inherit' }) }]),
  ['write the plugin manifest (untracked)', () => {
    const dir = join(FOUNDATION_ROOT, rt.manifestDirName)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'plugin.json'), renderManifest(pkg))
  }],
  ['write the hook wiring (untracked)', () => {
    writeFileSync(join(FOUNDATION_ROOT, 'hooks', 'hooks.json'), renderHooks({ nodePath: process.execPath, guardPath: join(FOUNDATION_ROOT, 'hooks', 'guard.mjs') }))
  }],
]
for (const [name, fn] of STEPS) step(name, fn)

const profile = join(homedir(), '.zshrc')
const block = profileBlock({ repoRoot: FOUNDATION_ROOT, pluginDirsEnv: rt.pluginDirsEnv })
const current = existsSync(profile) ? readFileSync(profile, 'utf8') : ''
const next = applyProfileBlock(current, block)
if (next === current) {
  console.log(`- shell profile ... already set in ${profile}`)
} else if (args.has('--no-profile')) {
  console.log(`- shell profile ... skipped. Add this to ${profile} yourself:\n\n${block}`)
} else {
  console.log(`\nThis block goes into ${profile}:\n\n${block}`)
  if (await askYes('Add it?')) {
    writeFileSync(profile, next)
    console.log('Added. Open a new terminal (or run: source ~/.zshrc) so yt and the skills load.')
  } else {
    console.log('Not added. Add it yourself when ready.')
  }
}

const doctor = join(FOUNDATION_ROOT, 'tools', 'doctor', 'doctor.mjs')
if (existsSync(doctor)) {
  console.log('\nyt doctor:')
  const r = spawnSync(process.execPath, [doctor], { stdio: 'inherit' })
  process.exit(r.status ?? 1)
}

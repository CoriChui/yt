#!/usr/bin/env node
// One-time setup. Safe to run again. Writes the untracked runtime files, shows
// the shell profile block and adds it only after a yes, then runs yt doctor.
//   ./install [--yes | --no-profile]
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { FOUNDATION_ROOT, rtPaths } from '../core/lib/foundation.mjs'
import { expandHome, loadConfig } from '../core/lib/project.mjs'
import { ensureDtd } from '../roughcut/lib/fcpxml-validate.mjs'
import { ensureRemotionSkills } from './lib/remotion-skills.mjs'
import { applyProfileBlock, npmInstalls, profileAction, profileBlock, renderHooks, renderManifest } from './lib/render.mjs'

const args = new Set(process.argv.slice(2))
const pkg = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'package.json'), 'utf8'))
const rt = rtPaths()

async function step(name, fn) {
  process.stdout.write(`- ${name} ... `)
  const note = await fn()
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

const STEPS = [
  ...npmInstalls().map(({ label, args }) => [label, () => { execFileSync('npm', args, { cwd: FOUNDATION_ROOT, stdio: 'inherit' }) }]),
  ['write the plugin manifest (untracked)', () => {
    const dir = join(FOUNDATION_ROOT, rt.manifestDirName)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'plugin.json'), renderManifest(pkg))
  }],
  ['fetch the pinned FCPXML DTD into the cache (Apple\'s file, not kept in the repo)', async () => {
    const { config } = loadConfig(null)
    await ensureDtd({ ...config.fcpxml.dtd, file: expandHome(config.fcpxml.dtd.file) })
  }],
  ['fetch the Remotion usage skills at the pinned commit (upstream, not kept in the repo)', () => {
    const { config } = loadConfig(null)
    return ensureRemotionSkills({ repo: config.motion.skillsRepo, commit: config.motion.skillsCommit, dest: join(FOUNDATION_ROOT, 'skills') })
  }],
  ['write the hook wiring (untracked)', () => {
    writeFileSync(join(FOUNDATION_ROOT, 'hooks', 'hooks.json'), renderHooks({ nodePath: process.execPath, guardPath: join(FOUNDATION_ROOT, 'hooks', 'guard.mjs') }))
  }],
]
for (const [name, fn] of STEPS) await step(name, fn)

const profile = join(homedir(), '.zshrc')
const block = profileBlock({ repoRoot: FOUNDATION_ROOT, pluginDirsEnv: rt.pluginDirsEnv, noRecall: loadConfig(null).config.guard.noRecall })
const current = existsSync(profile) ? readFileSync(profile, 'utf8') : ''
const next = applyProfileBlock(current, block)
const action = profileAction({ changed: next !== current, tty: Boolean(process.stdin.isTTY), yes: args.has('--yes'), noProfile: args.has('--no-profile') })
const applyIt = () => {
  writeFileSync(profile, next)
  console.log(`Added to ${profile}. Open a new terminal (or run: source ~/.zshrc) so yt and the skills load.`)
}
if (action === 'unchanged') {
  console.log(`- shell profile ... already set in ${profile}`)
} else if (action === 'skip') {
  console.log(`- shell profile ... skipped. Add this to ${profile} yourself:\n\n${block}`)
} else {
  console.log(`\nThis block goes into ${profile}:\n\n${block}`)
  if (action === 'apply') applyIt()
  else if (action === 'ask' && (await askYes('Add it?'))) applyIt()
  else if (action === 'no-terminal') console.log('Not added: there is no terminal to ask in. Run ./install --yes to add it, or run ./install in a terminal.')
  else console.log('Not added. Add it yourself when ready.')
}

const doctor = join(FOUNDATION_ROOT, 'tools', 'doctor', 'doctor.mjs')
if (existsSync(doctor)) {
  console.log('\nyt doctor:')
  const r = spawnSync(process.execPath, [doctor], { stdio: 'inherit' })
  process.exit(r.status ?? 1)
}

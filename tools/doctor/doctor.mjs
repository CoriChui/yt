#!/usr/bin/env node
// yt doctor: checks the machine, the foundation and (inside a video folder) the
// video's config. One line per check; exit 1 if anything fails.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { FOUNDATION_ROOT, rtPaths, runtimeName } from '../core/lib/foundation.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { checkAccessibility, checkBannedWord, checkBinaries, checkConfig, checkGenerated, checkNode, checkParentInstructions, checkPluginEnv, checkResolve, checkShellYt } from './lib/checks.mjs'

function which(bin) {
  try { return execFileSync('/usr/bin/which', [bin], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null } catch { return null }
}

function resolveVersion() {
  try {
    return execFileSync('defaults', ['read', '/Applications/DaVinci Resolve.app/Contents/Info.plist', 'CFBundleShortVersionString'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch { return null }
}

function gitGrep(dir) {
  try {
    return execFileSync('git', ['grep', '-i', '-n', '-I', '--untracked', runtimeName()], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch { return '' }
}

const rt = rtPaths()
let root = null
let rootError = null
try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { rootError = e.message }
const { config, errors } = loadConfig(root)

const checks = [
  checkNode(process.versions.node),
  ...checkBinaries(config.doctor.binaries, which),
  checkPluginEnv(process.env, rt.pluginDirsEnv, FOUNDATION_ROOT),
  ...checkGenerated(FOUNDATION_ROOT, rt.manifestDirName, existsSync),
  checkResolve(resolveVersion(), config.resolve.maxTestedMajor),
  checkAccessibility(() => execFileSync('osascript', ['-e', 'tell application "System Events" to get UI elements enabled'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })),
  checkShellYt(() => execFileSync('zsh', ['-ic', 'whence -v yt'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }), join(FOUNDATION_ROOT, 'bin', 'yt')),
  checkBannedWord(root ? [FOUNDATION_ROOT, root] : [FOUNDATION_ROOT], gitGrep),
]
if (rootError) checks.push({ name: 'video folder', level: 'fail', detail: rootError, fix: 'unset YT_PROJECT or point it at a folder with video.json' })
if (root) checks.push(checkConfig(errors), checkParentInstructions(root, rt.instructionsFileName, existsSync))

const mark = { ok: 'ok  ', warn: 'warn', fail: 'FAIL' }
for (const c of checks) console.log(`${mark[c.level]} ${c.name}: ${c.detail}${c.fix && c.level !== 'ok' ? `\n       fix: ${c.fix}` : ''}`)
console.log(root ? `video folder: ${root}` : 'not inside a video folder')
process.exit(checks.some(c => c.level === 'fail') ? 1 : 0)

#!/usr/bin/env node
// yt doctor: checks the machine, the foundation and (inside a video folder) the
// video's config. One line per check; exit 1 if anything fails.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOUNDATION_ROOT, rtPaths, runtimeName } from '../core/lib/foundation.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { checkAccessibility, checkBannedWord, checkBinaries, checkPython, checkConfig, checkGenerated, checkNode, checkParentInstructions, checkPluginEnv, checkResolve, checkHookProbe, checkShellYt, trackedNameHits, checkFfmpegFeatures, checkDtd, checkRemotion, checkObs, checkObsKeychain, checkObsReach, checkScreenRecording, checkNoRecall, checkWhisperModel, checkAnalytics, checkDraftVoice, checkSfxLibrary } from './lib/checks.mjs'
import { sfxDir, sfxSources } from '../audio/lib/sfx.mjs'
import { reach } from '../obs/lib/reach.mjs'
import { createHash } from 'node:crypto'
import { expandHome } from '../core/lib/project.mjs'

function which(bin) {
  try { return execFileSync('/usr/bin/which', [bin], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null } catch { return null }
}

function pythonVersion() {
  try { return execFileSync('python3', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } catch { return null }
}

function resolveVersion() {
  try {
    return execFileSync('defaults', ['read', '/Applications/DaVinci Resolve.app/Contents/Info.plist', 'CFBundleShortVersionString'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch { return null }
}

function obsVersion() {
  try {
    return execFileSync('defaults', ['read', '/Applications/OBS.app/Contents/Info.plist', 'CFBundleShortVersionString'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch { return null }
}

// looks the entry up without -w, so the password itself is never read
function keychainHas({ service, account }) {
  try { execFileSync('security', ['find-generic-password', '-s', service, '-a', account], { stdio: 'ignore' }); return true } catch { return false }
}

function gitGrep(dir) {
  try {
    let out = ''
    try { out = execFileSync('git', ['grep', '-i', '-n', '-I', '--untracked', runtimeName()], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { /* no match */ }
    const names = execFileSync('git', ['ls-files'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
    return out + trackedNameHits(names).map(l => `${l}\n`).join('')
  } catch { return '' }
}

// The scout's analytics state, read only: { analytics_status, reach_job_id }, or null without a database.
function scoutState(db) {
  if (!existsSync(db)) return null
  try {
    const out = execFileSync('sqlite3', ['-cmd', 'PRAGMA query_only=ON', '-json', db, "select key, value from health_state where key in ('analytics_status', 'reach_job_id')"], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const rows = out.trim() ? JSON.parse(out) : []
    return Object.fromEntries(['analytics_status', 'reach_job_id'].map(k => [k, rows.find(r => r.key === k)?.value ?? null]))
  } catch { return null }
}

// Runs the pre-bash command from hooks.json the way the runtime would.
function probeHook() {
  const wiring = JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'hooks', 'hooks.json'), 'utf8'))
  const command = wiring.hooks.PreToolUse.find(h => h.matcher === 'Bash').hooks[0].command
  const dir = mkdtempSync(join(tmpdir(), 'yt-probe-'))
  try {
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'probe', title: 'Probe', pitch: { id: 'probe0' }, paths: { output: join(dir, 'out') } }))
    const input = JSON.stringify({ cwd: dir, tool_input: { command: 'rm raw/probe.mp4' } })
    return execFileSync('/bin/sh', ['-c', command], { cwd: dir, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 10000 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const rt = rtPaths()
let root = null
let rootError = null
try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { rootError = e.message }
const { config, errors } = loadConfig(root)

const checks = [
  checkNode(process.versions.node),
  ...checkBinaries(config.doctor.binaries, which),
  checkPython(pythonVersion()),
  checkPluginEnv(process.env, rt.pluginDirsEnv, FOUNDATION_ROOT),
  ...checkGenerated(FOUNDATION_ROOT, rt.manifestDirName, existsSync),
  checkHookProbe(probeHook),
  checkFfmpegFeatures(kind => execFileSync('ffmpeg', ['-hide_banner', `-${kind}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })),
  checkWhisperModel(expandHome(config.audio.model), existsSync),
  checkSfxLibrary(config, { exists: existsSync, sourcesText: existsSync(sfxSources(config)) ? readFileSync(sfxSources(config), 'utf8') : '', cueFiles: existsSync(sfxDir(config)) ? readdirSync(sfxDir(config)) : [] }),
  checkAnalytics(scoutState(join(config.scout.root, config.scout.db))),
  checkDtd({ ...config.fcpxml.dtd, file: expandHome(config.fcpxml.dtd.file) }, file => (existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : null)),
  checkRemotion(JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'tools/motion/package.json'), 'utf8')).dependencies.remotion, (() => { try { return JSON.parse(readFileSync(join(FOUNDATION_ROOT, 'tools/motion/node_modules/remotion/package.json'), 'utf8')).version } catch { return null } })()),
  checkResolve(resolveVersion(), config.resolve.maxTestedMajor, config.resolve.pinnedVersion ?? null),
  checkObs(obsVersion()),
  checkObsKeychain(config.obs.keychain, keychainHas),
  checkObsReach(await reach(config.obs.url)),
  checkScreenRecording(() => execFileSync('osascript', ['-l', 'JavaScript', '-e', "ObjC.import('CoreGraphics'); $.CGPreflightScreenCaptureAccess()"], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 })),
  checkAccessibility(() => execFileSync('osascript', ['-e', 'tell application "System Events" to get UI elements enabled'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })),
  checkNoRecall(() => execFileSync('zsh', ['-ic', 'print -l -- $zshaddhistory_functions'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 })),
  checkShellYt(() => execFileSync('zsh', ['-ic', 'whence -v yt'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }), join(FOUNDATION_ROOT, 'bin', 'yt')),
  checkBannedWord(root ? [FOUNDATION_ROOT, root] : [FOUNDATION_ROOT], gitGrep),
]
// opt-in: it imports a fixture into Resolve, so it only runs when the owner asks (never in npm test)
if (process.argv.includes('--resolve-smoke')) {
  const { runSmoke } = await import('./lib/resolve-smoke.mjs')
  const { installMenuScript } = await import('../roughcut/lib/resolve-task.mjs')
  checks.push(await runSmoke(config, { cacheDir: expandHome(config.paths.cacheDir), install: installMenuScript }))
}
if (rootError) checks.push({ name: 'video folder', level: 'fail', detail: rootError, fix: 'unset YT_PROJECT or point it at a folder with video.json' })
// the git repo the video folder sits in, if any: its own instructions file only warns (a video kept inside its project)
const repoOf = (dir) => { try { return execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null } catch { return null } }
if (root) {
  const real = realpathSync(root)
  checks.push(checkConfig(errors), checkDraftVoice(config, root), checkParentInstructions(real, rt.instructionsFileName, existsSync, repoOf(real)))
}

const mark = { ok: 'ok  ', warn: 'warn', fail: 'FAIL' }
for (const c of checks) console.log(`${mark[c.level]} ${c.name}: ${c.detail}${c.fix && c.level !== 'ok' ? `\n       fix: ${c.fix}` : ''}`)
console.log(root ? `video folder: ${root}` : 'not inside a video folder')
process.exit(checks.some(c => c.level === 'fail') ? 1 : 0)

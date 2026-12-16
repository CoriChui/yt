#!/usr/bin/env node
// yt doctor: checks the machine, the foundation and (inside a video folder) the
// video's config. One line per check; exit 1 if anything fails.
// yt doctor --fix-gitignore: appends the template gitignore lines the video folder's .gitignore lacks.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { FOUNDATION_ROOT, rtPaths, userSettingsPath } from '../core/lib/foundation.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { channelChecks, envSecretCheck } from './lib/channel-checks.mjs'
import { checkStrayOut } from '../core/lib/output-guard.mjs'
import { checkChannelRulesImport, checkChannelVoiceImport, checkAccessibility, checkBannedWord, checkBinaries, checkPython, checkConfig, checkGenerated, checkNode, checkParentInstructions, checkPluginEnv, checkResolve, checkResolveScript, checkHookProbe, checkShellYt, checkFfmpegFeatures, checkDtd, checkObs, checkObsKeychain, checkObsReach, checkScreenRecording, SCREEN_RECORDING_PROBE, checkNoRecall, checkWhisperModel, checkRife, checkAnalytics, scoutState, checkDraftVoice, checkDraftSpeech, checkSfxLibrary, checkMusicLibrary, checkHyperframes, checkMotionLibrary, checkHfTelemetry, checkGitignore, appendGitignore, checkListener, checkMicPermission, checkGuideVoice, checkShapeVoice, checkMotionTrack, checkBugQueue, checkCapture, checkFlow, checkPace, checkPreviewFresh, checkVideoRules, checkShotRequirements, checkParakeet, checkYtdlp, checkRefsKeys, checkFaceHelper } from './lib/checks.mjs'
import { previewStateOf } from '../roughcut/lib/preview-fresh.mjs'
import { mapMessage, mapStatus } from '../shotreq/lib/map.mjs'
import { loadVideoRules } from '../rules/lib/video-rules.mjs'
import { canShape, shapePythons } from '../audio/lib/shape.mjs'
import { outwardTextHits } from './lib/outward.mjs'
import { sfxDir, sfxSources } from '../audio/lib/sfx.mjs'
import { musicLibrary, musicSources } from '../audio/lib/music-library.mjs'
import { probePaths } from '../roughcut/lib/probe-music.mjs'
import { installedScriptState } from '../roughcut/lib/resolve-task.mjs'
import { reach } from '../obs/lib/reach.mjs'
import { checkEngine, hfConfigFile } from '../motion/lib/hf.mjs'
import { pinProblems, rifeBin } from '../rife/lib/run.mjs'
import { TRACK_PYTHON } from '../motion/lib/track.mjs'
import { SCREEN_TAG, libraryDir, loadCatalog, loadRecipes } from '../motion/lib/library/catalog.mjs'
import { createHash } from 'node:crypto'
import { expandHome } from '../core/lib/project.mjs'
import { listenBinary, listenState, micStatus } from '../voice/lib/listener.mjs'
import { spawnSync } from 'node:child_process'
import { openSummary, queueDir } from '../bug/lib/queue.mjs'
import { faceBinary } from '../refs/lib/image.mjs'

function which(bin) {
  try { return execFileSync('/usr/bin/which', [bin], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null } catch { return null }
}

function ytdlpVersion() {
  try { return execFileSync('yt-dlp', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 }).trim() } catch { return null }
}

function ytdlpPath() {
  try { return realpathSync(which('yt-dlp')) } catch { return null }
}

const parakeetModel = () => {
  const hub = join(homedir(), '.cache', 'huggingface', 'hub')
  try { return readdirSync(hub).some(d => d.startsWith('models--mlx-community--parakeet')) } catch { return false }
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
  try { execFileSync('security', ['find-generic-password', '-s', service, ...(account ? ['-a', account] : [])], { stdio: 'ignore' }); return true } catch { return false }
}

// gitignored files (scraped research in hook/outliers/) are not searched: see lib/outward.mjs
const gitGrep = (dir) => outwardTextHits(dir).map(l => `${l}\n`).join('')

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

const readJsonOrNull = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }

// What the music check needs, read here so the check itself stays offline: the manifest records, the ready/ listing, the
// music SOURCES.md, and the Resolve version a usable keyframe probe passed on (yt cut probe-music --measure).
function musicInputs(config) {
  const lib = musicLibrary(config)
  const ready = join(lib, 'ready')
  const records = readJsonOrNull(join(lib, 'inbox', 'manifest.json'))
  const probe = readJsonOrNull(probePaths(config).result)
  return {
    exists: existsSync,
    sourcesText: existsSync(musicSources(config)) ? readFileSync(musicSources(config), 'utf8') : '',
    readyFiles: existsSync(ready) ? readdirSync(ready) : [],
    records: Array.isArray(records) ? records : [],
    resolveVersion: resolveVersion(),
    probeVersion: probe?.usable === true ? probe.resolveVersion ?? null : null,
  }
}

const rt = rtPaths()
let root = null
let rootError = null
try { root = resolveProjectRoot({ cwd: process.cwd(), env: process.env }) } catch (e) { rootError = e.message }
// lenient: the doctor reports a broken video.json as a failed check and goes on with the defaults
const { config, errors } = loadConfig(root, { lenient: true })
const TEMPLATE_GITIGNORE = join(FOUNDATION_ROOT, 'templates', 'project', 'gitignore')
const readOrNull = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null)

// the fix only: it appends, prints what it added, and runs no other check
if (process.argv.includes('--fix-gitignore')) {
  if (!root) {
    console.log(rootError ?? 'not inside a video folder: run it from one')
    process.exit(1)
  }
  const file = join(root, '.gitignore')
  const { text, added } = appendGitignore(readFileSync(TEMPLATE_GITIGNORE, 'utf8'), readOrNull(file))
  if (!added.length) console.log(`${file}: nothing to add, it has every template line`)
  else {
    writeFileSync(file, text)
    console.log(`added to ${file}:\n${added.map(l => `  ${l}`).join('\n')}`)
  }
  process.exit(0)
}

// the motion library's files: schema, ids, text rules (tools/motion/lib/library/catalog.mjs)
function motionLibraryCheck() {
  const dir = libraryDir()
  const cat = loadCatalog(dir)
  const rec = loadRecipes(dir, new Set(cat.components.map(c => c.id)))
  return checkMotionLibrary([...cat.problems, ...rec.problems], { components: cat.components.length, recipes: rec.recipes.length, screen: cat.components.filter(c => c.tags.includes(SCREEN_TAG)).length })
}

// open bug reports: an unreadable queue folder counts as none, the doctor never fails on it
function bugState() {
  try { return openSummary(queueDir()) } catch { return { open: 0, oldest: null } }
}

function readUserSettings() {
  try { return readFileSync(userSettingsPath(homedir()), 'utf8') } catch { return null }
}

const checks = [
  checkNode(process.versions.node),
  ...checkBinaries(config.doctor.binaries, which),
  checkPython(pythonVersion()),
  checkParakeet((cmd, args) => spawnSync(cmd, args, { stdio: 'ignore', timeout: 20000 }).status, parakeetModel),
  checkYtdlp(ytdlpVersion, ytdlpPath),
  ...checkRefsKeys(keychainHas),
  checkFaceHelper(() => faceBinary()),
  checkPluginEnv(process.env, rt.pluginDirsEnv, FOUNDATION_ROOT, readUserSettings()),
  ...checkGenerated(FOUNDATION_ROOT, rt.manifestDirName, existsSync),
  checkHookProbe(probeHook),
  checkFfmpegFeatures(kind => execFileSync('ffmpeg', ['-hide_banner', `-${kind}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })),
  checkWhisperModel(expandHome(config.audio.model), existsSync),
  checkRife(pinProblems(), rifeBin().bin),
  checkSfxLibrary(config, { exists: existsSync, sourcesText: existsSync(sfxSources(config)) ? readFileSync(sfxSources(config), 'utf8') : '', cueFiles: existsSync(sfxDir(config)) ? readdirSync(sfxDir(config)) : [] }),
  checkMusicLibrary(config, musicInputs(config)),
  checkAnalytics(scoutState(config), config.channel?.id),
  ...channelChecks(config.youtube, { only: root ? config.channel?.id : undefined }),
  envSecretCheck(),
  checkListener({ state: listenState(listenBinary(config)), swiftc: which('swiftc'), bin: listenBinary(config), darwin: process.platform === 'darwin' }),
  checkMicPermission(listenState(listenBinary(config)) === 'missing' ? null : micStatus(listenBinary(config))),
  checkGuideVoice(expandHome(config.voice.booth.guidePython), { exists: existsSync, canImport: py => spawnSync(py, ['-I', '-c', 'import mlx_audio'], { stdio: 'ignore', timeout: 20000 }).status === 0 }),
  checkShapeVoice(shapePythons(config), { canImport: canShape }),
  checkMotionTrack(TRACK_PYTHON(), { exists: existsSync, canImport: py => spawnSync(py, ['-I', '-c', 'import cv2; cv2.TrackerCSRT_create'], { stdio: 'ignore', timeout: 20000 }).status === 0 }),
  checkDtd({ ...config.fcpxml.dtd, file: expandHome(config.fcpxml.dtd.file) }, file => (existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : null)),
  checkHyperframes(checkEngine()),
  motionLibraryCheck(),
  checkHfTelemetry(hfConfigFile(), readOrNull),
  checkResolve(resolveVersion(), config.resolve.maxTestedMajor, config.resolve.pinnedVersion ?? null),
  ...(resolveVersion() ? [checkResolveScript(installedScriptState(config))] : []),
  checkObs(obsVersion()),
  checkObsKeychain(config.obs.keychain, keychainHas),
  checkObsReach(await reach(config.obs.url)),
  checkScreenRecording(() => execFileSync('osascript', SCREEN_RECORDING_PROBE, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 })),
  checkAccessibility(() => execFileSync('osascript', ['-e', 'tell application "System Events" to get UI elements enabled'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })),
  checkNoRecall(() => execFileSync('zsh', ['-ic', 'print -l -- $zshaddhistory_functions'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 })),
  checkShellYt(() => execFileSync('zsh', ['-ic', 'whence -v yt'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }), join(FOUNDATION_ROOT, 'bin', 'yt')),
  checkBugQueue({ ...bugState(), inVideo: Boolean(root) }),
  checkBannedWord(root ? [FOUNDATION_ROOT, root] : [FOUNDATION_ROOT], gitGrep, root ? 'the video folder is searched for the instructions file name only, since the vendor name is fine there' : null),
]
// opt-in: it imports a fixture into Resolve, so it only runs when the owner asks (never in npm test)
if (process.argv.includes('--resolve-smoke')) {
  const { runSmoke } = await import('./lib/resolve-smoke.mjs')
  const { installMenuScript } = await import('../roughcut/lib/resolve-task.mjs')
  checks.push(...await runSmoke(config, { install: installMenuScript }))
}
if (rootError) checks.push({ name: 'video folder', level: 'fail', detail: rootError, fix: 'unset YT_PROJECT or point it at a folder with video.json' })
// the git repo the video folder sits in, if any: its own instructions file only warns (a video kept inside its project)
const repoOf = (dir) => { try { return execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null } catch { return null } }
// a linked worktree's main checkout: the folder that holds the shared .git, or null when dir is the main checkout
const mainOf = (dir) => { try { const common = execFileSync('git', ['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); const main = common.endsWith('/.git') ? dirname(common) : null; return main && main !== repoOf(dir) ? realpathSync(main) : null } catch { return null } }
if (root) {
  const real = realpathSync(root)
  checks.push(checkConfig(errors), checkChannelRulesImport(config.channel?.id, readOrNull(join(root, rt.instructionsFileName))), checkChannelVoiceImport(config.channel?.id, readOrNull(join(root, rt.instructionsFileName))), checkDraftVoice(config, root), checkDraftSpeech(config), checkParentInstructions(real, rt.instructionsFileName, existsSync, repoOf(real), mainOf(real)), checkGitignore(readFileSync(TEMPLATE_GITIGNORE, 'utf8'), readOrNull(join(root, '.gitignore'))), checkCapture(config, root, { hooksText: readOrNull(join(FOUNDATION_ROOT, 'hooks', 'hooks.json')) }), checkFlow(config, { hooksText: readOrNull(join(FOUNDATION_ROOT, 'hooks', 'hooks.json')) }), checkPace(config), checkPreviewFresh(previewStateOf(root, config)), checkStrayOut(config, root), checkVideoRules(loadVideoRules(root)), (() => { const st = mapStatus(root); return checkShotRequirements(st, mapMessage(st)) })())
}

const mark = { ok: 'ok  ', warn: 'warn', fail: 'FAIL' }
for (const c of checks) console.log(`${mark[c.level]} ${c.name}: ${c.detail}${c.fix && c.level !== 'ok' ? `\n       fix: ${c.fix}` : ''}`)
console.log(root ? `video folder: ${root}` : 'not inside a video folder')
process.exit(checks.some(c => c.level === 'fail') ? 1 : 0)

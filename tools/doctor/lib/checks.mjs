// The checks behind yt doctor. Each returns { name, level, detail, fix? } where
// level is 'ok', 'warn' or 'fail'. All inputs are injected so tests stay offline.
import { TRACK_FIX } from '../../motion/lib/track.mjs';
import { PREVIEW_FIX, hhmm } from '../../roughcut/lib/preview-fresh.mjs'
import { resolvePace } from '../../core/lib/pace.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { captureSettings } from '../../capture/lib/settings.mjs'
import { DEFAULT_CHANNEL, scoutDataFor } from '../../core/lib/channel.mjs'
import { draftVoiceProblems } from '../../core/lib/draft-voice.mjs'
import { hasRulesImport, hasVoiceImport } from '../../channel/lib/link.mjs'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord } from '../../core/lib/text-rules.mjs'
import { parseSources } from '../../audio/sfx.mjs'
import { sfxDir, sfxLibrary } from '../../audio/lib/sfx.mjs'
import { musicLibrary, musicSettings } from '../../audio/lib/music-library.mjs'

const ok = (name, detail) => ({ name, level: 'ok', detail })
const warn = (name, detail, fix) => ({ name, level: 'warn', detail, fix })
const fail = (name, detail, fix) => ({ name, level: 'fail', detail, fix })

// The preview on disk against the cut list now: a warning naming its build time when it is older than the cut. p is previewState().
export function checkPreviewFresh(p) {
  if (!p || p.state === 'none') return ok('preview', 'no preview built yet')
  if (p.state === 'fresh') return ok('preview', `${p.file} is from the current cut`)
  return warn('preview', `${p.file} was built ${hhmm(p.builtAt)} from an older cut; QA and frame checks must not read it`, PREVIEW_FIX)
}

const BREW = { 'whisper-cli': 'whisper-cpp', ffprobe: 'ffmpeg' }

export function checkNode(version) {
  const [major, minor] = version.split('.').map(Number)
  if (major > 22 || (major === 22 && minor >= 12)) return ok('node', version)
  return fail('node', `${version} is too old`, 'install Node 22.12 or newer')
}

// version is the output of python3 --version ("Python 3.12.4"), or null when python3 is missing.
export function checkPython(version) {
  const fix = 'brew install python@3.12'
  if (!version) return fail('python3', 'not on PATH', fix)
  const m = /(\d+)\.(\d+)(?:\.\d+)?/.exec(version)
  if (!m) return fail('python3', `could not read the version from "${version.trim()}"`, fix)
  const [major, minor] = [Number(m[1]), Number(m[2])]
  if (major > 3 || (major === 3 && minor >= 11)) return ok('python3', `${m[0]}`)
  return fail('python3', `${m[0]} is too old (the meme scripts need 3.11 or newer)`, fix)
}

export function checkBinaries(list, which) {
  return list.map(b => {
    const at = which(b)
    return at ? ok(b, at) : fail(b, 'not on PATH', `brew install ${BREW[b] ?? b}`)
  })
}

// Skills load from the user settings entries (marketplace key yt-foundation) or, in older shells, the plugin-dir variable.
export function checkPluginEnv(env, varName, repoRoot, settingsText = null) {
  const fix = 'run ./install (it adds the plugin to the user settings), then start a new session'
  let setPath = null
  let enabled = false
  let bad = false
  if (settingsText != null) {
    try {
      const o = JSON.parse(settingsText)
      setPath = o?.extraKnownMarketplaces?.['yt-foundation']?.source?.path ?? null
      enabled = o?.enabledPlugins?.['yt@yt-foundation'] === true
    } catch { bad = true }
  }
  if (bad) return fail('skills loaded', 'the user settings file is not valid JSON', 'fix the file by hand, then run ./install')
  if (setPath && setPath !== repoRoot) return fail('skills loaded', `the user settings load the plugin from ${setPath}, not ${repoRoot}`, fix)
  if (setPath === repoRoot && !enabled) return fail('skills loaded', 'the user settings list the foundation but yt@yt-foundation is not enabled', fix)
  if (setPath === repoRoot) return ok('skills loaded', 'the foundation is in the user settings')
  const dirs = (env[varName] ?? '').split(':').filter(Boolean)
  if (dirs.includes(repoRoot)) return warn('skills loaded', 'loaded only through the plugin-dir variable; a terminal without the shell profile gets no skills', fix)
  return fail('skills loaded', env[varName] ? `the plugin-dir variable is set but does not include ${repoRoot}, and the user settings do not load the plugin` : 'the plugin is in neither the user settings nor the plugin-dir variable', fix)
}

export function checkGenerated(repoRoot, manifestDirName, exists) {
  return [
    [join(repoRoot, manifestDirName, 'plugin.json'), 'plugin manifest'],
    [join(repoRoot, manifestDirName, 'marketplace.json'), 'plugin marketplace file'],
    [join(repoRoot, 'hooks', 'hooks.json'), 'hook wiring'],
  ].map(([p, name]) => (exists(p) ? ok(name, p) : fail(name, `${p} is missing`, 'run ./install')))
}

export function checkResolve(version, maxTestedMajor, pinned = null) {
  if (!version) return warn('resolve', 'DaVinci Resolve not found in /Applications', 'install the free edition 20.x; builds still write the timeline file')
  if (pinned && version !== pinned && !version.startsWith(pinned + '.')) return warn('resolve', `${version} is not the pinned ${pinned} (resolve.pinnedVersion)`, `go back to ${pinned}, or run yt doctor --resolve-smoke on ${version} and update the pin`)
  const major = Number(version.split('.')[0])
  if (major > maxTestedMajor) return warn('resolve', `${version}: menu import untested on ${major}.x; manual import is the fallback`, `stay on ${maxTestedMajor}.x until the import is tested`)
  return ok('resolve', version)
}

// The menu script Resolve runs (yt cut install-resolve) against the foundation's yt_import.lua, by hash with the
// hand-off path put back (installedScriptState). An old copy misses newer import fixes; Resolve reads it at start.
export function checkResolveScript({ state, file }) {
  const fix = 'run yt cut install-resolve, then restart Resolve once'
  if (state === 'current') return ok('resolve script', `${file} matches the foundation's copy`)
  if (state === 'old') return warn('resolve script', `${file} differs from the foundation's copy (installed from an older foundation)`, fix)
  return warn('resolve script', `no import script at ${file}, so yt build --resolve cannot click it`, fix)
}

export function checkAccessibility(run) {
  try {
    if (String(run()).trim() === 'true') return ok('accessibility', 'the terminal may click menus')
    throw new Error('UI scripting is off')
  } catch {
    return warn('accessibility', 'the terminal may not click menus, so the Resolve import falls back to manual', 'System Settings > Privacy & Security > Accessibility: allow your terminal app')
  }
}

// run() returns what an interactive zsh says for `whence -v yt`. An alias wins
// over PATH (the oh-my-zsh yarn plugin maps yt to yarn test).
export function checkShellYt(run, ytPath) {
  const fix = 'run ./install and say yes to the shell profile block (it removes the alias), then open a new terminal'
  let said
  try { said = String(run()).trim() } catch { return warn('yt in your shell', 'could not ask zsh what yt is', fix) }
  if (said === `yt is ${ytPath}`) return ok('yt in your shell', ytPath)
  return warn('yt in your shell', `${said}, not ${ytPath}`, fix)
}

export function findParentInstructionFiles(dir, name, exists) {
  const found = []
  let d = dirname(dir)
  for (;;) {
    if (exists(join(d, name))) found.push(join(d, name))
    const up = dirname(d)
    if (up === d) return found
    d = up
  }
}

// repoRoot: the git repo the video folder sits in, or null. A video kept inside a project's own repo (a release
// video next to its game) reads that repo's file on purpose, so that one only warns; a file above the repo fails.
// mainCheckout: when dir is a linked git worktree, the main checkout of the same repo, or null. A worktree nested
// inside its own video folder finds the video's own file there; that is the same file, so it is not a parent.
export function checkParentInstructions(dir, name, exists, repoRoot = null, mainCheckout = null) {
  const own = (f) => mainCheckout && mainCheckout !== dir && dirname(f) === mainCheckout
  const all = findParentInstructionFiles(dir, name, exists)
  const found = all.filter((f) => !own(f))
  if (!found.length) return ok('parent instructions', all.length ? `only this video's own file, from its main checkout ${mainCheckout}` : 'none above this folder')
  const inRepo = (f) => repoRoot && repoRoot !== dir && (dirname(f) === repoRoot || dirname(f).startsWith(repoRoot + sep))
  const outside = found.filter((f) => !inRepo(f))
  if (outside.length) return fail('parent instructions', `found above this video folder: ${outside.join(', ')}`, 'move or remove it; it changes what every session here reads')
  return warn('parent instructions', `the same repo's file loads here too: ${found.join(', ')}`, 'fine for a video kept inside its project; check its rules agree with the video rules')
}

export function checkChannelRulesImport(id, instructionsText) {
  if (!id) return warn('channel-rules-import', 'no channel resolved for this video', 'fix video.json (see the video.json check)')
  const rel = `channels/${id}/rules.md`
  if (instructionsText == null) return warn('channel-rules-import', 'the video folder has no instructions file', `yt channel link --apply <this folder> after it exists, so it imports ${rel}`)
  if (hasRulesImport(instructionsText, id)) return ok('channel-rules-import', `imports ${rel}`)
  return warn('channel-rules-import', `the instructions file does not import ${rel}`, 'run: yt channel link <this folder> to see the plan, then add --apply')
}

// A channel with a voice.md (its speech format) must have it imported by the video's instructions file.
export function checkChannelVoiceImport(id, instructionsText, { exists = existsSync, foundationRoot = FOUNDATION_ROOT } = {}) {
  if (!id) return warn('channel-voice-import', 'no channel resolved for this video', 'fix video.json (see the video.json check)')
  const rel = `channels/${id}/voice.md`
  if (!exists(join(foundationRoot, rel))) return ok('channel-voice-import', `the ${id} channel has no voice.md, nothing to import`)
  if (instructionsText == null) return warn('channel-voice-import', 'the video folder has no instructions file', `yt channel link --apply <this folder> after it exists, so it imports ${rel}`)
  if (hasVoiceImport(instructionsText, id)) return ok('channel-voice-import', `imports ${rel}`)
  return warn('channel-voice-import', `the instructions file does not import ${rel}`, 'run: yt channel link <this folder> to see the plan, then add --apply')
}

// note: one line on what the video folder's search leaves out (printed whatever the result)
export function checkBannedWord(repoDirs, gitGrep, note = null) {
  const tail = note ? `; ${note}` : ''
  const hits = repoDirs.flatMap(dir => gitGrep(dir).split('\n').filter(Boolean).map(l => `${dir}: ${l.split(':').slice(0, 2).join(':')}`))
  if (!hits.length) return ok('outward text', (note ? 'the runtime name appears nowhere tracked in the foundation' : 'the runtime name appears nowhere tracked') + tail)
  const more = hits.length > 5 ? ` (+${hits.length - 5} more)` : ''
  return fail('outward text', hits.slice(0, 5).join('; ') + more + tail, 'remove the word from those files before committing')
}

// problems: the strings from loadCatalog and loadRecipes (tools/motion/lib/library/catalog.mjs); counts: { components, recipes, screen? }.
export function checkMotionLibrary(problems, counts) {
  const screen = Number.isInteger(counts.screen) ? `, ${counts.screen} for screen recordings` : ''
  if (!problems.length) return ok('motion library', `${counts.components} components, ${counts.recipes} recipes${screen}, all valid`)
  const more = problems.length > 3 ? ` (+${problems.length - 3} more)` : ''
  return fail('motion library', problems.slice(0, 3).join('; ') + more, 'fix the files named in assets/motion-library/')
}

export function checkConfig(errors) {
  if (!errors.length) return ok('video.json', 'valid')
  return fail('video.json', errors.join('; '), 'fix video.json; tools use the defaults until then')
}

// Tracked file names (from git ls-files) that contain the runtime word, shaped
// like git grep lines so checkBannedWord can report them.
export function trackedNameHits(lsFiles, opts = {}) {
  return lsFiles.split('\n').filter(n => n && findBannedWord(n, opts).length).map(n => `${n}:0:(file name)`)
}

// run() feeds the hook command wired in hooks.json a delete in a probe video
// folder's raw/ and returns its output. Anything but a deny means the guards are off.
export function checkHookProbe(run) {
  const fix = 'run ./install again (it rewrites the hook wiring with the current node), then open a new session'
  let out
  try { out = String(run()) } catch (e) { return fail('guards work', `the wired hook command failed: ${e.message}`, fix) }
  try {
    if (JSON.parse(out).hookSpecificOutput?.permissionDecision === 'deny') return ok('guards work', 'the wired hook denied a delete in raw/')
  } catch { /* not JSON */ }
  return fail('guards work', `the wired hook did not deny a delete in raw/ (it printed ${out.trim() ? JSON.stringify(out.trim().slice(0, 80)) : 'nothing'})`, fix)
}

// ffmpeg features the timeline needs: libass for the captions overlay, freetype for slates, and
// the ProRes 4444 encoder for a caption track with transparency. run('filters'|'encoders') -> text.
export function checkFfmpegFeatures(run) {
  let filters, encoders
  try { filters = run('filters'); encoders = run('encoders') } catch (e) { return fail('ffmpeg features', `could not ask ffmpeg: ${e.message}`, 'brew install ffmpeg') }
  const has = (text, name) => new RegExp(`\\s${name}\\s`).test(` ${text} `)
  const missing = [...['subtitles', 'drawtext'].filter(f => !has(filters, f)), ...(has(encoders, 'prores_ks') ? [] : ['prores_ks'])]
  if (!missing.length) return ok('ffmpeg features', 'subtitles, drawtext, prores_ks')
  return fail('ffmpeg features', `missing: ${missing.join(', ')}`, 'install an ffmpeg built with libass and freetype (brew install ffmpeg)')
}

// The pinned FCPXML DTD in the cache. sha256Of(file) -> hex, or null when the file is missing.
export function checkDtd(dtd, sha256Of) {
  const got = sha256Of(dtd.file)
  if (got === null) return fail('FCPXML DTD', `missing at ${dtd.file}`, 'run ./install (it downloads the pinned DTD)')
  if (got !== dtd.sha256) return fail('FCPXML DTD', `${dtd.file} has the wrong checksum`, 'delete it and run ./install')
  return ok('FCPXML DTD', dtd.file)
}

// engine is checkEngine()'s answer: { ok, version, chrome, problems }. HyperFrames draws every shot, so a CLI that is missing, does not start or is off its pin is a failure. A missing Chrome is a warning: the first
// render fetches it.
export function checkHyperframes(engine) {
  if (!engine.ok) {
    const fixes = []
    if (engine.problems.some(p => /CLI/.test(p))) fixes.push('cd tools/motion && npm ci')
    if (engine.problems.some(p => /Chrome/.test(p))) fixes.push('the first yt motion render of a HyperFrames shot fetches it (a headless Chrome); or point HYPERFRAMES_BROWSER_PATH at an installed chrome-headless-shell')
    const cli = engine.problems.some(p => /CLI/.test(p))
    return (cli ? fail : warn)('hyperframes', engine.problems.join('; '), fixes.join('; '))
  }
  return ok('hyperframes', `${engine.version}, ${engine.chrome}`)
}

// The HyperFrames CLI sends usage data unless its config says no. Our renders set HYPERFRAMES_NO_TELEMETRY, a hand-run
// npx hyperframes does not. read(file) -> text, or null when the file is missing. Telemetry is on until the file says false.
export function checkHfTelemetry(file, read) {
  const fix = 'npx hyperframes telemetry disable (run inside tools/motion)'
  const text = read(file)
  if (text === null) return warn('hyperframes telemetry', `${file} is missing, so telemetry is on for a hand-run CLI`, fix)
  let cfg
  try { cfg = JSON.parse(text) } catch { return warn('hyperframes telemetry', `${file} is not valid JSON`, fix) }
  if (cfg?.telemetryEnabled === false) return ok('hyperframes telemetry', `off in ${file}`)
  return warn('hyperframes telemetry', `${file} does not have telemetryEnabled: false`, fix)
}

// OBS 30.2 is the first with chapter markers (Hybrid MP4), which yt marker needs.
export function checkObs(version) {
  if (!version) return warn('obs', 'OBS not found in /Applications', 'install OBS 30.2 or newer to record')
  const [major, minor] = version.split('.').map(Number)
  if (major > 30 || (major === 30 && minor >= 2)) return ok('obs', version)
  return fail('obs', `${version}: chapter markers need 30.2 or newer`, 'update OBS')
}

// exists(keychain) looks the entry up without reading its value.
export function checkObsKeychain(keychain, exists) {
  const entry = `service ${keychain.service}, account ${keychain.account}`
  if (exists(keychain)) return ok('OBS password', `in the Keychain (${entry})`)
  return warn('OBS password', `no Keychain entry (${entry}); recording needs it when the websocket has a password`, `security add-generic-password -s ${keychain.service} -a ${keychain.account} -w   (it asks for the password)`)
}

// r: what reach() said about the websocket.
export function checkObsReach(r) {
  if (r.ok) return ok('OBS websocket', 'reachable')
  return warn('OBS websocket', r.message, r.why === 'websocket-off' ? 'OBS > Tools > WebSocket Server Settings: enable it' : 'open OBS before recording')
}

// The watchdog compares screenshots of the recorded window, which needs Screen Recording permission.
// The JXA probe for the terminal's Screen Recording grant. JXA's CoreGraphics import does not expose
// CGPreflightScreenCaptureAccess, so the function must be bound first; without that the call throws and the
// check warned on a machine that had the grant.
export const SCREEN_RECORDING_PROBE = ['-l', 'JavaScript', '-e', "ObjC.import('CoreGraphics'); ObjC.bindFunction('CGPreflightScreenCaptureAccess', ['bool', []]); $.CGPreflightScreenCaptureAccess()"]

// run() -> 'true' | 'false' (CGPreflightScreenCaptureAccess for the terminal).
export function checkScreenRecording(run) {
  const fix = 'System Settings > Privacy & Security > Screen Recording: allow your terminal app'
  try {
    if (String(run()).trim() === 'true') return ok('screen recording', 'the terminal may take window screenshots')
  } catch { /* fall through */ }
  return warn('screen recording', 'the terminal may not take window screenshots, so the watchdog cannot see a stalled capture', fix)
}

// A temporary computer voice must never be what a final uses: voice.file must not be a draft voice file.
// Same test as the QA rule draft-voice-in-final. Returns the doctor shape plus { ok, message }.
export function checkDraftVoice(config, root) {
  const problems = draftVoiceProblems({ config, root })
  if (!problems.length) return { ...ok('draft voice', 'voice.file is not a draft voice'), ok: true, message: 'voice.file is not a draft voice' }
  const message = problems.join('; ')
  return { ...fail('draft voice', message, 'set voice.file in video.json to the recorded voice (a draft voice is for the storyboard draft only)'), ok: false, message }
}

// audio.music.draftSpeech makes the music duck under a hand-made draft voice's spans, not the recorded voice. A warning, never a
// failure: fine for drafts, wrong for a final. Gone once the recorded voice is timed.
export function checkDraftSpeech(config) {
  const f = musicSettings(config).draftSpeech
  if (!f) return ok('draft speech', 'audio.music.draftSpeech is not set')
  return warn('draft speech', `audio.music.draftSpeech is set (${f}): the music ducks under that file when no voice is timed, not under the recorded voice`, 'remove audio.music.draftSpeech from video.json once the recorded voice is timed (yt audio retime)')
}

// The video's pace (yt pace): a warning when the owner has not picked one, because the shot-length check then uses medium.
export function checkPace(config) {
  const p = resolvePace(config)
  if (p.set) return ok('pace', p.level)
  return warn('pace', `no pace is picked; the story check uses ${p.level}`, 'ask the owner at the storyboard stop (yt pace --pick <fast|medium|slow> --because "<why>"), then yt pace set <level> --words "<their words>"')
}

// The video's own rules (yt rules add-video): a broken file fails; manual rules are listed as not enforced, with their count,
// so a rule no check runs is never invisible. rules is { rules, problems } from loadVideoRules.
export function checkVideoRules({ rules, problems }) {
  if (problems.length) return fail('video rules', problems.join('; '), 'fix rules/video-rules.json (yt rules list-video shows what it reads)')
  if (!rules.length) return ok('video rules', 'none')
  const manual = rules.filter((r) => r.kind === 'manual')
  const run = rules.length - manual.length
  if (!manual.length) return ok('video rules', `${run} enforced by yt cut qa`)
  return warn('video rules', `${run} enforced by yt cut qa, ${manual.length} manual and not enforced (${manual.map((r) => r.id).join(', ')})`, 'turn a manual rule into a kind the checks can run (yt rules add-video ... --kind min-hold|ends-before-cut|no-overlap|max-count|side-colour), or leave it for the cold read')
}

// The capture switch (docs/how-to/capture-a-build.md). final: off, nothing to check. build: the tracked paths must be
// set and there, a static kind needs its build command, and the prompt hook must be wired (hooks.json from ./install)
// or no card ever opens. hooksText is hooks.json as text, or null when there is none.
export function checkCapture(config, root, { exists = existsSync, hooksText = null } = {}) {
  const s = captureSettings(config)
  if (s.mode === 'final') return ok('capture', 'off (capture: final)')
  const problems = []
  const fixes = []
  const paths = s.freeze.paths ?? []
  if (!paths.length) {
    problems.push('capture.freeze.paths is empty, so no card freezes a before or after')
    fixes.push('set capture.freeze.paths in video.json to what the build changes, or capture: "final" for a video with no build')
  }
  const missing = paths.filter((p) => !exists(isAbsolute(p) ? resolve(p) : resolve(root, p)))
  if (missing.length) {
    problems.push(`${missing.map((p) => `${p} is not there`).join(', ')}`)
    fixes.push('fix the path in capture.freeze.paths (relative paths start at the video folder)')
  }
  if (s.freeze.kind === 'static' && !s.freeze.build) {
    problems.push('the static kind but capture.freeze.build is not set, so yt replay build cannot build a replay')
    fixes.push('set capture.freeze.build, like "npx vite build {src} --outDir {out} --base ./"')
  }
  let wiredPrompt = false
  try { wiredPrompt = (JSON.parse(hooksText ?? 'null')?.hooks?.UserPromptSubmit ?? []).some((h) => (h.hooks ?? []).some((x) => /\bprompt\b/.test(x.command ?? ''))) } catch { /* broken: not wired */ }
  if (!wiredPrompt) {
    problems.push('the prompt hook is not wired, so no card opens')
    fixes.push('run ./install again (it writes the hook wiring), then open a new session')
  }
  if (problems.length) return warn('capture', `build: ${problems.join('; ')}`, fixes.join('; '))
  return ok('capture', `build: ${s.freeze.kind} freezes of ${paths.join(', ')}`)
}

// The flow (docs/how-to/follow-the-flow.md) needs its hooks. hooksText is hooks.json as text, or null when there is none.
export function checkFlow(config, { hooksText = null } = {}) {
  if (!config.flow) return ok('flow', 'off')
  let hooks = {}
  try { hooks = JSON.parse(hooksText ?? 'null')?.hooks ?? {} } catch { /* broken: nothing is wired */ }
  const wired = (event, word) => (hooks[event] ?? []).some((h) => (h.hooks ?? []).some((x) => String(x.command ?? '').endsWith(` ${word}`)))
  const need = [['SessionStart', 'session-start'], ['UserPromptSubmit', 'prompt'], ['PreToolUse', 'pre-agent'], ['SubagentStop', 'agent-stop'], ['Stop', 'stop']]
  const missing = need.filter(([event, word]) => !wired(event, word)).map(([, word]) => word)
  if (missing.length) return warn('flow', `on, and not wired: ${missing.join(', ')}`, 'run ./install again (it writes the hook wiring), then open a new session')
  return ok('flow', config.flow.drive ? 'on, and it sends a session on' : 'on')
}

// The up-arrow guard is live: run() lists an interactive zsh's zshaddhistory hooks.
export function checkNoRecall(run) {
  const fix = 'run ./install and say yes to the shell profile block, then open a new terminal'
  try {
    if (String(run()).split('\n').includes('_yt_no_recall')) return ok('no up-arrow recall', 'markers, picks and verdicts never come back with the up arrow')
  } catch { /* fall through */ }
  return warn('no up-arrow recall', 'the up arrow can bring back a marker, a pick or a verdict in your shell', fix)
}

// The whisper model yt audio transcribe reads (config audio.model). yt audio prints this same fix line.
export function checkWhisperModel(file, exists) {
  if (exists(file)) return ok('whisper model', file)
  const name = file.split('/').pop()
  return fail('whisper model', `missing at ${file}`, `mkdir -p ${dirname(file)} && curl -L -o ${file} https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${name}   (or set audio.model in video.json to a model file you have)`)
}

// RIFE frame interpolation for slowed footage (yt rife). problems: pinProblems() of tools/rife/lib/run.mjs.
// A warning, not a fail: without it yt build repeats frames on slowed beats as before.
export function checkRife(problems, bin) {
  if (!problems.length) return ok('rife', bin)
  return warn('rife', `slowed footage repeats frames: ${problems[0]}`, 'yt rife install')
}

// The scout's analytics state for the video's channel, read only: { analytics_status, reach_job_id }, or null without a
// database. The db is found by the scout's own data rule (scoutDataFor), so a migrated channel is read from its own folder.
export function scoutState(config, { exists = existsSync, run = execFileSync } = {}) {
  const db = scoutDataFor(config, { exists })?.dbPath
  if (!db) return null
  try {
    const out = run('sqlite3', ['-cmd', 'PRAGMA query_only=ON', '-json', db, "select key, value from health_state where key in ('analytics_status', 'reach_job_id')"], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const rows = out.trim() ? JSON.parse(out) : []
    return Object.fromEntries(['analytics_status', 'reach_job_id'].map(k => [k, rows.find(r => r.key === k)?.value ?? null]))
  } catch { return null }
}

// The channel's analytics, before the first upload: the reach reports reach back only 30 days from the day the
// report job was made, so the job has to exist first. state: the scout's analytics_status and reach_job_id,
// or null when there is no scout database.
export function checkAnalytics(state, channel = DEFAULT_CHANNEL) {
  const fix = `yt scout --channel ${channel} auth-youtube   (signs in to the channel and makes the reach report job)`
  if (!state) return warn('analytics', 'no scout database, so analytics is not connected', fix)
  if (state.analytics_status && state.analytics_status !== 'ok' && state.analytics_status !== 'not connected') return warn('analytics', `the last pull failed: ${state.analytics_status}`, fix)
  if (!state.reach_job_id) return warn('analytics', 'no reach report job yet: impressions and click rate before it are lost', fix)
  if (state.analytics_status === 'not connected') return warn('analytics', 'not connected', fix)
  return ok('analytics', `connected, reach job ${state.reach_job_id}`)
}

// The Data API's units are counted per Google Cloud project (youtube.projectQuota a day), and a channel's API key item names its
// project. Each project is checked on its own: its channels' quotas must add up to no more than the project quota, with no
// reserve. Channels that share a key (story, until it has a key item of its own) share the project's count at run time, so
// over-committing a shared project warns; one channel over the whole project quota fails. shares: [{ id, quota, project }].
export function checkQuotaShares(youtube, shares) {
  const { projectQuota } = youtube
  const projects = new Map()
  for (const s of shares) projects.set(s.project, [...(projects.get(s.project) ?? []), s])
  const lines = []
  const over = []
  for (const [project, list] of projects) {
    const total = list.reduce((t, s) => t + (s.quota ?? 0), 0)
    lines.push(`${project}: ${list.map(s => `${s.id} ${s.quota ?? 0}`).join(' + ')} = ${total} of ${projectQuota}`)
    if (total > projectQuota) over.push({ project, list, total })
  }
  const detail = lines.join('; ')
  const tooBig = shares.find(s => (s.quota ?? 0) > projectQuota)
  if (tooBig) return fail('quota-shares', `${detail}; ${tooBig.id} alone is over the project quota ${projectQuota}`, `lower channel.quota in channels/${tooBig.id}/config.json, or raise youtube.projectQuota (config/defaults.json) after the Google project quota was raised`)
  if (over.length) {
    const ids = over.flatMap(o => o.list.map(s => s.id)).join(', ')
    return warn('quota-shares', `${detail}; ${ids} share one project, so they share one count`, `give the channel its own Google Cloud project: its own API key item (channel.keychain.youtube.key in channels/<id>/config.json), or lower the channels' quotas on the shared project`)
  }
  return ok('quota-shares', `${detail}`)
}

// One line per channel: warn when it has no YouTube sign-in yet (the Keychain token and OWN_CHANNEL_ID). Never fails.
// states: channelState results ({ id, signedIn, ownChannelIdSet }).
export function checkChannelSignin(states) {
  return states.map(s => {
    const name = `channel-signin ${s.id}`
    if (s.signedIn) return ok(name, 'signed in')
    if (!s.ownChannelIdSet) return warn(name, 'not signed in: OWN_CHANNEL_ID is not set', `set OWN_CHANNEL_ID in channels/${s.id}/channel.env, then run yt youtube login --channel ${s.id}`)
    return warn(name, 'not signed in: no login token in the Keychain', `run yt youtube login --channel ${s.id}`)
  })
}

// The sound library outside the repo: the folder, its index and the cue folder exist, and every SOURCES.md line has its file.
// Reads no Keychain. exists(path) and cueFiles (the cue folder's listing) are injected. The library and index come from
// yt audio sfx index; the cue folder is made by the first yt audio sfx apply --write, so its fix says that instead.
export function checkSfxLibrary(config, { exists, sourcesText, cueFiles }) {
  const lib = sfxLibrary(config)
  const dir = sfxDir(config)
  const fix = 'run yt audio sfx index (after filing downloads with yt audio sfx inbox)'
  const cueFix = `the cue folder is made by the first yt audio sfx apply --write`
  const noCues = !exists(dir)
  const missing = []
  if (!exists(lib)) missing.push(`the library folder ${lib}`)
  else if (!exists(join(lib, 'index.json'))) missing.push(`the index ${join(lib, 'index.json')}`)
  if (missing.length) return warn('sound library', `missing: ${[...missing, ...(noCues ? [`the cue folder ${dir}`] : [])].join(', ')}`, noCues ? `${fix}; ${cueFix}` : fix)
  const have = new Set(noCues ? [] : cueFiles)
  const lacking = parseSources(sourcesText).map(l => l.file).filter(f => !have.has(f))
  if (lacking.length) return warn('sound library', `SOURCES.md lists ${lacking.join(', ')} but ${noCues ? `there is no cue folder ${dir}` : 'the cue folder lacks it'}`, 'the sound can be fetched again from its URL in SOURCES.md; put it in the cue folder')
  if (noCues) return warn('sound library', `the cue folder ${dir} does not exist yet`, `nothing to do until you pick a sound: ${cueFix}`)
  return ok('sound library', `${cueFiles.length} cue file(s), index present`)
}

// The music library outside the repo (audio.music.library): the folder, its index, a ready file for every record, and a
// ready file for every music SOURCES.md line. With audio.music.resolveVolume "keyframes" it also warns when this Resolve is
// not the version the keyframe probe passed on (the probe's result.json, from yt cut probe-music --measure). Reads no
// Keychain. exists(path), readyFiles (the ready/ listing), records (inbox/manifest.json) and the versions are injected.
export function checkMusicLibrary(config, { exists, sourcesText, readyFiles, records = [], resolveVersion = null, probeVersion = null }) {
  const name = 'music library'
  const lib = musicLibrary(config)
  const issues = []
  const fixes = []
  const add = (issue, fix) => {
    issues.push(issue)
    if (fix && !fixes.includes(fix)) fixes.push(fix)
  }
  const indexFix = 'run yt audio music index (it converts what has no ready file and measures the library)'
  if (!exists(lib)) add(`no music library at ${lib}`, 'file a track with yt audio music add or yt audio music inbox; that makes the folder')
  else {
    if (!exists(join(lib, 'index.json'))) add(`missing the index ${join(lib, 'index.json')}`, indexFix)
    const have = new Set(readyFiles ?? [])
    const base = (p) => String(p).split('/').pop()
    const noReady = (records ?? []).filter(r => !r?.ready || !have.has(base(r.ready))).map(r => r?.file ?? '?')
    if (noReady.length) add(`no ready file for ${noReady.join(', ')}`, indexFix)
    const lacking = parseSources(sourcesText ?? '').map(l => l.file).filter(f => !have.has(f))
    if (lacking.length) add(`SOURCES.md lists ${lacking.join(', ')} but ${join(lib, 'ready')} lacks it`, 'download the track again through Epidemic Sound and file it with yt audio music add --id <its id>')
  }
  if (musicSettings(config).resolveVolume === 'keyframes') {
    const probeFix = 'run yt cut probe-music on this Resolve (docs/how-to/add-music.md), or set audio.music.resolveVolume to "baked"'
    if (!probeVersion) add('audio.music.resolveVolume is "keyframes" but no keyframe probe result is on record', probeFix)
    else if (resolveVersion && resolveVersion !== probeVersion) add(`Resolve is ${resolveVersion}, but the keyframe probe passed on ${probeVersion}`, probeFix)
  }
  if (issues.length) return warn(name, issues.join('; '), fixes.join('; '))
  return ok(name, `${(readyFiles ?? []).length} ready track(s), index present`)
}

// The video gitignore: lines of the template (templates/project/gitignore) a video folder's
// .gitignore lacks. Folders made before a line joined the template miss it; scraped research in
// hook/outliers/ then fails the outward text check. Comments and blank lines don't count, and
// spacing or a leading slash doesn't make a line different.
const ignoreLines = (text) => (text ?? '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
const sameLine = (l) => l.replace(/^\//, '')

export function missingGitignoreLines(templateText, folderText) {
  // a `!line` in the folder is the owner keeping that path tracked on purpose: it counts as present
  const have = new Set(ignoreLines(folderText).map(l => sameLine(l.replace(/^!/, ''))))
  return [...new Set(ignoreLines(templateText))].filter(l => !have.has(sameLine(l)))
}

export function checkGitignore(templateText, folderText) {
  const missing = missingGitignoreLines(templateText, folderText)
  if (!missing.length) return ok('video gitignore', 'has every template line')
  const fix = 'yt doctor --fix-gitignore (it appends only the missing lines and prints them)'
  if (folderText === null) return warn('video gitignore', 'no .gitignore in the video folder', fix)
  return warn('video gitignore', `missing ${missing.length} template line${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}`, fix)
}

// The .gitignore text with the missing template lines added at the end, under one comment line.
// Nothing already there is removed or moved. { text, added }.
export function appendGitignore(templateText, folderText) {
  const added = missingGitignoreLines(templateText, folderText)
  const old = folderText ?? ''
  if (!added.length) return { text: old, added }
  const head = old && !old.endsWith('\n') ? `${old}\n` : old
  return { text: `${head}# added by yt doctor --fix-gitignore from the template\n${added.join('\n')}\n`, added }
}

// The voice booth's speech listener (tools/voice/listen/listen.swift, built once into voice.booth.listen). Optional: without it
// the booth still records, but words do not light as they are said. state: 'fresh' | 'stale' | 'missing'; swiftc: its path or null.
const LISTENER_FIX = 'yt voice build-listener'
export function checkListener({ state, swiftc, bin, darwin = true }) {
  if (!darwin) return warn('speech listener', 'the booth listener needs macOS, so words will not light as they are said', 'record without it, or use a Mac')
  if (state === 'fresh') return ok('speech listener', bin)
  if (!swiftc) return warn('speech listener', 'swiftc is not installed, so the listener cannot be built', 'xcode-select --install   (then: yt voice build-listener)')
  return warn('speech listener', state === 'stale' ? `${bin} is older than its source` : `not built yet (${bin})`, LISTENER_FIX)
}

// The microphone permission of the terminal that runs yt (the listener's --mic-status). The booth page records through the browser,
// which asks for its own permission the first time; this check covers the terminal and says what to allow.
export function checkMicPermission(status) {
  const fix = 'System Settings > Privacy & Security > Microphone: allow your terminal app and your browser'
  if (status === 'authorized') return ok('microphone', 'the terminal may use the microphone')
  if (status === 'notDetermined') return warn('microphone', 'not asked yet: macOS asks the first time the booth records', 'open yt voice booth and answer the question, or allow it in System Settings > Privacy & Security > Microphone')
  if (status === 'denied' || status === 'restricted') return warn('microphone', `access is ${status} for the terminal`, fix)
  return warn('microphone', 'could not ask the listener (it is not built yet)', LISTENER_FIX)
}

// The guide voice: a Python environment with mlx-audio (Kokoro) at voice.booth.guidePython. Optional: guides are only for the
// owner to hear. exists(path) and canImport(python) -> boolean are injected.
export const GUIDE_FIX = 'uv venv ~/Library/Caches/yt/voice/tts --python 3.11 && VIRTUAL_ENV=~/Library/Caches/yt/voice/tts uv pip install mlx-audio "misaki[en]"'
export function checkGuideVoice(python, { exists, canImport }) {
  if (!exists(python)) return warn('guide voice', `no Python environment at ${python}, so the booth makes no guide readings`, GUIDE_FIX)
  if (!canImport(python)) return warn('guide voice', `${python} cannot import mlx_audio`, GUIDE_FIX)
  return ok('guide voice', python)
}

// Shaping the voice (yt audio shape): Praat through parselmouth, in the first of the Pythons given that has it (config
// audio.shape.python, voice.booth.guidePython, python3). Optional: level, cleanup and the rest work without it.
// canImport(python) -> boolean is injected.
export const SHAPE_FIX = 'uv venv ~/Library/Caches/yt/voice/tts --python 3.11 (skip when it exists) && VIRTUAL_ENV=~/Library/Caches/yt/voice/tts uv pip install praat-parselmouth numpy';
export function checkShapeVoice(pythons, { canImport }) {
  const found = pythons.find((py) => canImport(py));
  if (found) return ok('shape voice', `parselmouth in ${found}`);
  return warn('shape voice', `none of ${pythons.join(', ')} can import parselmouth, so yt audio shape cannot run`, SHAPE_FIX);
}

// Tracking an object in footage (yt motion track): a Python environment with opencv-contrib-python-headless (CSRT). Optional.
// exists(path) and canImport(python) -> boolean are injected.
export { TRACK_FIX }
export function checkMotionTrack(python, { exists, canImport }) {
  if (!exists(python)) return warn('motion track', `no Python environment at ${python}, so yt motion track cannot run`, TRACK_FIX);
  if (!canImport(python)) return warn('motion track', `${python} has no OpenCV with the CSRT tracker`, TRACK_FIX);
  return ok('motion track', python);
}

/**
 * The foundation bug reports waiting in the queue (tools/bug). open: how many are open, oldest: the oldest id. Inside a
 * video folder it only states the count, since a video session cannot fix them; in a foundation session it warns.
 */
export function checkBugQueue({ open, oldest, inVideo = false }) {
  if (!open) return ok('bug reports', 'none open')
  const detail = `${open} open, oldest ${oldest}`
  return inVideo ? ok('bug reports', `${detail} (the foundation lead fixes these)`) : warn('bug reports', detail, 'yt bug list')
}

// Every line of the video's shot-requirements.md maps to a check (tools/shotreq). An unmapped line fails: a new owner line must not
// be silently ignored. status is mapStatus() from shotreq/lib/map.mjs.
export function checkShotRequirements(status, message) {
  if (!status.present) return ok('shot requirements', 'no shot-requirements.md')
  if (!status.ok) return fail('shot requirements', message, 'map each line: yt shotreq list, then yt shotreq map <id> --machine <rules> | --judge --why "..."')
  const stale = status.stale.length ? `; ${status.stale.length} map entries are for lines that are gone` : ''
  return ok('shot requirements', `${status.lines.length} lines mapped, ${status.judged.length} judged by the critic${stale}`)
}

// ---- yt refs: every one warns, none fails, so a missing helper never blocks the doctor

const PARAKEET_FIX = 'uv tool install parakeet-mlx   (the model downloads on first use)'
const YTDLP_MIN = '2026.12.12'

// run(cmd, args) gives the exit status or null. hasModel() says the Hugging Face cache holds a parakeet model folder.
export function checkParakeet(run, hasModel = () => true) {
  let status = null
  try { status = run('parakeet-mlx', ['--help']) } catch { status = null }
  if (status !== 0) return warn('parakeet-mlx', 'not installed; yt refs falls back to a slower transcript source', PARAKEET_FIX)
  if (!hasModel()) return warn('parakeet-mlx', 'installed, but no parakeet model in the Hugging Face cache (~/.cache/huggingface/hub)', 'run parakeet-mlx once on any audio file to download the model')
  return ok('parakeet-mlx', 'installed, model in the cache')
}

// version(): the output of yt-dlp --version, or null. resolved(): the realpath of the yt-dlp on PATH, or null.
export function checkYtdlp(version, resolved) {
  const v = (typeof version === 'function' ? version() : version)?.trim()
  const at = typeof resolved === 'function' ? resolved() : resolved
  if (!v) return warn('yt-dlp version', 'yt-dlp not found', 'brew install yt-dlp')
  const [a, b] = [v, YTDLP_MIN].map((x) => x.split('.').map(Number))
  const i = a.findIndex((n, k) => n !== b[k])
  const older = i !== -1 && a[i] < (b[i] ?? 0)
  if (!older) return ok('yt-dlp version', `${v}${at ? ` (${at})` : ''}`)
  const fix = at && /\/Cellar\//.test(at) ? 'brew upgrade yt-dlp' : at && /\/(pipx|uv)\//.test(at) ? 'uv tool upgrade yt-dlp   (or pipx upgrade yt-dlp)' : 'yt-dlp -U'
  return warn('yt-dlp version', `${v} is older than ${YTDLP_MIN}; downloads break when YouTube changes`, fix)
}

// has({service}) looks the entry up without reading it. Presence only: no value is read, printed or logged.
export function checkRefsKeys(has) {
  const keys = [['supadata-api-key', 'transcripts (Supadata)'], ['apify-api-token', 'the Apify fallback']]
  return keys.map(([service, what]) => has({ service, account: undefined })
    ? ok(service, 'in the Keychain')
    : warn(service, `no Keychain entry; yt refs works without it, only ${what} is off`, `security add-generic-password -s ${service} -a "$USER" -w   (it asks for the value)`))
}

// compile(): builds the face helper; it throws when swiftc is missing or the source does not compile.
export function checkFaceHelper(compile) {
  try { return ok('face helper', compile()) } catch (e) {
    return warn('face helper', `does not compile: ${String(e.message).split('\n')[0]}`, 'xcode-select --install   (yt refs skips the face count until it builds)')
  }
}

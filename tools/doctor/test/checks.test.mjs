import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkChannelRulesImport, checkChannelVoiceImport, checkQuotaShares, checkChannelSignin, checkNode, checkPython, checkBinaries, checkPluginEnv, checkGenerated, checkResolve, checkAccessibility, checkShellYt, findParentInstructionFiles, checkParentInstructions, checkBannedWord, checkConfig, trackedNameHits, checkHookProbe, checkWhisperModel, checkSfxLibrary, checkMusicLibrary, checkHyperframes, checkHfTelemetry, checkListener, checkMicPermission, checkGuideVoice, GUIDE_FIX, checkMotionTrack, TRACK_FIX, SCREEN_RECORDING_PROBE } from '../lib/checks.mjs'
import { execFileSync } from 'node:child_process'

test('checkNode fails below 22.12', () => {
  assert.equal(checkNode('22.11.0').level, 'fail')
  assert.equal(checkNode('22.14.0').level, 'ok')
  assert.equal(checkNode('24.1.0').level, 'ok')
})

test('checkBinaries reports each missing tool with a fix', () => {
  const which = b => (b === 'ffmpeg' ? '/opt/homebrew/bin/ffmpeg' : null)
  const [a, b] = checkBinaries(['ffmpeg', 'yt-dlp'], which)
  assert.equal(a.level, 'ok')
  assert.equal(b.level, 'fail')
  assert.match(b.fix, /brew install yt-dlp/)
})

const set = (root = '/r') => JSON.stringify({ extraKnownMarketplaces: { 'yt-foundation': { source: { source: 'directory', path: root } } }, enabledPlugins: { 'yt@yt-foundation': true } })

test('checkPluginEnv: ok from user settings, warns on the variable alone, fails on neither or a wrong path', () => {
  const ok = checkPluginEnv({}, 'X_DIRS', '/r', set())
  assert.equal(ok.level, 'ok')
  assert.equal(checkPluginEnv({ X_DIRS: '/r' }, 'X_DIRS', '/r', set()).level, 'ok')
  const w = checkPluginEnv({ X_DIRS: '/r' }, 'X_DIRS', '/r', null)
  assert.equal(w.level, 'warn')
  assert.match(w.fix, /\.\/install/)
  assert.equal(checkPluginEnv({}, 'X_DIRS', '/r', null).level, 'fail')
  assert.equal(checkPluginEnv({ X_DIRS: '/other' }, 'X_DIRS', '/r', '{}').level, 'fail')
  const wrong = checkPluginEnv({}, 'X_DIRS', '/r', set('/elsewhere'))
  assert.equal(wrong.level, 'fail')
  assert.match(wrong.detail, /\/elsewhere/)
  assert.equal(checkPluginEnv({ X_DIRS: '/r' }, 'X_DIRS', '/r', set('/elsewhere')).level, 'fail')
  assert.equal(checkPluginEnv({}, 'X_DIRS', '/r', '{bad').level, 'fail')
  assert.equal(checkPluginEnv({}, 'X_DIRS', '/r', JSON.stringify({ extraKnownMarketplaces: { 'yt-foundation': { source: { source: 'directory', path: '/r' } } }, enabledPlugins: { 'yt@yt-foundation': false } })).level, 'fail')
})

test('checkGenerated wants the manifest and the hook wiring', () => {
  const r = checkGenerated('/r', '.rt-plugin', p => p.endsWith('hooks.json'))
  assert.deepEqual(r.map(c => c.level), ['fail', 'fail', 'ok'])
  assert.match(r[0].fix, /\.\/install/)
})

test('checkResolve warns above the tested major and when missing', () => {
  const c = checkResolve('21.1.0', 20)
  assert.equal(c.level, 'warn')
  assert.match(c.detail, /menu import untested/)
  assert.equal(checkResolve('20.2.2', 20).level, 'ok')
  assert.equal(checkResolve(null, 20).level, 'warn')
})

test('checkAccessibility warns when System Events refuses', () => {
  assert.equal(checkAccessibility(() => 'true\n').level, 'ok')
  assert.equal(checkAccessibility(() => 'false\n').level, 'warn')
  const denied = () => { const e = new Error('execution error: Not authorized to send Apple events to System Events. (-1743)'); throw e }
  assert.equal(checkAccessibility(denied).level, 'warn')
})

test('findParentInstructionFiles finds files above the folder only', () => {
  const have = new Set(['/a/RT.md', '/a/b/c/RT.md'])
  assert.deepEqual(findParentInstructionFiles('/a/b/c', 'RT.md', p => have.has(p)), ['/a/RT.md'])
})

test('a parent instructions file fails and names the path', () => {
  const c = checkParentInstructions('/a/b', 'RT.md', p => p === '/a/RT.md')
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /\/a\/RT\.md/)
})

test('a parent instructions file inside the video folder\'s own repo only warns; one above that repo still fails', () => {
  const inRepo = checkParentInstructions('/game/video/release', 'RT.md', p => p === '/game/RT.md', '/game')
  assert.equal(inRepo.level, 'warn')
  assert.match(inRepo.detail, /\/game\/RT\.md/)
  assert.match(inRepo.detail, /same repo/)
  const both = checkParentInstructions('/home/game/video', 'RT.md', p => p === '/home/game/RT.md' || p === '/home/RT.md', '/home/game')
  assert.equal(both.level, 'fail')
  assert.match(both.detail, /\/home\/RT\.md/)
  assert.doesNotMatch(both.detail, /\/home\/game\/RT\.md/)
  assert.equal(checkParentInstructions('/a/b', 'RT.md', p => p === '/a/RT.md', '/a/b').level, 'fail', 'a video folder that is its own repo')
  assert.equal(checkParentInstructions('/a/b', 'RT.md', p => p === '/a/RT.md', null).level, 'fail', 'no repo')
})

test('checkBannedWord shows the first 5 hits and counts the rest, so a 6th hit is never silent', () => {
  const lines = Array.from({ length: 8 }, (_, i) => `f${i}.md:${i + 1}:x`).join('\n')
  const c = checkBannedWord(['/r'], () => lines)
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /f4\.md:5/)
  assert.doesNotMatch(c.detail, /f5\.md/)
  assert.match(c.detail, /\+3 more/)
  assert.doesNotMatch(checkBannedWord(['/r'], () => 'a.md:1:x').detail, /more/)
})

test('checkBannedWord fails with file and line', () => {
  const grep = dir => (dir === '/r' ? 'docs/a.md:3:some text\n' : '')
  const c = checkBannedWord(['/r', '/v'], grep)
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /\/r: docs\/a\.md:3/)
  assert.equal(checkBannedWord(['/v'], grep).level, 'ok')
})

test('checkConfig passes clean config and lists errors', () => {
  assert.equal(checkConfig([]).level, 'ok')
  const c = checkConfig(["video.json: must have required property 'slug'"])
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /slug/)
})

test('checkShellYt is ok when the shell finds the foundation yt', () => {
  assert.equal(checkShellYt(() => 'yt is /f/bin/yt\n', '/f/bin/yt').level, 'ok')
})

test('checkShellYt warns on a yt alias and names the fix', () => {
  const c = checkShellYt(() => 'yt is an alias for yarn test\n', '/f/bin/yt')
  assert.equal(c.level, 'warn')
  assert.match(c.detail, /alias for yarn test/)
  assert.match(c.fix, /\.\/install/)
})

test('checkShellYt warns when another yt comes first or the shell fails', () => {
  assert.equal(checkShellYt(() => 'yt is /usr/local/bin/yt\n', '/f/bin/yt').level, 'warn')
  assert.equal(checkShellYt(() => { throw new Error('no zsh') }, '/f/bin/yt').level, 'warn')
})

test('trackedNameHits finds tracked file names with the runtime word, any case', () => {
  const word = ['cl', 'au', 'de'].join('')
  assert.deepEqual(trackedNameHits(`a.md\ndocs/${word.toUpperCase()}.md\nb.txt\n`), [`docs/${word.toUpperCase()}.md:0:(file name)`])
  assert.deepEqual(trackedNameHits('a.md\n'), [])
})

test('checkHookProbe is ok only when the wired hook denies the probe', () => {
  const denyOut = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'raw' } })
  assert.equal(checkHookProbe(() => denyOut).level, 'ok')
  const silent = checkHookProbe(() => '')
  assert.equal(silent.level, 'fail')
  assert.match(silent.fix, /\.\/install/)
  assert.equal(checkHookProbe(() => { throw new Error('exit 127: node not found') }).level, 'fail')
  assert.match(checkHookProbe(() => { throw new Error('exit 127: node not found') }).detail, /127/)
})

import { checkFfmpegFeatures, checkDtd } from '../lib/checks.mjs'

test('checkFfmpegFeatures wants subtitles, drawtext and prores_ks', () => {
  const full = { filters: ' T.. subtitles  V->V  Render text\n T.C drawtext  V->V  Draw text', encoders: ' V....D prores_ks  Apple ProRes (iCodec Pro)' }
  assert.equal(checkFfmpegFeatures(arg => full[arg]).level, 'ok')
  const r = checkFfmpegFeatures(arg => (arg === 'filters' ? full.filters.replace('subtitles', 'nothing') : full.encoders))
  assert.equal(r.level, 'fail')
  assert.match(r.detail, /subtitles/)
  assert.match(r.fix, /libass/)
  assert.equal(checkFfmpegFeatures(() => { throw new Error('no ffmpeg') }).level, 'fail')
})

test('checkDtd wants the pinned DTD with the right checksum', () => {
  const dtd = { file: '/c/FCPXMLv1_9.dtd', sha256: 'abc' }
  assert.equal(checkDtd(dtd, () => 'abc').level, 'ok')
  assert.equal(checkDtd(dtd, () => 'zzz').level, 'fail')
  const missing = checkDtd(dtd, () => null)
  assert.equal(missing.level, 'fail')
  assert.match(missing.fix, /\.\/install/)
})

import { checkObs, checkObsKeychain, checkObsReach, checkScreenRecording } from '../lib/checks.mjs'

test('checkObs wants OBS 30.2 or newer, for chapter markers', () => {
  assert.equal(checkObs('33.0.1').level, 'ok')
  assert.equal(checkObs('30.2.0').level, 'ok')
  const old = checkObs('30.1.2')
  assert.equal(old.level, 'fail')
  assert.match(old.detail, /markers need 30\.2/)
  assert.equal(checkObs(null).level, 'warn')
})

test('checkObsKeychain says whether the entry exists and how to add it, never a value', () => {
  const k = { service: 'obs-websocket', account: 'yt' }
  assert.equal(checkObsKeychain(k, () => true).level, 'ok')
  const none = checkObsKeychain(k, () => false)
  assert.equal(none.level, 'warn')
  assert.match(none.detail, /service obs-websocket, account yt/)
  assert.equal(none.fix, 'security add-generic-password -s obs-websocket -a yt -w   (it asks for the password)')
})

test('checkObsReach passes on a connection and warns with the reason otherwise', () => {
  assert.equal(checkObsReach({ ok: true }).level, 'ok')
  const off = checkObsReach({ ok: false, why: 'websocket-off', message: 'OBS is running but its websocket server is off' })
  assert.equal(off.level, 'warn')
  assert.match(off.detail, /websocket server is off/)
})

test('checkScreenRecording warns when the terminal may not take screenshots', () => {
  assert.equal(checkScreenRecording(() => 'true').level, 'ok')
  const no = checkScreenRecording(() => 'false')
  assert.equal(no.level, 'warn')
  assert.match(no.fix, /Screen Recording/)
  assert.equal(checkScreenRecording(() => { throw new Error('x') }).level, 'warn')
})

import { checkNoRecall } from '../lib/checks.mjs'

test('checkNoRecall says whether the recall guard is live in an interactive zsh', () => {
  assert.equal(checkNoRecall(() => 'precmd_x\n_yt_no_recall\n').level, 'ok')
  const off = checkNoRecall(() => '')
  assert.equal(off.level, 'warn')
  assert.match(off.fix, /\.\/install/)
  assert.equal(checkNoRecall(() => { throw new Error('no zsh') }).level, 'warn')
})

test('checkWhisperModel fails with a fix line when the model file is missing', () => {
  assert.equal(checkWhisperModel('/c/whisper/ggml-large-v3-turbo.bin', () => true).level, 'ok')
  const c = checkWhisperModel('/c/whisper/ggml-large-v3-turbo.bin', () => false)
  assert.equal(c.level, 'fail')
  assert.match(c.detail, /\/c\/whisper\/ggml-large-v3-turbo\.bin/)
  assert.match(c.fix, /ggml-large-v3-turbo\.bin/)
  assert.match(c.fix, /audio\.model/)
})

test('checkResolve warns when the version is not the pin, and accepts a minor of the pinned line', () => {
  assert.equal(checkResolve('20.2.2', 20, '20.2.2').level, 'ok')
  assert.equal(checkResolve('20.2.2', 20, '20.2').level, 'ok')
  const c = checkResolve('20.3.0', 20, '20.2.2')
  assert.equal(c.level, 'warn')
  assert.match(c.detail, /not the pinned 20\.2\.2/)
  assert.equal(checkResolve('20.3.0', 20, null).level, 'ok')
})

test('doctor: python under 3.11 fails with the brew fix', () => {
  const old = checkPython('Python 3.9.6')
  assert.equal(old.level, 'fail')
  assert.match(old.fix, /brew install python@3\.12/)
  assert.equal(checkPython('Python 3.10.14').level, 'fail')
  assert.equal(checkPython('Python 3.11.0').level, 'ok')
  assert.equal(checkPython('Python 3.13.1').level, 'ok')
  assert.equal(checkPython(null).level, 'fail')
})

test('doctor: deno is in the default binaries and brew installs it', () => {
  const [d] = checkBinaries(['deno'], () => null)
  assert.match(d.fix, /brew install deno/)
})

test('checkDraftVoice fails when voice.file is a draft voice, passes for a recording', async () => {
  const { checkDraftVoice } = await import('../lib/checks.mjs')
  const cfg = file => ({ voice: { file }, paths: { output: '/v/out' } })
  const good = checkDraftVoice(cfg('/v/voice.wav'), '/v')
  assert.equal(good.level, 'ok')
  assert.equal(good.ok, true)
  const bad = checkDraftVoice(cfg('/v/out/audio/draft-sb-voice-ab12.wav'), '/v')
  assert.equal(bad.level, 'fail')
  assert.equal(bad.ok, false)
  assert.match(bad.message, /draft voice/)
  assert.ok(bad.fix)
})

test('checkSfxLibrary warns for a missing library or index and names the fix', () => {
  const config = { audio: { sfx: { dir: '/lib/assets', library: '/lib', sources: 'assets/sfx/SOURCES.md' } } }
  const sourcesText = '## In the library\n\n- click.wav | https://example.com/c | CC0 | 2026-01-01\n'
  const none = checkSfxLibrary(config, { exists: () => false, sourcesText, cueFiles: [] })
  assert.equal(none.level, 'warn')
  assert.match(none.fix, /yt audio sfx index/)
  const noIndex = checkSfxLibrary(config, { exists: p => p !== '/lib/index.json', sourcesText, cueFiles: ['click.wav'] })
  assert.equal(noIndex.level, 'warn')
  assert.match(noIndex.detail, /index\.json/)
  assert.match(noIndex.fix, /yt audio sfx index/)
  assert.doesNotMatch(noIndex.fix, /apply --write/, 'the cue folder is there')
  // everything missing: the index fix, and a word on the cue folder too
  assert.match(none.detail, /the cue folder \/lib\/assets/)
  assert.match(none.fix, /cue folder is made by the first yt audio sfx apply --write/)
})

test('checkSfxLibrary: a missing cue folder says the first apply --write makes it, not to run index', () => {
  const config = { audio: { sfx: { dir: '/lib/assets', library: '/lib', sources: 'assets/sfx/SOURCES.md' } } }
  const empty = '## In the library\n\n## To fetch\n\n- other.wav | x | y | z\n'
  const c = checkSfxLibrary(config, { exists: p => p !== '/lib/assets', sourcesText: empty, cueFiles: [] })
  assert.equal(c.level, 'warn')
  assert.match(c.detail, /cue folder \/lib\/assets/)
  assert.match(c.fix, /first yt audio sfx apply --write/)
  assert.doesNotMatch(c.fix, /sfx index/)
  // with sounds listed in SOURCES.md, those sounds are what is missing
  const listed = '## In the library\n\n- click.wav | https://example.com/c | CC0 | 2026-01-01\n'
  const l = checkSfxLibrary(config, { exists: p => p !== '/lib/assets', sourcesText: listed, cueFiles: [] })
  assert.equal(l.level, 'warn')
  assert.match(l.detail, /click\.wav/)
  assert.match(l.fix, /fetched again from its URL/)
})

test('checkSfxLibrary names a SOURCES file the cue folder lacks', () => {
  const config = { audio: { sfx: { dir: '/lib/assets', library: '/lib', sources: 'assets/sfx/SOURCES.md' } } }
  const sourcesText = '## In the library\n\n- click.wav | https://example.com/c | CC0 | 2026-01-01\n\n## To fetch\n\n- other.wav | x | y | z\n'
  const c = checkSfxLibrary(config, { exists: () => true, sourcesText, cueFiles: ['tick.wav'] })
  assert.equal(c.level, 'warn')
  assert.match(c.detail, /click\.wav/)
  assert.doesNotMatch(c.detail, /other\.wav/)
  assert.match(c.fix, /fetched again from its URL/)
})

test('checkSfxLibrary is ok when everything exists and matches', () => {
  const config = { audio: { sfx: { dir: '/lib/assets', library: '/lib', sources: 'assets/sfx/SOURCES.md' } } }
  const sourcesText = '## In the library\n\n- click.wav | https://example.com/c | CC0 | 2026-01-01\n'
  assert.equal(checkSfxLibrary(config, { exists: () => true, sourcesText, cueFiles: ['click.wav'] }).level, 'ok')
})

// the music library: /m with index.json, ready/ and a manifest; SOURCES.md lines name ready files
const musicConfig = (over = {}) => ({ audio: { music: { library: '/m', sources: '/f/assets/music/SOURCES.md', ...over } } })
const MUSIC_SOURCES = '## In the library\n\n- quiet-hours-6f1c0a52.wav | https://www.epidemicsound.com/licensing/ | Epidemic Sound subscription (epidemic music id 6f1c0a52-1b2c-4d3e-8f90-0a1b2c3d4e5f) | 2026-11-13 | publish only while subscribed, on a safelisted channel\n'
const musicRecords = [{ file: 'epidemic/ES_Quiet Hours.wav', ready: 'ready/quiet-hours-6f1c0a52.wav' }]
const allThere = { exists: () => true, sourcesText: MUSIC_SOURCES, readyFiles: ['quiet-hours-6f1c0a52.wav'], records: musicRecords, resolveVersion: '20.2.2', probeVersion: null }

test('checkMusicLibrary passes when the folder, the index, every ready file and every SOURCES line are there', () => {
  const c = checkMusicLibrary(musicConfig(), allThere)
  assert.equal(c.level, 'ok', c.detail)
  assert.equal(c.name, 'music library')
})

test('checkMusicLibrary warns for a missing index, a record with no ready file, and a SOURCES line with no ready file', () => {
  const noIndex = checkMusicLibrary(musicConfig(), { ...allThere, exists: p => p !== '/m/index.json' })
  assert.equal(noIndex.level, 'warn')
  assert.match(noIndex.detail, /index\.json/)
  assert.match(noIndex.fix, /yt audio music index/)
  const noFolder = checkMusicLibrary(musicConfig(), { ...allThere, exists: () => false })
  assert.equal(noFolder.level, 'warn')
  assert.match(noFolder.detail, /\/m/)
  const notConverted = checkMusicLibrary(musicConfig(), { ...allThere, sourcesText: '', readyFiles: [], records: [{ file: 'epidemic/ES_New.wav', ready: null }] })
  assert.equal(notConverted.level, 'warn')
  assert.match(notConverted.detail, /ES_New\.wav/)
  assert.match(notConverted.fix, /yt audio music index/)
  const gone = checkMusicLibrary(musicConfig(), { ...allThere, readyFiles: [] })
  assert.equal(gone.level, 'warn')
  assert.match(gone.detail, /SOURCES\.md lists quiet-hours-6f1c0a52\.wav/)
  assert.match(gone.detail, /ES_Quiet Hours\.wav/, 'the record is named too')
})

test('checkMusicLibrary warns when Resolve gets keyframes and its version is not the one the probe passed on', () => {
  const kf = musicConfig({ resolveVolume: 'keyframes' })
  assert.equal(checkMusicLibrary(kf, { ...allThere, probeVersion: '20.2.2' }).level, 'ok')
  const other = checkMusicLibrary(kf, { ...allThere, probeVersion: '20.1' })
  assert.equal(other.level, 'warn')
  assert.match(other.detail, /20\.2\.2/)
  assert.match(other.detail, /20\.1/)
  assert.match(other.fix, /yt cut probe-music/)
  const none = checkMusicLibrary(kf, { ...allThere, probeVersion: null })
  assert.equal(none.level, 'warn')
  assert.match(none.fix, /yt cut probe-music/)
  // baked music does not depend on the Resolve version
  assert.equal(checkMusicLibrary(musicConfig(), { ...allThere, probeVersion: '20.1' }).level, 'ok')
})

test('checkHyperframes fails with the fix when the CLI is missing, does not start or is off its pin: it is the default engine', () => {
  const c = checkHyperframes({ ok: false, version: null, chrome: null, problems: ['the HyperFrames CLI is not installed in tools/motion'] })
  assert.equal(c.level, 'fail')
  for (const problem of ['the HyperFrames CLI does not start', 'the HyperFrames CLI is 0.9.1, 0.9.40 is pinned']) {
    assert.equal(checkHyperframes({ ok: false, version: null, chrome: '/x/chrome', problems: [problem] }).level, 'fail', problem)
  }
  assert.equal(checkHyperframes({ ok: false, version: null, chrome: null, problems: ['the HyperFrames CLI is not installed in tools/motion', 'no headless Chrome for HyperFrames (it is fetched on the first render)'] }).level, 'fail', 'a CLI problem with a Chrome problem is still a failure')
  assert.match(c.detail, /CLI is not installed/)
  assert.match(c.fix, /cd tools\/motion && npm ci/)
})

test('checkHyperframes missing CLI: the fix is npm ci, not a Chrome fetch', () => {
  const c = checkHyperframes({ ok: false, version: null, chrome: '/x/chrome', problems: ['the HyperFrames CLI is not installed in tools/motion'] })
  assert.match(c.fix, /cd tools\/motion && npm ci/)
  assert.doesNotMatch(c.fix, /fetch/)
})

test('checkHyperframes missing Chrome: the fix says the first render fetches it, or how to point at one', () => {
  const c = checkHyperframes({ ok: false, version: '0.9.40', chrome: null, problems: ['no headless Chrome for HyperFrames (it is fetched on the first render)'] })
  assert.equal(c.level, 'warn')
  assert.match(c.fix, /first yt motion render of a HyperFrames shot fetches it/)
  assert.match(c.fix, /HYPERFRAMES_BROWSER_PATH/)
  assert.doesNotMatch(c.fix, /npm ci/)
})

test('checkHyperframes is ok with the version and Chrome', () => {
  const c = checkHyperframes({ ok: true, version: '0.9.40', chrome: '/x/chrome', problems: [] })
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /0\.9\.40/)
})

// a HyperFrames config file in a temp folder; the real ~/.hyperframes is never read here
async function hfConfig(text) {
  const { mkdtempSync, writeFileSync, existsSync, readFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const file = join(mkdtempSync(join(tmpdir(), 'yt-hfconf-')), 'config.json')
  if (text !== null) writeFileSync(file, text)
  return { file, read: f => (existsSync(f) ? readFileSync(f, 'utf8') : null) }
}

test('checkHfTelemetry is ok when the HyperFrames config has telemetryEnabled: false', async () => {
  const { file, read } = await hfConfig(JSON.stringify({ telemetryEnabled: false, commandCount: 3 }))
  const c = checkHfTelemetry(file, read)
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /off/)
})

test('checkHfTelemetry warns, with the disable command, when telemetry is on, unset, or the file is missing or broken', async () => {
  for (const text of [JSON.stringify({ telemetryEnabled: true }), JSON.stringify({ commandCount: 1 }), null, '{ nope']) {
    const { file, read } = await hfConfig(text)
    const c = checkHfTelemetry(file, read)
    assert.equal(c.level, 'warn', String(text))
    assert.equal(c.fix, 'npx hyperframes telemetry disable (run inside tools/motion)', String(text))
    assert.ok(c.detail.includes(file), c.detail)
  }
})

test('checkListener: built is ok; otherwise the one command that fixes it', () => {
  assert.equal(checkListener({ state: 'fresh', swiftc: '/usr/bin/swiftc', bin: '/c/listen' }).level, 'ok')
  const missing = checkListener({ state: 'missing', swiftc: '/usr/bin/swiftc', bin: '/c/listen' })
  assert.equal(missing.level, 'warn')
  assert.equal(missing.fix, 'yt voice build-listener')
  assert.equal(checkListener({ state: 'stale', swiftc: '/usr/bin/swiftc', bin: '/c/listen' }).fix, 'yt voice build-listener')
  const noSwift = checkListener({ state: 'missing', swiftc: null, bin: '/c/listen' })
  assert.match(noSwift.fix, /xcode-select --install/)
  assert.equal(checkListener({ state: 'missing', swiftc: null, bin: '/c/listen', darwin: false }).level, 'warn')
})

test('checkMicPermission names what to allow, and where', () => {
  assert.equal(checkMicPermission('authorized').level, 'ok')
  for (const s of ['denied', 'restricted']) {
    const r = checkMicPermission(s)
    assert.equal(r.level, 'warn')
    assert.match(r.fix, /Privacy & Security > Microphone/)
  }
  assert.equal(checkMicPermission('notDetermined').level, 'warn')
  assert.equal(checkMicPermission(null).fix, 'yt voice build-listener')
})

test('checkGuideVoice: no environment, an environment without mlx-audio, and a good one', () => {
  const py = '/c/yt/voice/tts/bin/python'
  const none = checkGuideVoice(py, { exists: () => false, canImport: () => true })
  assert.equal(none.level, 'warn')
  assert.equal(none.fix, GUIDE_FIX)
  assert.match(GUIDE_FIX, /uv pip install mlx-audio/)
  assert.equal(checkGuideVoice(py, { exists: () => true, canImport: () => false }).fix, GUIDE_FIX)
  assert.equal(checkGuideVoice(py, { exists: () => true, canImport: () => true }).level, 'ok')
})

test('quota-shares checks each Google Cloud project on its own: no reserve, each project has the whole project quota', () => {
  const y = { projectQuota: 10000 }
  const own = checkQuotaShares(y, [{ id: 'agent-devlog', quota: 10000, project: 'k.agentdevlog' }, { id: 'story', quota: 10000, project: 'k.story' }])
  assert.equal(own.level, 'ok')
  assert.match(own.detail, /k\.agentdevlog: agent-devlog 10000/)
  assert.match(own.detail, /k\.story: story 10000/)
  const split = checkQuotaShares(y, [{ id: 'a', quota: 6000, project: 'p' }, { id: 'b', quota: 4000, project: 'p' }])
  assert.equal(split.level, 'ok')
  assert.match(split.detail, /a 6000 \+ b 4000 = 10000/)
})

test('quota-shares warns when channels on one project add up to more than it has, and fails when one channel alone is over', () => {
  const y = { projectQuota: 10000 }
  const shared = checkQuotaShares(y, [{ id: 'agent-devlog', quota: 10000, project: 'k' }, { id: 'story', quota: 10000, project: 'k' }])
  assert.equal(shared.level, 'warn')
  assert.match(shared.detail, /20000/)
  assert.match(shared.detail, /10000/)
  assert.match(shared.fix, /channel\.keychain\.youtube\.key/)
  const alone = checkQuotaShares(y, [{ id: 'a', quota: 10001, project: 'p' }])
  assert.equal(alone.level, 'fail')
  assert.ok(alone.fix)
})

test('channel-signin warns for each channel that is not signed in, never fails', () => {
  const rs = checkChannelSignin([
    { id: 'agent-devlog', signedIn: true, ownChannelIdSet: true },
    { id: 'story', signedIn: false, ownChannelIdSet: false },
    { id: 'other', signedIn: false, ownChannelIdSet: true },
  ])
  assert.deepEqual(rs.map(r => [r.name, r.level]), [['channel-signin agent-devlog', 'ok'], ['channel-signin story', 'warn'], ['channel-signin other', 'warn']])
  assert.match(rs[1].fix, /OWN_CHANNEL_ID in channels\/story\/channel\.env/)
  assert.match(rs[2].fix, /yt youtube login --channel other/)
  assert.ok(!rs.some(r => r.level === 'fail'))
})

test('channel-rules-import warns for a story video whose instructions file imports only AGENTS.md, and passes with the import', () => {
  const only = '@/f/AGENTS.md\n@AGENTS.md\n'
  const w = checkChannelRulesImport('story', only)
  assert.equal(w.name, 'channel-rules-import')
  assert.equal(w.level, 'warn')
  assert.match(w.detail, /channels\/story\/rules\.md/)
  assert.match(w.fix, /yt channel link/)
  assert.equal(checkChannelRulesImport('story', '@/f/AGENTS.md\n@/f/channels/story/rules.md\n@AGENTS.md\n').level, 'ok')
  assert.equal(checkChannelRulesImport('agent-devlog', only).level, 'warn')
  assert.equal(checkChannelRulesImport('story', '@/f/AGENTS.md\n@/f/channels/agent-devlog/rules.md\n').level, 'warn')
  assert.equal(checkChannelRulesImport('story', null).level, 'warn')
})

test('channel-voice-import warns when the channel has a voice.md and the instructions do not import it', () => {
  const has = () => true
  const none = () => false
  const w = checkChannelVoiceImport('agent-devlog', '@/f/AGENTS.md\n@/f/channels/agent-devlog/rules.md\n@AGENTS.md\n', { exists: has })
  assert.equal(w.name, 'channel-voice-import')
  assert.equal(w.level, 'warn')
  assert.match(w.detail, /channels\/agent-devlog\/voice\.md/)
  assert.match(w.fix, /yt channel link/)
  assert.equal(checkChannelVoiceImport('agent-devlog', '@/f/channels/agent-devlog/voice.md\n', { exists: has }).level, 'ok')
  assert.equal(checkChannelVoiceImport('story', '@/f/AGENTS.md\n', { exists: none }).level, 'ok')
  assert.equal(checkChannelVoiceImport('agent-devlog', null, { exists: has }).level, 'warn')
  assert.equal(checkChannelVoiceImport(undefined, '', { exists: has }).level, 'warn')
})

test('a worktree nested in its own video folder: the main checkout\'s copy of the file is not a parent; others still fail', () => {
  const wt = '/v/gta6/.wt/city'
  const c = checkParentInstructions(wt, 'RT.md', (p) => p === '/v/gta6/RT.md', wt, '/v/gta6')
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /main checkout/)
  const above = checkParentInstructions(wt, 'RT.md', (p) => p === '/v/gta6/RT.md' || p === '/v/RT.md', wt, '/v/gta6')
  assert.equal(above.level, 'fail')
  assert.match(above.detail, /\/v\/RT\.md/)
  assert.doesNotMatch(above.detail, /\/v\/gta6\/RT\.md/)
  assert.equal(checkParentInstructions('/a/b', 'RT.md', (p) => p === '/a/RT.md', '/a/b', null).level, 'fail', 'not a worktree')
})

test('the screen recording probe runs and answers true or false, never throws (an unbound JXA call threw and warned falsely)', { skip: process.platform !== 'darwin' }, () => {
  const out = execFileSync('osascript', SCREEN_RECORDING_PROBE, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000 }).trim()
  assert.match(out, /^(true|false)$/)
})

import { checkResolveScript } from '../lib/checks.mjs'

test('the installed Resolve import script: current is ok, an old or missing copy says to reinstall and restart Resolve', () => {
  assert.equal(checkResolveScript({ state: 'current', file: '/s/yt_import.lua' }).level, 'ok')
  const old = checkResolveScript({ state: 'old', file: '/s/yt_import.lua' })
  assert.equal(old.level, 'warn')
  assert.match(old.detail, /differs from the foundation's copy/)
  assert.match(old.fix, /yt cut install-resolve, then restart Resolve/)
  const none = checkResolveScript({ state: 'missing', file: '/s/yt_import.lua' })
  assert.equal(none.level, 'warn')
  assert.match(none.fix, /yt cut install-resolve, then restart Resolve/)
})

test('checkDraftSpeech warns (never fails) when audio.music.draftSpeech is set', async () => {
  const { checkDraftSpeech } = await import('../lib/checks.mjs')
  assert.equal(checkDraftSpeech({ audio: { music: {} } }).level, 'ok')
  const w = checkDraftSpeech({ audio: { music: { draftSpeech: 'draft-speech.json' } } })
  assert.equal(w.level, 'warn')
  assert.match(w.detail, /not under the recorded voice/)
  assert.ok(w.fix)
})

test('checkMotionTrack: no environment, one without the CSRT tracker, and a good one', () => {
  const py = '/p/track/bin/python'
  const none = checkMotionTrack(py, { exists: () => false, canImport: () => true })
  assert.equal(none.level, 'warn')
  assert.equal(none.fix, TRACK_FIX)
  assert.equal(checkMotionTrack(py, { exists: () => true, canImport: () => false }).level, 'warn')
  assert.equal(checkMotionTrack(py, { exists: () => true, canImport: () => true }).level, 'ok')
})

test('checkVideoRules: ok with none, warns with the manual count, fails on a broken file', async () => {
  const { checkVideoRules } = await import('../lib/checks.mjs')
  assert.equal(checkVideoRules({ rules: [], problems: [] }).level, 'ok')
  assert.equal(checkVideoRules({ rules: [{ id: 'v1', kind: 'min-hold' }], problems: [] }).level, 'ok')
  const w = checkVideoRules({ rules: [{ id: 'v1', kind: 'min-hold' }, { id: 'v2', kind: 'manual' }, { id: 'v3', kind: 'manual' }], problems: [] })
  assert.equal(w.level, 'warn')
  assert.match(w.detail, /1 enforced by yt cut qa, 2 manual and not enforced \(v2, v3\)/)
  assert.equal(checkVideoRules({ rules: [], problems: ['bad'] }).level, 'fail')
})

test('checkRife warns with the install command when the pinned program is missing', async () => {
  const { checkRife } = await import('../lib/checks.mjs')
  assert.equal(checkRife([], '/x/rife-ncnn-vulkan').level, 'ok')
  const c = checkRife(['/x/rife-ncnn-vulkan is missing (yt rife install)'], '/x/rife-ncnn-vulkan')
  assert.equal(c.level, 'warn')
  assert.equal(c.fix, 'yt rife install')
})

test('checkYtdlp warns under 2026.12.12 and names brew for a Cellar path', async () => {
  const { checkYtdlp } = await import('../lib/checks.mjs')
  const old = checkYtdlp('2026.10.26', '/opt/homebrew/Cellar/yt-dlp/2026.10.26/bin/yt-dlp')
  assert.equal(old.level, 'warn')
  assert.match(old.fix, /brew upgrade yt-dlp/)
  assert.equal(checkYtdlp('2026.12.12', '/x/yt-dlp').level, 'ok')
  assert.equal(checkYtdlp('2027.1.3', '/x/yt-dlp').level, 'ok')
  assert.equal(checkYtdlp(null, null).level, 'warn')
})

test('refs doctor checks warn and never fail', async () => {
  const { checkParakeet, checkRefsKeys, checkFaceHelper } = await import('../lib/checks.mjs')
  assert.equal(checkParakeet(() => 0, () => true).level, 'ok')
  assert.match(checkParakeet(() => 1).fix, /uv tool install parakeet-mlx/)
  assert.equal(checkParakeet(() => { throw new Error('x') }).level, 'warn')
  assert.equal(checkParakeet(() => 0, () => false).level, 'warn')
  const keys = checkRefsKeys(({ service }) => service === 'supadata-api-key')
  assert.deepEqual(keys.map((k) => k.level), ['ok', 'warn'])
  assert.equal(checkFaceHelper(() => { throw new Error('swiftc not installed') }).level, 'warn')
  assert.equal(checkFaceHelper(() => '/bin/face').level, 'ok')
})

// The Resolve import, run by `yt build --resolve`: clicks Workspace > Scripts > <script> in DaVinci
// Resolve, waits for the script's report, and judges it (every clip online, every marker added). It
// needs Accessibility permission for the terminal. It launches Resolve when closed and stops playback (Resolve holds its
// menus while it plays). When any of that fails, the owner gets the manual steps and a plain line
// that Resolve does not have the new timeline yet. The parts that touch the machine are passed in
// (deps), so every path can be tested.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'

/** Workspace > Scripts > <name>, with or without the Utility submenu the App Store build adds. */
export const menuPaths = name => [
  `menu item "${name}" of menu 1 of menu item "Scripts" of menu 1 of menu bar item "Workspace" of menu bar 1`,
  `menu item "${name}" of menu 1 of menu item "Utility" of menu 1 of menu item "Scripts" of menu 1 of menu bar item "Workspace" of menu bar 1`,
]

/** The import script's key=value report. */
export function parseReport(text) {
  const kv = {}
  for (const line of String(text).split('\n')) {
    const i = line.indexOf('=')
    if (i > 0 && !(line.slice(0, i) in kv)) kv[line.slice(0, i)] = line.slice(i + 1)
  }
  const m = /^(\d+) of (\d+)$/.exec(kv.markers ?? '')
  return {
    project: kv.project ?? null, timeline: kv.timeline ?? null, error: kv.error ?? null, hookCheck: kv.hook_check ?? null,
    items: kv.items === undefined ? null : Number(kv.items), offline: kv.offline === undefined ? null : Number(kv.offline),
    markersAdded: m ? Number(m[1]) : null, markersOf: m ? Number(m[2]) : null,
    masterPreset: kv.master_preset ?? null, masterPresetName: kv.master_preset_name ?? null,
    lut: kv.lut ?? null, ...lutCounts(kv.lut_graded),
    width: kv.width === undefined ? null : Number(kv.width), height: kv.height === undefined ? null : Number(kv.height), sizeSet: kv.size_set ?? null,
  }
}

/** The LUT count "a of b" as { lutGraded, lutOf }, nulls when the report has none. */
function lutCounts(v) {
  const m = /^(\d+) of (\d+)$/.exec(v ?? '')
  return { lutGraded: m ? Number(m[1]) : null, lutOf: m ? Number(m[2]) : null }
}

/** One reminder line when Resolve did not set the terminal LUT on every clip it was meant for, else null. */
export function lutNote(r) {
  if (r.lutOf === null || r.lutGraded >= r.lutOf) return null
  return `LUT: Resolve set ${r.lut} on ${r.lutGraded} of ${r.lutOf} terminal clips; set it by hand on the Color page (docs/how-to/import-into-resolve.md)`
}

/** One reminder line when Resolve did not apply the master preset (refused, or no such call), else null. */
export function masterPresetNote(r) {
  if (r.masterPreset !== 'refused' && r.masterPreset !== 'missing') return null
  const why = r.masterPreset === 'refused' ? 'Resolve refused it' : 'this Resolve has no script call for it'
  return `Master preset: "${r.masterPresetName ?? 'yt master'}" was not applied to the new timeline (${why}); apply it by hand on the Fairlight page (docs/how-to/check-the-final-mix.md)`
}

/**
 * What is wrong with an import, from its report. expected: the timeline name this build made. size: the
 * { width, height } the timeline must have; a report from an older script with no size line is not judged.
 */
export function judgeReport(r, { expected = null, size = null } = {}) {
  const out = []
  if (size && r.width !== null && r.height !== null && (r.width !== size.width || r.height !== size.height)) out.push(`Resolve made the timeline ${r.width}x${r.height}, not ${size.width}x${size.height}`)
  if (expected && r.timeline && r.timeline !== expected) out.push(`Resolve imported "${r.timeline}", not "${expected}": another build took the import`)
  if (r.error) out.push(`Resolve said: ${r.error}`)
  if (!r.timeline) out.push('the report names no timeline')
  if (r.offline) out.push(`${r.offline} clip(s) are offline in Resolve`)
  if (r.markersOf !== null && r.markersAdded !== r.markersOf) out.push(`only ${r.markersAdded} of ${r.markersOf} markers were added`)
  if (r.hookCheck === 'FAIL') out.push('the hook audio check failed (resolve.hookAudioCheck)')
  return out
}

/** What the owner does by hand, and the plain line that Resolve has nothing new yet. */
export function manualSteps({ fcpxml, project, scriptName, why }) {
  return [
    `Resolve does not have the new timeline yet (${why}).`,
    'To import it by hand:',
    `  1. Open DaVinci Resolve and the project "${project}".`,
    `  2. File > Import > Timeline, and pick ${fcpxml}`,
    `  3. Workspace > Scripts > ${scriptName}, for the beat markers (or skip it; the clips are already in place).`,
  ]
}

/** The real machine: Resolve's process, System Events, the report file. */
export function machine(reportFile) {
  return {
    running: () => spawnSync('pgrep', ['-x', 'Resolve']).status === 0,
    accessible: () => {
      const r = spawnSync('osascript', ['-e', 'tell application "System Events" to get UI elements enabled'], { encoding: 'utf8' })
      return r.status === 0 && r.stdout.trim() === 'true'
    },
    // the click waits for the script and Resolve holds its menus during playback: run it detached
    click: path => {
      const child = spawn('osascript', ['-e', `tell application "System Events" to tell process "Resolve" to click ${path}`], { stdio: 'ignore', detached: true })
      child.unref()
      return child
    },
    // open the installed app (App Store build included: open -a finds it by name)
    launch: () => { spawnSync('open', ['-a', 'DaVinci Resolve']) },
    menuReady: () => spawnSync('osascript', ['-e', 'tell application "System Events" to tell process "Resolve" to get name of menu bar item "Workspace" of menu bar 1'], { encoding: 'utf8' }).status === 0,
    // Playback > Stop; a Resolve with another menu layout just errors, which is ignored
    stopPlayback: () => { spawnSync('osascript', ['-e', 'tell application "System Events" to tell process "Resolve" to click menu item "Stop" of menu 1 of menu bar item "Playback" of menu bar 1'], { stdio: 'ignore', timeout: 5000 }) },
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    now: () => Date.now(),
    reportMtime: () => (fs.existsSync(reportFile) ? fs.statSync(reportFile).mtimeMs : 0),
    readReport: () => fs.readFileSync(reportFile, 'utf8'),
  }
}

/**
 * Get Resolve ready to be clicked: running with its menu reachable, and not playing. A deps without launch/menuReady/stopPlayback
 * (older callers, tests) keeps the old rule: Resolve must already be running. Returns null when ready, else why not.
 * launchWaitSec bounds the wait for a launched Resolve to show its menu.
 */
export async function readyResolve(deps, { launchWaitSec = 90 } = {}) {
  if (!deps.running()) {
    if (!deps.launch) return 'DaVinci Resolve is not running: open it, then run yt build --resolve again'
    if (!deps.accessible()) return 'the terminal has no Accessibility permission: System Settings > Privacy & Security > Accessibility'
    deps.launch()
    const start = deps.now()
    let ready = false
    while (deps.now() - start < launchWaitSec * 1000) {
      if (deps.running() && deps.menuReady()) { ready = true; break }
      await deps.sleep(2000)
    }
    if (!ready) return `DaVinci Resolve was started but did not open its menu within ${launchWaitSec} s`
  }
  if (!deps.accessible()) return 'the terminal has no Accessibility permission: System Settings > Privacy & Security > Accessibility'
  // Resolve holds its menus while it plays, and its script API has no stop call: the Playback menu's Stop does it
  if (deps.stopPlayback) { await deps.stopPlayback(); await deps.sleep(500) }
  return null
}

/** spec: { fcpxml, project, scriptName, waitSec, expected }. Returns { ok, output, timeline?, notes? } (notes: lines the build prints in full). */
export async function runResolve(spec, deps) {
  const fail = (why, extra = []) => ({ ok: false, output: [...extra, ...manualSteps({ ...spec, why })].join('\n') })
  const notReady = await readyResolve(deps, { launchWaitSec: spec.launchWaitSec })
  if (notReady) return fail(notReady)
  const before = deps.reportMtime()
  let got = false
  let missing = 0
  for (const p of menuPaths(spec.scriptName)) {
    const child = deps.click(p)
    const start = deps.now()
    while (deps.now() - start < spec.waitSec * 1000) {
      await deps.sleep(2000)
      if (deps.reportMtime() > before) { got = true; break }
      if (child.exitCode !== null && child.exitCode !== 0) { missing++; break } // that menu path does not exist
    }
    if (got) break
  }
  if (!got && missing === menuPaths(spec.scriptName).length) {
    return fail(`Workspace > Scripts has no ${spec.scriptName}: run yt cut install-resolve in this video folder, then restart Resolve once`)
  }
  // timedOut: the click went out but no report came; the script may still run later
  if (!got) return { ...fail(`no report from the import script within ${spec.waitSec} s: is playback stopped, and is the script installed (yt cut install-resolve)?`), timedOut: true }
  await deps.sleep(1000) // let the script finish writing
  const text = deps.readReport()
  const r = parseReport(text)
  const problems = judgeReport(r, { expected: spec.expected ?? null, size: spec.size ?? null })
  if (problems.length) return fail(problems.join('; '), text.trim().split('\n'))
  const notes = [masterPresetNote(r), lutNote(r)].filter(Boolean)
  return { ok: true, output: [text.trim(), ...notes].join('\n'), timeline: r.timeline, notes }
}

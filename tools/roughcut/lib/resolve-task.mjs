// Run a one-off Lua task inside the open Resolve through the installed menu script (the same click
// the import uses). The menu script runs a waiting <outputBase>/next-<task>.lua instead of an import,
// once, and deletes it. Used by prune-resolve and the doctor smoke test. The machine parts are passed
// in (deps, as lib/resolve-click.mjs does), so the flow is testable without Resolve.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { installLut } from './lut.mjs'
import { luaString, resolveScriptDirs } from './resolve.mjs'
import { menuPaths, readyResolve } from './resolve-click.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
export const resolveDir = path.join(here, '..', 'resolve')

/** A JS value as a Lua literal (strings, numbers, booleans, arrays, plain objects). */
export function luaValue(v) {
  if (v === null || v === undefined) return 'nil'
  if (typeof v === 'string') return luaString(v)
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (Array.isArray(v)) return `{ ${v.map(luaValue).join(', ')} }`
  return `{ ${Object.entries(v).map(([k, x]) => `${k} = ${luaValue(x)}`).join(', ')} }`
}

// The script folder of the Resolve build on this Mac: the App Store sandbox when that build is installed.
function scriptDir(home) {
  const dirs = resolveScriptDirs(home)
  const appStore = fs.existsSync(path.dirname(path.dirname(path.dirname(dirs.appStore))))
  return { appStore, dir: appStore ? dirs.appStore : dirs.download }
}

/** The installed menu script's text, from the folder installMenuScript writes to, or null when there is none. */
export function installedScriptText(config, home = os.homedir()) {
  const file = path.join(scriptDir(home).dir, `${config.resolve.scriptName}.lua`)
  try { return fs.readFileSync(file, 'utf8') } catch { return null }
}

// the line install-resolve writes the hand-off path into; put back to the token, an installed copy reads like the source
const NEXT_LINE = /^local nextImport = "(?:[^"\\]|\\.)*"$/m
const sha = (text) => createHash('sha256').update(text).digest('hex')

/**
 * Whether an installed menu script's text is the foundation's yt_import.lua with only the hand-off path written in:
 * 'current', 'old' (any other difference: an install from an older foundation), or 'missing' (no text).
 */
export function scriptStateOf(text, source = fs.readFileSync(path.join(resolveDir, 'yt_import.lua'), 'utf8')) {
  if (text == null) return 'missing'
  return sha(String(text).replace(NEXT_LINE, 'local nextImport = "__NEXT_IMPORT__"')) === sha(source) ? 'current' : 'old'
}

/** The installed menu script against the foundation's copy: { state: 'current' | 'old' | 'missing', file } (yt doctor). */
export function installedScriptState(config, home = os.homedir()) {
  const file = path.join(scriptDir(home).dir, `${config.resolve.scriptName}.lua`)
  return { state: scriptStateOf(installedScriptText(config, home)), file }
}

/**
 * Install the menu script (the one the import uses) for the Resolve build on this Mac, and with resolve.lut.terminals on
 * the terminal-neutral LUT into that build's LUT folder (lut: its path, else null; lutKept: a different file was already there and
 * is kept). Returns what it did.
 */
export function installMenuScript(config, home = os.homedir()) {
  const { appStore, dir } = scriptDir(home)
  const src = fs.readFileSync(path.join(resolveDir, 'yt_import.lua'), 'utf8')
  const next = path.join(config.paths.outputBase, 'next-import.lua')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `${config.resolve.scriptName}.lua`), src.split('"__NEXT_IMPORT__"').join(luaString(next)))
  // what the installed script reads, so yt build can tell when a video writes its hand-off elsewhere
  fs.mkdirSync(path.join(home, 'Library', 'Caches', 'yt'), { recursive: true })
  fs.writeFileSync(path.join(home, 'Library', 'Caches', 'yt', 'resolve-handoff'), next + '\n')
  const lut = config.resolve?.lut?.terminals === true ? installLut({ home, appStore }) : null
  return { appStore, dir, next, lut: lut?.file ?? null, lutKept: lut?.kept ?? false }
}

/**
 * Run lua/<luaFile> with SPEC replaced by spec, as the task <task>. The Lua writes spec.report.
 * deps: { running, accessible, click, sleep, now, reportMtime, readReport, write, remove }.
 * Returns { ok, text?, why? }.
 */
export async function runTask({ task, luaFile, spec, config, waitSec = 120 }, deps) {
  if (!deps.launch && !deps.running()) return { ok: false, why: 'DaVinci Resolve is not running: open it, then run again' }
  const notReady = await readyResolve(deps, { launchWaitSec: config.resolve.launchWaitSec })
  if (notReady) return { ok: false, why: notReady }
  const taskFile = path.join(config.paths.outputBase, `next-${task}.lua`)
  const body = fs.readFileSync(path.join(resolveDir, luaFile), 'utf8')
  if (!body.includes('local spec = SPEC')) throw new Error(`${luaFile} has no SPEC line`)
  deps.write(taskFile, body.replace('local spec = SPEC', `local spec = ${luaValue(spec)}`))
  const before = deps.reportMtime()
  let got = false
  let missing = 0
  try {
    for (const p of menuPaths(config.resolve.scriptName)) {
      const child = deps.click(p)
      const start = deps.now()
      while (deps.now() - start < waitSec * 1000) {
        await deps.sleep(1500)
        if (deps.reportMtime() > before) { got = true; break }
        if (child.exitCode !== null && child.exitCode !== 0) { missing++; break }
      }
      if (got) break
    }
  } finally {
    deps.remove(taskFile)
  }
  if (!got && missing === menuPaths(config.resolve.scriptName).length) return { ok: false, why: `Workspace > Scripts has no ${config.resolve.scriptName}: run yt cut install-resolve, then restart Resolve once` }
  if (!got) return { ok: false, why: `timed out: no report within ${waitSec} s. Resolve is probably playing back or has a dialog open: stop playback, close any dialog, then run again. If it keeps happening, restart Resolve once after yt cut install-resolve` }
  await deps.sleep(500)
  return { ok: true, text: deps.readReport() }
}

/** The real machine, with the report file this task reads. */
export function realDeps(machine, reportFile) {
  return {
    ...machine(reportFile),
    write: (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) },
    remove: (f) => fs.rmSync(f, { force: true }),
  }
}

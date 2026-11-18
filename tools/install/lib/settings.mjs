// Puts the plugin into the runtime's user settings file: reads it, merges the two
// entries (see mergeUserSettings), backs the old file up and writes the result.
// The path comes from the caller, so tests use a temp file.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { mergeUserSettings } from './render.mjs'

// Returns { action: 'unchanged' | 'planned' | 'applied', before, after, backup }.
export function applyUserSettings({ path, repoRoot, dryRun = false, stamp = new Date().toISOString().replace(/[:.]/g, '-') }) {
  const before = existsSync(path) ? readFileSync(path, 'utf8') : null
  const { text, changed } = mergeUserSettings(before, repoRoot)
  if (!changed) return { action: 'unchanged', before, after: text, backup: null }
  if (dryRun) return { action: 'planned', before, after: text, backup: null }
  mkdirSync(dirname(path), { recursive: true })
  let backup = null
  if (before !== null) {
    backup = `${path}.yt-backup-${stamp}`
    copyFileSync(path, backup)
  }
  writeFileSync(path, text)
  return { action: 'applied', before, after: text, backup }
}

// The two entries this change touches, as text for a preview.
export function plannedEntries(repoRoot) {
  const o = JSON.parse(mergeUserSettings(null, repoRoot).text)
  return JSON.stringify(o, null, 2)
}

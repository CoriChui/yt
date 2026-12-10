// Rules for outward text: the runtime's name never appears, and no em-dashes.
// Positions are 1-based line and column.
import { rtPaths, runtimeName } from './foundation.mjs'

function positions(text, re) {
  const out = []
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    for (const m of line.matchAll(re)) out.push({ line: i + 1, col: m.index + 1 })
  })
  return out
}

// opts.allowVendorName: set for a video folder, where the product name is fine (owner, 2026-11-23: "drop the check").
// The private instructions file name still is not.
// One exception: the agent setting that keeps the instructions file out of a helper (agents/*.md frontmatter) has the
// runtime's name in its key, and there is no other way to write it. Only that whole line, as a setting, is let through.
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1)
export const helperSettingLine = () => new RegExp(`^omit${cap(runtimeName())}Md: (true|false)\\s*$`)

export function findBannedWord(text, opts = {}) {
  const word = opts.allowVendorName ? rtPaths().instructionsFileName.replace(/\./g, '\\.') : runtimeName()
  const setting = helperSettingLine()
  return positions(text, new RegExp(word, 'gi')).filter((p) => !setting.test(text.split('\n')[p.line - 1]))
}

export function findEmDashes(text) {
  return positions(text, /\u2014/g)
}

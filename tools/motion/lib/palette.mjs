import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Paths under tools/motion/hf/ that may hold colour literals: the 3D scene and its stage.
export const PALETTE_EXEMPT = Object.freeze(['IntoTheScreen/', '_shared/three-stage.js'])

const HEX = /(?<!&)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?!\w)/g
const FUNC = /\b(?:rgba?|hsla?)\(\s*[\d.][^)]*\)/g

/** Colour literals in `text`, with their 1-based line. Comment lines are skipped. */
export function colourLiterals(text) {
  const found = []
  text.split('\n').forEach((raw, i) => {
    const t = raw.trim()
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return
    for (const m of [...raw.matchAll(HEX), ...raw.matchAll(FUNC)].sort((a, b) => a.index - b.index)) found.push({ line: i + 1, literal: m[0] })
  })
  return found
}

function walk(dir, rel = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name.startsWith('.')) return []
    const r = rel + e.name
    if (e.isDirectory()) return walk(join(dir, e.name), r + '/')
    return /\.(mjs|js|html|css)$/.test(e.name) ? [r] : []
  })
}

/** One sentence per colour literal in the HyperFrames code under `hfDir`, exempt paths skipped. */
export function paletteProblems(hfDir, exempt = PALETTE_EXEMPT) {
  const out = []
  for (const rel of walk(hfDir).sort()) {
    if (exempt.some(x => (x.endsWith('/') ? rel.startsWith(x) : rel === x))) continue
    for (const { line, literal } of colourLiterals(readFileSync(join(hfDir, rel), 'utf8'))) {
      out.push(`${rel}:${line} ${literal}: take colours from the look (hf/_shared/look.mjs), never a literal`)
    }
  }
  return out
}

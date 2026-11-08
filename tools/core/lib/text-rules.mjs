// Rules for outward text: the runtime's name never appears, and no em-dashes.
// Positions are 1-based line and column.
import { runtimeName } from './foundation.mjs'

function positions(text, re) {
  const out = []
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    for (const m of line.matchAll(re)) out.push({ line: i + 1, col: m.index + 1 })
  })
  return out
}

export function findBannedWord(text) {
  return positions(text, new RegExp(runtimeName(), 'gi'))
}

export function findEmDashes(text) {
  return positions(text, /\u2014/g)
}

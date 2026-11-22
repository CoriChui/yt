// Reads the claim manifest, the moments and the cited files of a video folder and runs checkClaims.
// Shared by yt voice claims and yt cut honesty. No claim file means no claims: the lines are still
// listed as warnings when they state a number or a name.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { checkClaims } from './claims.mjs'

/** { beat label: voice line } of the voiced beats of a cut. */
export function cutLines(cut) {
  const out = {}
  for (const b of cut?.beats ?? []) if (b?.voice && String(b.voice).trim() && b.label) out[b.label] = String(b.voice).trim()
  return out
}

/** Returns { errors, warnings, claims, lines }. draft: the first-person check warns (checkClaims). */
export function runClaims(root, config, cut, { draft = false } = {}) {
  const file = resolve(root, expandHome(config.voice?.claims ?? 'voice-claims.json'))
  let claims = {}
  if (existsSync(file)) {
    try {
      claims = JSON.parse(readFileSync(file, 'utf8'))
    } catch (e) {
      return { errors: [`could not read ${file}: ${e.message}`], warnings: [], claims: {}, lines: {} }
    }
    const problems = validate('voice-claims', claims)
    if (problems.length) return { errors: problems.slice(0, 8).map((p) => p.replace(/^voice-claims\.json/, file)), warnings: [], claims: {}, lines: {} }
  }
  let moments = null
  const mf = resolve(root, 'moments', 'moments.json')
  if (existsSync(mf)) {
    try {
      moments = JSON.parse(readFileSync(mf, 'utf8'))
    } catch { /* unreadable moments count as none */ }
  }
  const readFile = (p) => {
    const f = resolve(root, expandHome(p))
    return existsSync(f) ? readFileSync(f, 'utf8') : null
  }
  const lines = cutLines(cut)
  return { ...checkClaims({ lines, claims, moments, readFile, config, draft }), claims, lines }
}

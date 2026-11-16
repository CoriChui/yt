// The QA rules that hold only for a Short (a portrait cut): only the owner's original recordings (no clip saved from a
// platform, no platform's watermark in a corner) and only the owner's own voice (no cloned reading). Run by qa.mjs
// shortsChecks on a portrait cut. Each check returns flags { beat, rule, severity, t?, evidence }; beat is a beat number.
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { sidecarFor } from '../../voice/lib/clone.mjs'

const real = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }
const inside = (file, dir) => {
  const rel = path.relative(dir, file)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * shorts-no-watermark, error: every media file of the cut sits under one of config.paths.raw (the recordings, casts and
 * voice folders, against the video root) or the video's output folder. A clip saved from somewhere else could be a
 * re-upload with another platform's watermark. One flag per media key, on the first beat that plays it (else beat 1).
 */
export function checkMediaOrigin(raw, { root, config }) {
  const dirs = [...(config.paths.raw ?? []).map((d) => real(path.resolve(root, expandHome(d)))), real(config.paths.output)]
  const names = [...(config.paths.raw ?? []), 'the output folder']
  const where = `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  const out = []
  for (const [key, p] of Object.entries(raw?.media ?? {})) {
    const file = real(path.resolve(root, expandHome(String(p))))
    if (dirs.some((d) => inside(file, d))) continue
    const i = (raw.beats ?? []).findIndex((b) => b?.src === key || b?.frame?.bottom?.src === key)
    out.push({ beat: i >= 0 ? i + 1 : 1, rule: 'shorts-no-watermark', severity: 'error', evidence: `media "${key}" is ${file}, outside ${where}; a Short uses only the original recordings` })
  }
  return out
}

/** The four corner boxes (fractions of the frame) the watermark check reads: 25% wide, 12% tall. */
export const CORNERS = [['top left', [0, 0, 0.25, 0.12]], ['top right', [0.75, 0, 0.25, 0.12]], ['bottom left', [0, 0.88, 0.25, 0.12]], ['bottom right', [0.75, 0.88, 0.25, 0.12]]]

/**
 * shorts-no-watermark, warn: corner OCR text that names a platform (config shorts.platformWords). cornerLines:
 * [{ beat, t, corner, text }] from the first, middle and last frame of each beat of the preview.
 */
export function checkCornerText(cornerLines, config) {
  const words = config.shorts.platformWords ?? []
  const out = []
  for (const c of cornerLines) {
    const low = String(c.text).toLowerCase()
    const hit = words.find((w) => low.includes(w.toLowerCase()))
    if (hit) out.push({ beat: c.beat, rule: 'shorts-no-watermark', severity: 'warn', t: c.t, evidence: `"${hit}" in the ${c.corner} corner at ${c.t.toFixed(1)} s: a platform's watermark?` })
  }
  return out
}

/**
 * shorts-no-synthetic, error, never waivable: the Short's reading (voice.file, and every piece of shorts/<name>/voice.json
 * { pieces: [{ file }] } that plan 3's yt shorts voice writes) has no clone sidecar that says clone: true. No reading yet:
 * nothing. Files are absolute.
 */
export function checkNoSynthetic({ voiceFile = null, pieces = [], exists = fs.existsSync, read = (f) => JSON.parse(fs.readFileSync(f, 'utf8')) }) {
  const out = []
  for (const f of [voiceFile, ...pieces].filter(Boolean)) {
    const sc = sidecarFor(f)
    let clone = false
    try { clone = exists(sc) && read(sc)?.clone === true } catch { clone = false }
    if (clone) out.push({ beat: 1, rule: 'shorts-no-synthetic', severity: 'error', evidence: `the Short's reading uses ${f}, a cloned voice; a Short is the owner's own voice only` })
  }
  return out
}

/** The reading of a Short: { voiceFile, pieces } from config voice.file (against the root) and <short dir>/voice.json. */
export function shortReading({ root, config, file }) {
  const voiceFile = config.voice?.file ? path.resolve(root, expandHome(config.voice.file)) : null
  const dir = path.dirname(path.resolve(file))
  let pieces = []
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'voice.json'), 'utf8'))
    pieces = (j.pieces ?? []).map((p) => p?.file).filter((f) => typeof f === 'string').map((f) => path.resolve(dir, expandHome(f)))
  } catch { /* no reading yet */ }
  return { voiceFile, pieces }
}

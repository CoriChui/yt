// What the timelines and the lists of a video point at.
import fs from 'node:fs'
import path from 'node:path'

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescape = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) => (name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))))
const decode = (s) => { try { return decodeURIComponent(s) } catch { return s } }

/** The files a timeline uses, as absolute paths: every file:// src in an fcpxml. */
export function timelineSources(xml) {
  const out = new Set()
  for (const m of xml.matchAll(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const url = unescape(m[1] ?? m[2])
    const f = /^file:\/\/(?:localhost)?(\/.*)$/.exec(url)
    if (f) out.add(path.normalize(decode(f[1])))
  }
  return [...out]
}

function* strings(v) {
  if (typeof v === 'string') yield v
  else if (Array.isArray(v)) for (const x of v) yield* strings(x)
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { yield k; yield* strings(x) }
}

const stat = (p) => { try { return fs.statSync(p) } catch { return null } }

/**
 * Every string in `values` that names a file or a folder on disk, tried against each of `bases` (absolute folders) and the
 * home folder: { files, dirs } as absolute paths. A numbered pattern (f%04d.png) names its folder.
 */
export function references(values, bases, home) {
  const files = new Set()
  const dirs = new Set()
  for (const raw of new Set(strings(values))) {
    if (!raw || raw.length > 1024 || /[\n\0]/.test(raw)) continue
    const s = raw.startsWith('file:') ? decode(raw.replace(/^file:(\/\/(localhost)?(?=\/))?/, '')) : raw
    const from = s.startsWith('~/') ? [path.join(home, s.slice(2))] : path.isAbsolute(s) ? [s] : bases.map((b) => path.join(b, s))
    for (const p of from) {
      if (/%0?\d*d/.test(p)) { if (stat(path.dirname(p))?.isDirectory()) dirs.add(path.dirname(p)); continue }
      const st = stat(p)
      if (st?.isFile()) files.add(path.normalize(p))
      else if (st?.isDirectory()) dirs.add(path.normalize(p).replace(/\/$/, ''))
    }
  }
  return { files, dirs }
}

/** The strings of a list's text: parsed, or when it is not JSON every quoted piece of it. null when it is not JSON and has to be. */
export function listValues(text, strict) {
  try { return JSON.parse(text) } catch { return strict ? null : [...text.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1] ?? m[2]) }
}

// What happens to each file of an output folder: uploaded or not, removed or not, and why. Unsure means upload.
import path from 'node:path'

import { same, within } from './scan.mjs'

// the only files known to be rebuildable, by the names the preview and the caption renderer give them
const MADE = [
  [/^preview\/parts\/([0-9a-f]{16}\.(mov|mp4)|joined\.(mov|mp4)|(music|sfx)-bed(-nocues)?\.wav)$/, 'a piece of the preview'],
  [/^preview\/captions-overlay(-[0-9a-f]{8})?\.mov$/, 'a caption overlay'],
]
export const MEDIA = /\.(mp4|mov|mkv|webm|wav|aif|aiff|m4a|mp3|aac|flac|png|jpe?g|webp)$/i
const CODE = /\.(m?[jt]sx?|cjs|py|rb|rs|go|swift|sh|css|scss|html?|svg|vue|glsl|lua)$/i
const KEY_FILE = /\.(pem|key|p12|pfx|keychain(-db)?|kdbx|ppk)$|^id_(rsa|ed25519|ecdsa|dsa)/i
const STRONG = new Set(['secret', 'secrets', 'credential', 'credentials', 'cred', 'creds', 'password', 'passwords', 'passwd', 'apikey', 'apikeys'])
const WEAK = new Set(['key', 'keys', 'token', 'tokens', 'auth', 'oauth', 'cookie', 'cookies', 'env', 'adc', 'session', 'sessions'])
const PAIRS = /\b(storage state|service account|private key|access key|api key)\b/

const parts = (rel) => rel.split('/')
export const hidden = (rel) => parts(rel).some((s) => s.startsWith('.'))
const inPackages = (rel) => { const p = parts(rel); const i = p.indexOf('node_modules'); return i >= 0 && i < p.length - 1 && !p.slice(0, i).some((s) => s.startsWith('.')) }

/** A file whose name, or the name of a folder it is in, says it holds a key. Media never does; source code only on a strong word. */
export function keyLike(rel) {
  if (MEDIA.test(rel)) return false
  return parts(rel).some((s) => {
    if (KEY_FILE.test(s)) return true
    const words = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    return words.some((x) => STRONG.has(x) || (!CODE.test(rel) && WEAK.has(x))) || (!CODE.test(rel) && PAIRS.test(words.join(' ')))
  })
}

/** The folder a rel is in, with shorts/<name>/ taken off: "preview", "motion", ... */
const place = (rel) => { const p = parts(rel); return (p[0] === 'shorts' && p.length > 2 ? p.slice(2) : p).join('/') }
const toolMade = (rel) => MADE.find(([re]) => re.test(place(rel)))?.[1] ?? null

// what a finals-only archive keeps: the shipped exports, the packaging and the ship and reading records
const FINAL = [
  [/^export\/[^/]+$/, 'a final export'],
  [/^(packaging|reels)\/.+$/, 'packaging'],
  [/^measure\/.+$/, 'a ship or reading record'],
]
const finalOf = (rel) => FINAL.find(([re]) => re.test(place(rel)))?.[1] ?? null

/**
 * files: scan()'s. timeline: Map of same(rel) -> why for what the timelines use, the finals and the reports. refs: { files,
 * dirs } of same(rel) that the lists name. known: Set of same(rel) an earlier push put in the bucket. cfg: { keep,
 * keepShorts }. keptByShort: Set of same(rel) a kept Short uses. Returns [{ ...file, upload, remove, keep, why }]
 * in the same order.
 */
export function classify({ files, timeline, refs, cfg, known = new Set(), keptByShort = new Set() }) {
  const keep = (cfg.keep ?? []).map((k) => same(clean(k)))
  const shorts = (cfg.keepShorts ?? []).map((n) => same(`shorts/${n}`))
  const kept = (s) => keptByShort.has(s) || [...keep, ...shorts].some((k) => within(s, k))
  // a list that names the output folder, preview/ or its parts/ says nothing about the files in it
  const folders = [...refs.dirs].filter((d) => d && !/^(preview(\/parts)?)?$/.test(place(d)) && !/^shorts(\/[^/]+(\/preview(\/parts)?)?)?$/.test(d))
  return files.map((f) => {
    const s = same(f.rel)
    const label = (upload, remove, why) => ({ ...f, upload, remove, keep: kept(s), why, ...(kept(s) ? { remove: false } : {}) })
    const packages = inPackages(f.rel)
    if (f.link) return packages ? label(false, true, 'installed package') : label(false, false, 'a link')
    if (/[\n\r]/.test(f.rel)) return label(false, false, 'a line break in its name')
    if (f.locked) return label(!cfg.finalsOnly && !hidden(f.rel) && !keyLike(f.rel), false, 'locked (uchg), ask the owner')
    if (cfg.finalsOnly) {
      if (keyLike(f.rel)) return label(false, false, 'looks like a key, never uploaded')
      const final = packages ? null : finalOf(f.rel)
      if (final && !hidden(f.rel)) return { ...f, upload: true, remove: false, keep: true, why: final }
      return label(kept(s) && !hidden(f.rel), true, packages ? 'installed package' : hidden(f.rel) ? 'finals only: hidden, deleted' : 'finals only: not a final, deleted')
    }
    const used = timeline.get(s) ?? (refs.files.has(s) || folders.some((d) => within(s, d)) ? 'named in a list' : known.has(s) ? 'archived before' : null)
    if (packages && !used) return label(false, true, 'installed package')
    if (hidden(f.rel)) return parts(f.rel).at(-1) === '.DS_Store' ? label(false, true, 'Finder settings') : label(false, false, 'hidden, never uploaded')
    if (keyLike(f.rel)) return label(false, false, 'looks like a key, never uploaded')
    if (used) return label(true, true, used)
    const made = toolMade(f.rel)
    return made ? label(false, true, made) : label(true, true, 'not shown to be rebuildable')
  })
}

/** A keep path as given: no ./ and no trailing slash. Absolute or climbing paths throw. */
export function clean(p) {
  const c = path.posix.normalize(String(p)).replace(/\/+$/, '')
  if (!c || c === '.' || path.posix.isAbsolute(c) || within(c, '..')) throw new Error(`"${p}" is not a path inside the output folder`)
  return c
}

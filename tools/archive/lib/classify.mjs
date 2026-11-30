// What happens to each file of an output folder: uploaded or not, removed or not, and why. Unsure means upload.
import path from 'node:path'

import { filmOf, filmsNear, sequences } from './frames.mjs'
import { same, within } from './scan.mjs'

// folders the yt tools fill again from the video's lists, at the top or in shorts/<name>/; only their media is rebuildable
export const PLACES = new Set(['preview', 'build', 'silent', 'retimed', 'storyboard'])
const MEDIA = /\.(mp4|mov|mkv|webm|wav|aif|aiff|m4a|mp3|aac|flac|png|jpe?g|webp|log)$/i
const KEY_LIKE = /\.(pem|key|p12|pfx|keychain|kdbx|ppk)$|(^|[._-])(api[_-]?key|keys?|secrets?|tokens?|credentials?|passwords?|cookies?|env)([._-]|$)|^id_(rsa|ed25519|ecdsa)/i

const parts = (rel) => rel.split('/')
const hidden = (rel) => parts(rel).some((s) => s.startsWith('.'))
const inPackages = (rel) => { const p = parts(rel); const i = p.indexOf('node_modules'); return i >= 0 && i < p.length - 1 && !p.slice(0, i).some((s) => s.startsWith('.')) }
export const keyLike = (rel) => !MEDIA.test(rel) && KEY_LIKE.test(path.posix.basename(rel))

/** The folder a rel is in, with shorts/<name>/ taken off: "preview", "motion", ... */
const place = (rel) => { const p = parts(rel); return (p[0] === 'shorts' && p.length > 2 ? p.slice(2) : p) }

function toolMade(rel) {
  const p = place(rel)
  if (p.length < 2 || !MEDIA.test(rel)) return null
  // the build's own files: its logs and the two folders it cuts sound into; a script somebody put under build/ is not one
  if (p[0] === 'build' && !(p.length === 2 ? /\.log$/i.test(rel) : ['clip-sound', 'music'].includes(p[1]))) return null
  if (PLACES.has(p[0])) return `${p[0]}: made again by the build`
  if (p[0] === 'motion' && /\.draft\./.test(p[p.length - 1])) return 'motion draft'
  return null
}

/**
 * files: scan()'s. timeline: Map of same(rel) -> why for what the timelines use, the finals and the reports. refs: { files,
 * dirs } of same(rel) that the lists name. cfg: { keep, keepShorts, rebuildable }. keptByShort: Set of same(rel) a kept
 * Short uses. film(seq, films) -> rel or null. Returns [{ ...file, upload, remove, keep, why }] in the same order.
 */
export function classify({ files, timeline, refs, cfg, keptByShort = new Set(), abs, film = (seq, films) => filmOf(seq, films, abs) }) {
  const keep = (cfg.keep ?? []).map((k) => same(clean(k)))
  const owners = (cfg.rebuildable ?? []).map((k) => same(clean(k)))
  const shorts = (cfg.keepShorts ?? []).map((n) => same(`shorts/${n}`))
  const kept = (s) => keptByShort.has(s) || [...keep, ...shorts].some((k) => within(s, k))
  // a list that names a whole tool place or the output folder itself says nothing about its files
  const folders = [...refs.dirs].filter((d) => d && !(place(d).length === 1 && PLACES.has(place(d)[0])) && !/^shorts(\/[^/]+)?$/.test(d))
  const out = files.map((f) => {
    const s = same(f.rel)
    const label = (upload, remove, why) => ({ ...f, upload, remove, why })
    if (f.link) return inPackages(f.rel) ? label(false, true, 'installed package') : label(false, false, 'a link')
    if (/[\n\r]/.test(f.rel)) return label(false, false, 'a line break in its name')
    if (inPackages(f.rel)) return label(false, true, 'installed package')
    if (hidden(f.rel)) return parts(f.rel).at(-1) === '.DS_Store' ? label(false, true, 'Finder settings') : label(false, false, 'hidden, never uploaded')
    if (keyLike(f.rel)) return label(false, false, 'looks like a key, never uploaded')
    if (timeline.has(s)) return label(true, true, timeline.get(s))
    if (refs.files.has(s) || folders.some((d) => within(s, d))) return label(true, true, 'named in a list')
    if (owners.some((o) => within(s, o))) return label(false, true, 'the owner called it rebuildable')
    const made = toolMade(f.rel)
    if (made) return label(false, true, made)
    return label(true, true, 'not shown to be rebuildable')
  })
  const open = out.filter((f) => f.upload && f.why === 'not shown to be rebuildable')
  const byRel = new Map(out.map((f) => [f.rel, f]))
  const films = out.filter((f) => f.upload)
  for (const seq of sequences(open)) {
    const f = film(seq, filmsNear(films, seq.dir))
    if (f) for (const rel of seq.files) Object.assign(byRel.get(rel), { upload: false, why: `frames of ${f}` })
  }
  for (const f of out) {
    f.keep = kept(same(f.rel))
    if (f.keep) f.remove = false
  }
  return out
}

/** A keep or rebuildable path as given: no ./ and no trailing slash. Absolute or climbing paths throw. */
export function clean(p) {
  const c = path.posix.normalize(String(p)).replace(/\/+$/, '')
  if (!c || c === '.' || path.posix.isAbsolute(c) || within(c, '..')) throw new Error(`"${p}" is not a path inside the output folder`)
  return c
}

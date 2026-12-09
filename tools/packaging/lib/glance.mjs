// The first-glance strip: every thumbnail candidate's image (its sketch, else its frame) at phone size, next to real
// thumbnails from the same search. yt packaging glance renders it (glance-render.mjs); this file holds the pure parts the
// judgment check shares: which image each candidate has, its hash, the competitor thumbnails, and whether
// packaging/glance.json still matches the images on disk. Reads files, never writes, never throws on a broken file.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

import { hashOf } from '../../rules/lib/options.mjs'

export const GLANCE_JSON = join('packaging', 'glance.json')
export const GLANCE_PNG = join('packaging', 'glance.png')
export const GLANCE_DIR = join('packaging', 'glance')
export const GLANCE_HOW = 'run yt packaging glance, then the yt:judge agent for the packaging step reads packaging/glance.png'
/** The sizes on the strip: a phone's home feed and a phone's search and suggested list. */
export const SIZES = [{ width: 320, height: 180 }, { width: 168, height: 94 }]
/** Where yt outliers puts its thumbnails, searched in this order. */
export const COMPETITOR_DIRS = [join('hook', 'outliers'), join('packaging', 'outliers'), 'outliers']

const IMAGE = /\.(png|jpe?g|webp)$/i
const arr = (v) => (Array.isArray(v) ? v : [])
const json = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** The first 16 hex of the sha256 of a file's bytes, or null when it can't be read. */
export function fileHash(file) {
  try {
    return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16)
  } catch {
    return null
  }
}

const inFolder = (root, p) => (isAbsolute(p) ? p : resolve(root, p))

/** Image paths written in a thumbnail idea's text that exist in the video folder, sketches first. */
function pathsInText(root, text) {
  const found = [...String(text ?? '').matchAll(/[\w./-]+\.(?:png|jpe?g|webp)\b/gi)].map((m) => m[0].replace(/^\.\//, ''))
  const real = [...new Set(found)].filter((p) => existsSync(inFolder(root, p)))
  return [...real.filter((p) => /sketch/i.test(p)), ...real.filter((p) => !/sketch/i.test(p))]
}

/**
 * The image of every thumbnail candidate: [{ id, index, rel, file, from, hash, problem }]. from: sketch or frame (the
 * fields of the same name), idea (a path named in the idea text, the fallback for files written before the fields
 * existed), or null when the candidate has no image. problem: a sketch or frame named but not on disk.
 */
export function thumbnailImages(root, doc) {
  return arr(doc?.thumbnails).map((t, k) => {
    const base = { id: `thumbnail-${k + 1}`, index: k + 1, rel: null, file: null, from: null, hash: null, problem: null }
    for (const field of ['sketch', 'frame']) {
      const p = t?.[field]
      if (typeof p !== 'string' || !p) continue
      const file = inFolder(root, p)
      if (!existsSync(file)) return { ...base, problem: `${base.id}: its ${field} ${p} is not there` }
      return { ...base, rel: p, file, from: field, hash: fileHash(file) }
    }
    const [p] = pathsInText(root, t?.idea)
    if (!p) return base
    const file = inFolder(root, p)
    return { ...base, rel: p, file, from: 'idea', hash: fileHash(file) }
  })
}

/** The hash of the set of images as the glance saw them: ids, paths and file hashes, in candidate order. */
export const glanceStamp = (images) => hashOf(images.map((i) => [i.id, i.rel, i.hash]))

/**
 * Real thumbnails from the same search: { from, items: [{ id, rank, file }], looked }. from is the folder (relative to the
 * video folder) they came from, null when none was found; items are ranked by outliers.json when it is there.
 */
export function competitors(root, { max = 9 } = {}) {
  const config = json(join(root, 'hook', 'outliers.config.json'))
  const dirs = [...COMPETITOR_DIRS]
  if (typeof config?.out === 'string' && config.out) {
    const own = relative(root, resolve(root, 'hook', config.out))
    if (!dirs.includes(own)) dirs.unshift(own)
  }
  for (const dir of dirs) {
    const thumbs = join(root, dir, 'thumbs')
    if (!existsSync(thumbs)) continue
    let names = []
    try {
      names = readdirSync(thumbs).filter((n) => IMAGE.test(n)).sort()
    } catch {
      continue
    }
    if (!names.length) continue
    const ranked = arr(json(join(root, dir, 'outliers.json'))).filter((o) => o && typeof o.id === 'string').sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9))
    const byId = new Map(names.map((n) => [n.replace(IMAGE, ''), n]))
    const order = ranked.length ? ranked.filter((o) => byId.has(o.id)).map((o) => ({ id: o.id, rank: o.rank ?? null })) : [...byId.keys()].map((id) => ({ id, rank: null }))
    const items = order.slice(0, max).map((o) => ({ ...o, file: join(thumbs, byId.get(o.id)) }))
    if (items.length) return { from: dir, items, looked: dirs }
  }
  return { from: null, items: [], looked: dirs }
}

/**
 * Whether packaging/glance.json matches the thumbnail images as they are now. state: none (no candidate has an image, so
 * no glance is needed), missing, stale (an image was added, changed or removed since) or fresh. problems: lines to print,
 * empty only for none and fresh. images: thumbnailImages. stamp: the current images' stamp.
 */
export function glanceStatus(root, doc) {
  const images = thumbnailImages(root, doc)
  const named = images.filter((i) => i.problem).map((i) => i.problem)
  const withImage = images.filter((i) => i.rel)
  const stamp = glanceStamp(images)
  if (!withImage.length) return { state: named.length ? 'stale' : 'none', problems: named, images, stamp }
  const file = join(root, GLANCE_JSON)
  if (!existsSync(file)) return { state: 'missing', problems: [...named, `no packaging/glance.json for the thumbnail images (${withImage.map((i) => i.id).join(', ')}): ${GLANCE_HOW}`], images, stamp }
  const g = json(file)
  if (!g || typeof g.stamp !== 'string') return { state: 'stale', problems: [...named, `packaging/glance.json cannot be read: ${GLANCE_HOW}`], images, stamp }
  if (g.stamp !== stamp || !existsSync(join(root, GLANCE_PNG))) {
    const was = new Map(arr(g.thumbnails).map((t) => [t?.id, t]))
    const changed = images.filter((i) => (was.get(i.id)?.hash ?? null) !== i.hash || (was.get(i.id)?.source ?? null) !== i.rel).map((i) => i.id)
    const what = !existsSync(join(root, GLANCE_PNG)) ? 'packaging/glance.png is gone' : `the thumbnail images changed after the glance (${changed.join(', ') || 'their order'})`
    return { state: 'stale', problems: [...named, `${what}: ${GLANCE_HOW}`], images, stamp }
  }
  return { state: named.length ? 'stale' : 'fresh', problems: named, images, stamp }
}

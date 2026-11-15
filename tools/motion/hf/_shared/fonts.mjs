// The faces a HyperFrames shot draws with. Each is a full upstream variable font under ./fonts/, with its OFL licence
// beside it. fonts.json was measured once with fontTools from the downloaded release files (name table, wght axis,
// cmap, mean advance of `ratioSample` at `ratioWeight` and, for a face with a width axis, at `useStretch`); nothing in it is typed by hand. A shot draws only the first family of a font
// stack and only when it is one of these faces, so a page never falls back to a system face without saying so.
import fs from 'node:fs'

const FONTS = new URL('./fonts/', import.meta.url)
const data = JSON.parse(fs.readFileSync(new URL('./fonts/fonts.json', import.meta.url), 'utf8'))

/** @typedef {{ family: string, style: 'normal' | 'italic', file: string, weight: [number, number], stretch?: [number, number], useStretch?: number, weights?: number[], version: string, copyright: string, licence: string, licenceUrl: string, source: { release: string, tag: string, url: string, archiveSha256: string, path: string, downloaded: string }, sha256: string, covers: [number, number][], ratio: number, ratioWeight: number }} Face */

/** @type {Face[]} */
export const FACES = data.faces
export const RATIO_SAMPLE = data.ratioSample

const names = (faces = FACES) => [...new Set(faces.map(f => f.family))].join(', ')
const firstFamily = stack => String(stack ?? '').split(',')[0].trim().replace(/^(['"])(.*)\1$/, '$2').trim()

/**
 * The face a font stack draws with: its first family in `style` ('normal' or 'italic'), which must be embedded. `key` is
 * the look.motion key it came from.
 */
export function faceOf(stack, key, style = 'normal') {
  const first = firstFamily(stack).toLowerCase()
  const family = FACES.filter(f => f.family.toLowerCase() === first)
  if (!family.length) throw new Error(`look.motion.${key} is "${stack}": a HyperFrames shot draws only the embedded faces (${names()}). Put one of them first.`)
  const face = family.find(f => f.style === style)
  if (!face) throw new Error(`look.motion.${key} is "${stack}": ${family[0].family} is embedded only ${family.map(f => (f.style === 'normal' ? 'upright' : f.style)).join(' and ')}; the ${style} faces are ${names(FACES.filter(f => f.style === style))}.`)
  return face
}

/** The font files a page ships, keyed by the path the page loads them from. */
export function fontFiles() {
  return Object.fromEntries(FACES.map(f => [`fonts/${f.file}`, fs.readFileSync(new URL(f.file, FONTS))]))
}

const FORMAT = { '.woff2': 'woff2', '.woff': 'woff', '.ttf': 'truetype', '.otf': 'opentype' }

/** One @font-face per embedded face, loaded from ./fonts/ next to the page. */
export function fontCss() {
  return FACES.map(f => {
    const format = FORMAT[f.file.slice(f.file.lastIndexOf('.'))]
    const stretch = f.stretch ? `font-stretch:${f.stretch[0]}% ${f.stretch[1]}%;` : ''
    return `@font-face{font-family:'${f.family}';src:url(./fonts/${f.file}) format('${format}');font-weight:${f.weight[0]} ${f.weight[1]};${stretch}font-style:${f.style};font-display:block}`
  }).join('\n')
}

const covered = (cp, ranges) => {
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const [a, b] = ranges[mid]
    if (cp < a) hi = mid - 1
    else if (cp > b) lo = mid + 1
    else return true
  }
  return false
}

/** The characters of `text` that `face` does not draw, each once, in the order they first appear. Whitespace is ignored. */
export function missingGlyphs(text, face) {
  const out = []
  for (const ch of String(text)) {
    if (/\s/u.test(ch) || out.includes(ch)) continue
    if (!covered(ch.codePointAt(0), face.covers)) out.push(ch)
  }
  return out
}

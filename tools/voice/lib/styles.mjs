// Voice styles: one reusable voice for the script writer and the voice checks (docs/explanation/voice-styles.md).
// A style is voice-styles/<id>/ in the repo (style.json, rules.md, moves.md, patterns.md, lexicon.json; no quotes) and
// <outputBase>/voice-styles/<id>/ outside it (bank.json and research/, where quotes may be). style.json can point a part
// elsewhere: the agent-devlog style keeps today's channel files where they are.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { validate } from '../../core/lib/validate.mjs'

export const STYLES_DIR = 'voice-styles'
export const PARTS = ['rules', 'moves', 'patterns', 'lexicon']
const FILE = { rules: 'rules.md', moves: 'moves.md', patterns: 'patterns.md', lexicon: 'lexicon.json' }
export const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

const dirOf = (foundationRoot, id) => join(foundationRoot, STYLES_DIR, id)

function load(id, foundationRoot) {
  const file = join(dirOf(foundationRoot, id), 'style.json')
  if (!existsSync(file)) throw new Error(`no voice style "${id}" (${file})`)
  let style
  try {
    style = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`${file}: not valid JSON: ${e.message}`)
  }
  const bad = validate('voice-style', style).map((m) => m.replace(/^voice-style\.json/, `voice-style ${file}`))
  if (bad.length) throw new Error(bad.slice(0, 6).join('\n'))
  if (style.id !== id) throw new Error(`${file}: its id "${style.id}" is not its folder "${id}"`)
  return style
}

/** Every style folder, sorted by id: [{ id, style, problems }]. A broken one has style null and its problem lines. */
export function listStyles({ foundationRoot = FOUNDATION_ROOT } = {}) {
  const dir = join(foundationRoot, STYLES_DIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'style.json')))
    .map((d) => d.name)
    .sort()
    .map((id) => {
      try {
        return { id, style: load(id, foundationRoot), problems: [] }
      } catch (e) {
        return { id, style: null, problems: e.message.split('\n') }
      }
    })
}

/** One style, checked. Throws one clear line (or a few schema lines). */
export function readStyle(id, { foundationRoot = FOUNDATION_ROOT } = {}) {
  if (!ID.test(String(id ?? ''))) throw new Error(`"${id}" is not a style id (lower case words joined by -)`)
  return load(id, foundationRoot)
}

/** A path inside root, or a throw: a style never names a file outside the foundation or the output base. */
function inside(root, rel, what) {
  const p = resolve(root, rel)
  const r = relative(root, p)
  if (!r || r.startsWith('..') || isAbsolute(r)) throw new Error(`${what} "${rel}" leaves ${root}`)
  return p
}

/** The full path of every part: { dir, rules, moves, patterns, lexicon, data, bank, passages, calibration, research }. */
export function styleFiles(style, { foundationRoot = FOUNDATION_ROOT, outputBase }) {
  const dir = dirOf(foundationRoot, style.id)
  const data = join(outputBase, STYLES_DIR, style.id)
  const out = { dir, data, research: join(data, 'research') }
  for (const part of PARTS) out[part] = style.files?.[part] ? inside(foundationRoot, style.files[part], `${style.id}: files.${part}`) : join(dir, FILE[part])
  out.bank = style.bank ? inside(outputBase, style.bank, `${style.id}: bank`) : join(data, 'bank.json')
  out.calibration = join(data, 'calibration.json')
  out.passages = style.passages ? inside(outputBase, style.passages, `${style.id}: passages`) : join(data, 'passages.json')
  return out
}

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** The style the video itself picked in its own video.json (never one a channel config sets), or null. */
export function pickedStyle(root) {
  if (!root) return null
  const s = readJson(join(root, 'video.json'))?.voice?.style
  return typeof s === 'string' && s ? s : null
}

/** Why a video is already past the script, or null: a draft, voice lines after the planned first one, a free take, a voice file. */
export function pastScript(root, config) {
  if (!root) return 'no video folder'
  if (existsSync(join(root, 'voice-draft.json'))) return 'it has a voice-draft.json'
  const beats = readJson(join(root, 'cut.json'))?.beats
  if (Array.isArray(beats) && beats.slice(1).some((b) => String(b?.voice ?? '').trim())) return 'its cut has voice lines'
  if (config?.voice?.file) return 'it has a voice.file'
  if (config?.paths?.output && existsSync(join(config.paths.output, 'audio', 'voice-free.map.json'))) return 'it has a free take'
  return null
}

const ids = (foundationRoot) => listStyles({ foundationRoot }).filter((s) => s.style).map((s) => s.id)
export const pickHow = (foundationRoot = FOUNDATION_ROOT) =>
  `the styles are ${ids(foundationRoot).join(', ') || 'none yet'}: show yt voice style list in full, then yt voice style pick <id> --words "<the owner's words>"`

/**
 * Which style a video uses: { id, style, source, note }. source: picked (its own voice.style), unknown (a pick that is not a
 * style here), before (no pick and past the script: the style named like the channel when there is one, else none and
 * the channel's own files as before styles), none (no pick, not past the script: the owner picks first).
 */
export function videoStyle({ root, config, foundationRoot = FOUNDATION_ROOT }) {
  const picked = pickedStyle(root)
  if (picked) {
    try {
      return { id: picked, style: readStyle(picked, { foundationRoot }), source: 'picked', note: null }
    } catch (e) {
      const why = existsSync(join(dirOf(foundationRoot, picked), 'style.json')) ? e.message.split('\n')[0] : `voice.style "${picked}" is not a style here`
      return { id: picked, style: null, source: 'unknown', note: `${why}; ${pickHow(foundationRoot)}` }
    }
  }
  const past = pastScript(root, config)
  if (past) {
    const id = config?.channel?.id
    const style = id && ids(foundationRoot).includes(id) ? readStyle(id, { foundationRoot }) : null
    const note = style
      ? `no voice style picked: using ${id}, the channel's style from before styles (yt voice style pick <id> to change)`
      : 'no voice style picked: drafted before styles, with the channel\'s own voice files'
    return { id: style ? id : null, style, source: 'before', note }
  }
  return { id: null, style: null, source: 'none', note: `pick a voice style first: ${pickHow(foundationRoot)}` }
}

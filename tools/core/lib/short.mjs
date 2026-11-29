// The Short context. A cut list at <video>/shorts/<name>/cut.json is a Short: it builds into its own
// output folder at its own size, with its own story thresholds, captions, voice, approvals and claim file, so no
// output of the long video is ever overwritten. Every entry point that takes a cut list applies
// listConfig right after it knows the list file; the rest of the code reads config as before.
import fs from 'node:fs'
import path from 'node:path'

import { deepMerge, setConfigRoot } from './project.mjs'

export const SHORT_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/
export const SHORT_VOICE = 'voice.wav'

/** A path with symlinks resolved in the part that exists, so a video folder reached through a link still matches. */
function realish(p) {
  let head = path.resolve(p)
  const tail = []
  while (!fs.existsSync(head)) {
    const up = path.dirname(head)
    if (up === head) return path.resolve(p)
    tail.unshift(path.basename(head))
    head = up
  }
  return path.join(fs.realpathSync.native(head), ...tail)
}

/**
 * The list a command takes when none is named: inside shorts/<name>/ (or deeper) with a cut.json there, that Short's
 * cut.json; anywhere else, the long cut at the video root.
 */
export function defaultList(root, cwd) {
  const rel = path.relative(realish(root), realish(cwd))
  const parts = rel.split(path.sep)
  if (parts[0] === 'shorts' && parts[1] && !rel.startsWith('..')) {
    const f = path.join(path.resolve(root), 'shorts', parts[1], 'cut.json')
    if (fs.existsSync(f)) return f
  }
  return path.join(path.resolve(root), 'cut.json')
}

/**
 * The Short a list file is, or null. A Short is exactly <root>/shorts/<name>/cut.json.
 * Throws when the folder name is not lowercase letters, digits and dashes.
 */
export function shortOf(file, root) {
  const rel = path.relative(realish(root), realish(file))
  const parts = rel.split(path.sep)
  if (parts.length !== 3 || parts[0] !== 'shorts' || parts[2] !== 'cut.json') return null
  const name = parts[1]
  if (!SHORT_NAME.test(name)) throw new Error(`a Short's folder name must be lowercase letters, digits and dashes (got "${name}"): rename shorts/${name}/`)
  return { name, dir: path.join(path.resolve(root), 'shorts', name) }
}

/**
 * The config a list builds with. Not a Short: the same object. A Short: a new object with its own
 * output folder, timeline size, story thresholds, captions, voice and approvals, plus config.short.
 */
export function listConfig(config, { root, file, exists = fs.existsSync }) {
  const s = shortOf(file, root)
  if (!s) return config
  const rel = (f) => `shorts/${s.name}/${f}`
  const sh = config.shorts
  const longOutput = config.paths.output
  const out = deepMerge(config, {
    timeline: { fps: sh.fps, width: sh.size.width, height: sh.size.height },
    captions: { srt: rel('captions.srt') },
    voice: { changes: rel('voice-changes.json'), approved: rel('voice-approved.json'), claims: rel('voice-claims.json') },
  })
  // the long video's captions.overlay is its own choice; a Short's text block is designed type, so it stays on unless shorts.captions.overlay says off
  out.captions = { ...out.captions, overlay: config.shorts.captions?.overlay ?? true }
  out.paths = { ...config.paths, output: path.join(longOutput, 'shorts', s.name) }
  out.story = { ...config.story, thresholds: { ...config.story.thresholds, ...sh.story.thresholds, lengthSec: sh.lengthSec } }
  // never the long video's reading: the Short's own voice.wav when it exists, else none
  out.voice.file = exists(path.join(s.dir, SHORT_VOICE)) ? rel(SHORT_VOICE) : null
  out.short = { name: s.name, dir: s.dir, longOutput, longCut: path.join(path.resolve(root), 'cut.json') }
  // the video's own config, for reading the long cut as the long build reads it (its memes, its fps); kept out of
  // the enumerable fields so the Short's config prints and compares as before
  Object.defineProperty(out.short, 'video', { value: config, enumerable: false })
  return setConfigRoot(out, root)
}

/** The context with its config set for this list file. */
export function withList(ctx, file) {
  return { ...ctx, config: listConfig(ctx.config, { root: ctx.root, file }) }
}

/** The folder a list's own files live in: the Short's folder, else the video root. */
export function listDir(file, root) {
  return shortOf(file, root)?.dir ?? root
}

/**
 * The Short a file belongs to, as its cut.json, or null: a file under <root>/shorts/<name>/ (its reading) or under the
 * long output's shorts/<name>/ (what its build and clone read made), when <root>/shorts/<name>/cut.json exists. A
 * folder that is not a Short (no cut.json, or a name a Short can't have) gives null, so its files go where they went.
 */
export function shortOfFile(file, { root, output }) {
  const f = realish(file)
  for (const base of [root, output]) {
    if (!base) continue
    const rel = path.relative(realish(path.join(base, 'shorts')), f)
    const parts = rel.split(path.sep)
    if (rel.startsWith('..') || path.isAbsolute(rel) || parts.length < 2 || !SHORT_NAME.test(parts[0])) continue
    const cut = path.join(path.resolve(root), 'shorts', parts[0], 'cut.json')
    if (fs.existsSync(cut)) return cut
  }
  return null
}

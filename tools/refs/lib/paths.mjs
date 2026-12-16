// Where yt refs keeps its files. The study (ids, titles, numbers, field values) goes in the video folder's refs/, or in
// --out. The library (heavy and per-video files, other channels' pictures and text) goes under the output base. Neither may
// sit inside a git repo.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { deepMerge } from '../../core/lib/project.mjs'
import { insideGit } from '../../study/lib/study.mjs'

const DEFAULTS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'config', 'defaults.json')
const ID = /^[A-Za-z0-9_-]{11}$/

const refuseGit = (dir, what) => {
  if (insideGit(dir)) throw new Error(`yt refs: ${what} ${dir} is inside a git repo; other channels' files must stay out of git`)
}

/** The study folder: <root>/refs in a video folder, else the --out folder. */
export function studyDir({ root, out }) {
  if (out) {
    const dir = path.resolve(out)
    refuseGit(dir, '--out')
    return dir
  }
  if (!root) throw new Error('yt refs: outside a video folder, give --out <dir> (not in git)')
  return path.join(root, 'refs')
}

/** The library: <outputBase>/_study, shared with yt study and yt rea. */
export function libraryRoot(config) {
  const dir = path.join(config.paths.outputBase, '_study')
  refuseGit(dir, 'the library')
  return dir
}

/** One video's library folder. The id check keeps a stray "../x" from leaving the library. */
export function libraryDir(config, id) {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error(`yt refs: "${id}" is not a video id (11 characters of A-Z a-z 0-9 _ -)`)
  return path.join(libraryRoot(config), id, 'refs')
}

/** Files shared by every study: search output, agent briefs, calibration. */
export function sharedDir(config) {
  return path.join(libraryRoot(config), '_refs')
}

/** Names a study inside sharedDir/briefs: the video folder's slug, or 12 hex of the --out path. */
export function studyKey({ root, out }) {
  if (out) return crypto.createHash('sha256').update(path.resolve(out)).digest('hex').slice(0, 12)
  if (!root) throw new Error('yt refs: outside a video folder, give --out <dir> (not in git)')
  return path.basename(root)
}

/** config.refs on top of the foundation defaults (a test or a caller may pass a bare config). */
export function refsConfig(config) {
  const defaults = JSON.parse(fs.readFileSync(DEFAULTS_FILE, 'utf8')).refs
  return deepMerge(defaults, config?.refs ?? {})
}

// Where the foundation lives, and the names of the agent runtime's own files.
// The runtime's name is assembled from parts so it never appears literally in a
// committed file (owner rule). Every other module asks this one for it.
import { existsSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const FOUNDATION_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/** True for the foundation checkout itself, or a copy of it (a worktree, a builder checkout). */
export const isFoundation = (dir) => {
  const d = resolve(dir)
  return d === FOUNDATION_ROOT || d.startsWith(FOUNDATION_ROOT + sep) || existsSync(join(d, 'tools', 'core', 'lib', 'foundation.mjs'))
}

const PARTS = ['cl', 'au', 'de']

export function runtimeName() {
  return PARTS.join('')
}

// The runtime maker's name, assembled the same way: the packaging check refuses it in outward text.
const MAKER = ['an', 'thro', 'pic']

export function makerName() {
  return MAKER.join('')
}

export function rtPaths() {
  const rt = runtimeName()
  const RT = rt.toUpperCase()
  return {
    manifestDirName: `.${rt}-plugin`,
    instructionsFileName: `${RT}.md`,
    pluginDirsEnv: `${RT}_CODE_PLUGIN_DIRS`,
  }
}

// The runtime's user settings file inside a home folder (the caller passes the home so tests can use a temp one).
export function userSettingsPath(home) {
  return join(home, `.${runtimeName()}`, 'settings.json')
}

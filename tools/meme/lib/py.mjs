// Builds the python3 call for the meme scripts that run unchanged (search, fetch,
// process, vault) and reads the memes settings.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { expandHome } from '../../core/lib/project.mjs'

export const PY_SCRIPTS = ['search', 'fetch', 'process', 'vault']

// MEME_VAULT in the environment beats memes.vault, the same as the python scripts.
export function memeSettings(config, { env = process.env } = {}) {
  const m = config.memes ?? {}
  return {
    density: m.density ?? 'medium',
    media: m.media ?? 'both',
    bans: m.bans ?? [],
    maxBelowVoiceDb: m.maxBelowVoiceDb ?? 6,
    soundMaxSec: m.soundMaxSec ?? 2,
    vault: expandHome(env.MEME_VAULT || m.vault || '~/MemeVault', homedir()),
  }
}

// -I keeps python from reading the current folder or the user's site packages; -B writes no .pyc files.
// The script path is absolute because the caller's folder stays the working folder (relative file arguments).
export function pyArgs(sub, args, { config, env = process.env }) {
  if (!PY_SCRIPTS.includes(sub)) throw new Error(`no python script for "${sub}"`)
  const out = { ...env }
  if (!env.MEME_VAULT) out.MEME_VAULT = memeSettings(config, { env }).vault
  return { cmd: 'python3', argv: ['-I', '-B', join(FOUNDATION_ROOT, 'tools', 'meme', 'py', `${sub}.py`), ...args], env: out }
}

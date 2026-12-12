// How yt calls the guide voice: Kokoro through mlx-audio, run by tools/voice/py/guide.py with the Python in
// voice.booth.guidePython. The voice booth and the storyboard draft both start it from here, so the Python path,
// its environment and its arguments are written once.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'

export const GUIDE_SCRIPT = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'py', 'guide.py')
export const DEFAULT_GUIDE_PYTHON = '~/Library/Caches/yt/voice/tts/bin/python'
export const DEFAULT_GUIDE_VOICE = 'am_liam'

/** The guide Python from config (voice.booth.guidePython), with ~ expanded. */
export const guidePythonOf = (config) => expandHome(config?.voice?.booth?.guidePython ?? DEFAULT_GUIDE_PYTHON)

/** The command that runs guide.py: { cmd, args, env }. list: lines.json, outDir: where readings go. */
export function guideCommand({ guidePython, list, outDir, pronFile = null, voice = DEFAULT_GUIDE_VOICE, speed = 1, fit = true }) {
  const venv = path.dirname(path.dirname(guidePython))
  const env = { ...process.env, VIRTUAL_ENV: venv, PATH: `${path.dirname(guidePython)}:${process.env.PATH}` }
  const args = ['-I', GUIDE_SCRIPT, list, outDir, ...(pronFile ? ['--pronounce', pronFile] : []), '--voice', voice, ...(speed !== 1 ? ['--speed', String(speed)] : []), ...(!fit ? ['--no-fit'] : [])]
  return { cmd: guidePython, args, env }
}

/** Starts guide.py with stdout and stderr piped. Returns the child process. */
export const startGuide = (spec) => spawn(spec.cmd, spec.args, { env: spec.env, stdio: ['ignore', 'pipe', 'pipe'] })

/**
 * Runs guide.py to the end. Resolves the JSON lines it printed ([{ n, dur, slot, speed }..., { done }]); rejects with a
 * plain sentence when it cannot start or exits non-zero. Tests inject a runner: (spec) => Promise<lines>.
 */
export const runGuide = (spec) =>
  new Promise((resolve, reject) => {
    const p = startGuide(spec)
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('error', (e) => reject(new Error(`the guide voice could not run: ${e.message}`)))
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`the guide voice failed: ${String(err).trim().split('\n').slice(-1)[0] || `exit ${code}`}`))
      const lines = []
      for (const l of out.split('\n')) {
        try { lines.push(JSON.parse(l)) } catch { /* not JSON */ }
      }
      resolve(lines)
    })
  })

/** Is the guide Python there? */
export const guideInstalled = (guidePython) => !!guidePython && fs.existsSync(guidePython)

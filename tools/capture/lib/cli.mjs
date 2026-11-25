// What the capture commands share: the video's capture context (after the final-mode exit) and small printers.
import { relative } from 'node:path'

import { loadConfigOrExit, resolveProjectRoot } from '../../core/lib/project.mjs'
import { captureContext } from './flow.mjs'
import { exitIfOff } from './settings.mjs'

export function failer(tool) {
  return (msg, code = 1) => {
    console.error(`${tool}: ${msg}`)
    process.exit(code)
  }
}

/** The capture context of the video folder this runs in. Final mode prints the off line and exits 0 first. */
export function videoCapture(tool) {
  exitIfOff()
  const fail = failer(tool)
  let root
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  } catch (e) {
    fail(e.message)
  }
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config, errors } = loadConfigOrExit(root, tool)
  if (errors?.length) fail(errors.join('\n'))
  return captureContext(config, root)
}

/** --name value flags out of args. Returns { flags, rest }; a flag with no value is an error string in flags.error. */
export function parseFlags(args, names) {
  const flags = {}
  const rest = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (names.includes(a)) {
      if (i + 1 >= args.length) return { flags: { error: `${a} needs a value` }, rest }
      flags[a.slice(2)] = args[++i]
    } else rest.push(a)
  }
  return { flags, rest }
}

export const clock = (iso) => String(iso ?? '').replace('T', ' ').slice(0, 16)

export function size(bytes) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`
  return `${bytes} B`
}

/** A tracked path as written relative to the video folder when it is inside it. */
export const shown = (abs, root) => {
  const rel = relative(root, abs)
  return rel && !rel.startsWith('..') ? rel : abs
}

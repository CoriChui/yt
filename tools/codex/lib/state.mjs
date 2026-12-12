// The small state file of the model routing (~/.local/share/yt/models-state.json, or YT_MODELS_STATE): which backends are
// out, which one each step used last, and the owner's budget. A leaf module, shared by route.mjs and usage.mjs.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const statePath = (env = process.env) => env.YT_MODELS_STATE || join(homedir(), '.local', 'share', 'yt', 'models-state.json')

export function readState(file = statePath()) {
  try {
    const s = JSON.parse(readFileSync(file, 'utf8'))
    return { out: s.out ?? {}, last: s.last ?? {}, budget: s.budget ?? {} }
  } catch {
    return { out: {}, last: {}, budget: {} }
  }
}

function writeState(s, file = statePath()) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(s, null, 2)}\n`)
  renameSync(tmp, file)
}

export const updateState = (fn, file = statePath()) => {
  const s = readState(file)
  fn(s)
  writeState(s, file)
  return s
}


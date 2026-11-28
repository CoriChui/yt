// Which video folder a session works for. The hooks get the session's cwd, and a session that cds out of the video
// folder (into the game it builds, tracked as ../../build) would lose its cards. So every hook that runs inside a video
// folder, or edits a file in one, ties the session id to that folder, and capture uses the tie when the cwd is outside
// every video folder. Only capture reads it: the guard keeps deciding from the cwd alone.
// One small file per session in YT_SESSIONS, else ~/.local/share/yt/sessions. Ties older than 30 days are dropped.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const ID = /^[A-Za-z0-9_-]{1,128}$/
const MAX_AGE_MS = 30 * 24 * 3600 * 1000

export const sessionsDir = (env) => resolve(env.YT_SESSIONS || join(homedir(), '.local', 'share', 'yt', 'sessions'))

export function tieSession(sessionId, root, env, now = Date.now()) {
  if (!ID.test(String(sessionId ?? '')) || !root) return
  const dir = sessionsDir(env)
  const file = join(dir, `${sessionId}.json`)
  try {
    if (JSON.parse(readFileSync(file, 'utf8')).root === root) return
  } catch {}
  mkdirSync(dir, { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ root, at: new Date(now).toISOString() }) + '\n')
  renameSync(tmp, file)
  for (const n of readdirSync(dir)) {
    try {
      if (now - statSync(join(dir, n)).mtimeMs > MAX_AGE_MS) rmSync(join(dir, n), { force: true })
    } catch {}
  }
}

// The video folder the session is tied to, or null when there is none or it no longer holds a video.json.
export function tiedRoot(sessionId, env) {
  if (!ID.test(String(sessionId ?? ''))) return null
  try {
    const { root } = JSON.parse(readFileSync(join(sessionsDir(env), `${sessionId}.json`), 'utf8'))
    return typeof root === 'string' && existsSync(join(root, 'video.json')) ? root : null
  } catch {
    return null
  }
}

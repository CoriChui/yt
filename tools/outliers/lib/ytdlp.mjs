// One yt-dlp call with a single fallback. When YouTube's bot check or a 429 refuses the call, it runs again once with the
// android_vr player client, which got past those refusals when the default client could not. Only on that failure, never by
// default. If the retry fails too, the caller gets the second failure and fails loud as before.
import { spawn as nodeSpawn, spawnSync } from 'node:child_process'

export const RETRY_ARGS = ['--extractor-args', 'youtube:player_client=android_vr']

/** True when yt-dlp's error text is the bot check or a 429. */
export const isBlock = stderr => /not a bot|HTTP Error 429|Too Many Requests/i.test(String(stderr ?? ''))

/**
 * Runs `bin [...args] -- target`. Returns the spawnSync result of the last attempt.
 * opts: spawn (spawnSync's shape, for tests), spawnOpts (passed to it), log (one line per retry).
 */
export function runYtdlp(bin, args, target, { spawn = spawnSync, spawnOpts = {}, log = line => console.error(line) } = {}) {
  const attempt = extra => spawn(bin, ['--no-warnings', ...extra, ...args, '--', target], spawnOpts)
  const first = attempt([])
  if (first.error || first.status === 0 || !isBlock(first.stderr)) return first
  log(`yt-dlp refused ${target} (bot check or 429); retrying once with the android_vr client`)
  return attempt(RETRY_ARGS)
}

/** spawn as a promise with the spawnSync result shape ({ status, stdout, stderr, error }). */
function spawnAsync(bin, args, { timeoutMs = 300000, spawn = nodeSpawn } = {}) {
  return new Promise(resolve => {
    let stdout = ''
    let stderr = ''
    let child
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs })
    } catch (error) {
      resolve({ status: null, stdout, stderr, error })
      return
    }
    child.stdout.on('data', d => (stdout += d))
    child.stderr.on('data', d => (stderr += d))
    child.on('error', error => resolve({ status: null, stdout, stderr, error }))
    child.on('close', status => resolve({ status, stdout, stderr }))
  })
}

/** runYtdlp without blocking, so a few calls can run side by side (see mapLimit in lib/polite.mjs). Same retry rule. */
export async function runYtdlpAsync(bin, args, target, { spawn, timeoutMs, log = line => console.error(line) } = {}) {
  const attempt = extra => spawnAsync(bin, ['--no-warnings', ...extra, ...args, '--', target], { spawn, timeoutMs })
  const first = await attempt([])
  if (first.error || first.status === 0 || !isBlock(first.stderr)) return first
  log(`yt-dlp refused ${target} (bot check or 429); retrying once with the android_vr client`)
  return attempt(RETRY_ARGS)
}

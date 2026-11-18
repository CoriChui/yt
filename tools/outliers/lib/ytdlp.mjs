// One yt-dlp call with a single fallback. When YouTube's bot check or a 429 refuses the call, it runs again once with the
// android_vr player client, which got past those refusals when the default client could not. Only on that failure, never by
// default. If the retry fails too, the caller gets the second failure and fails loud as before.
import { spawnSync } from 'node:child_process'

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

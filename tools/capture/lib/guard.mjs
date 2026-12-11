// Guards for a replay capture, kept apart from the browser so they can be tested: when to stop because the game is over
// (frozen frames, a stalled clock), the end line, an encoder that can die without taking the capture down with an
// EPIPE, the file preload, and waiting for a line in a log.
// Hook point for `yt job` (feature/yt-job): endLine() is the one line a wrapper keeps as the job's end line, and the
// capture exit code follows its status. The heavy slot and the capture lock stay where they are (acquireHeavySlot).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'

/**
 * Watches for a game that has ended while the capture still films. frame(buf) is told every frame's bytes and answers
 * 'frozen' after `frozenFrames` identical frames in a row; clock(seconds) is told every clock read and answers
 * 'stalled' after `stallReads` reads in a row that did not move on (a failed read counts as not moving). Else null.
 */
export function endWatch({ frozenFrames = 60, stallReads = 80 } = {}) {
  let lastHash = null
  let same = 0
  let lastClock = null
  let still = 0
  return {
    frame(buf) {
      const h = createHash('md5').update(buf).digest('hex')
      same = h === lastHash ? same + 1 : 1
      lastHash = h
      return same >= frozenFrames ? 'frozen' : null
    },
    clock(v) {
      if (Number.isFinite(v) && (lastClock == null || v > lastClock)) { lastClock = v; still = 0; return null }
      if (lastClock == null) lastClock = Number.isFinite(v) ? v : null
      still++
      return still >= stallReads ? 'stalled' : null
    },
  }
}

/** The line every capture ends with, whatever ended it: status ok or failed, the game second, the frame, the reason. */
export function endLine({ status, reason, game, frame, error }) {
  return `capture end: ${status}, ended at game ${game ?? '?'} s (frame ${frame ?? '?'}) by ${reason}${error ? `: ${error}` : ''}`
}

/**
 * A piped encoder. `start` spawns the process (stdin a pipe). When it dies early, write() stops sending instead of
 * throwing EPIPE, dead() says so, and end() rejects with the exit code.
 */
export function openEncoder(start, file) {
  const ff = start()
  let gone = null
  const done = new Promise((res) => ff.on('close', (code) => { gone = code; res(code) }))
  ff.stdin.on('error', () => {}) // EPIPE after the encoder quit: the close event carries the real reason
  return {
    dead: () => gone != null,
    async write(buf) {
      if (gone != null || ff.stdin.destroyed || !ff.stdin.writable) return false
      if (!ff.stdin.write(buf)) await new Promise((r) => { ff.stdin.once('drain', r); ff.stdin.once('close', r); ff.once('close', r) })
      return gone == null
    },
    async end() {
      if (!ff.stdin.destroyed && ff.stdin.writable) ff.stdin.end()
      const code = await done
      if (code !== 0) throw new Error(`ffmpeg exited ${code} on ${file}`)
    },
  }
}

/** --preload <file>[=name] puts a file in the page's storage before the game loads; none=name removes it. */
export function parsePreload(spec) {
  if (!spec) throw new Error('--preload needs <file>[=name] or none=<name>')
  const i = spec.lastIndexOf('=')
  const [file, name] = i > 0 ? [spec.slice(0, i), spec.slice(i + 1)] : [spec, null]
  if (file === 'none') {
    if (!name) throw new Error('--preload none needs a name: none=<name>')
    return { file: null, name }
  }
  return { file, name: name || basename(file) }
}

/**
 * Waits until a line holding `text` is in the file. fromEnd: only lines added after the call count. Resolves with
 * { line, at } (at: line number from 1). Gives up after maxPolls polls (default: never).
 */
export async function waitForLine(file, text, { fromEnd = false, pollMs = 30000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxPolls = Infinity } = {}) {
  const lines = () => {
    const l = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []
    if (l.at(-1) === '') l.pop()
    return l
  }
  const from = fromEnd ? lines().length : 0
  for (let polls = 0; polls < maxPolls; polls++) {
    const all = lines()
    for (let i = from; i < all.length; i++) if (all[i].includes(text)) return { line: all[i], at: i + 1 }
    await sleep(pollMs)
  }
  throw new Error(`gave up waiting for "${text}" in ${file}`)
}

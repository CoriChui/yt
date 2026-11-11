// The temporary computer voice: one line of text as one wav, with macOS `say`. Shared by the sketch preview
// and the storyboard draft. It is a stand-in for hearing the pace and never reaches a final cut.

import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { ffmpeg } from '../../roughcut/lib/ffpool.mjs'

const hash = (x) => crypto.createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex').slice(0, 12)

const tail = (s) => String(s).trim().split('\n').slice(-3).join('\n')

/** Runs `say` with these arguments. Rejects with a plain sentence when it cannot run or fails. */
export const defaultSay = (args) =>
  new Promise((resolve, reject) => {
    const p = spawn('say', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', (e) => reject(new Error(`say could not run: ${e.message}`)))
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`say failed: ${tail(err)}`))))
  })

/** Runs ffmpeg quietly with these arguments (after the common `-v error -y`). */
export const defaultFfmpeg = async (args) => {
  const r = await ffmpeg(['-v', 'error', '-y', ...args])
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${tail(r.error?.message ?? r.stderr)}`)
}

/**
 * One draft voice line as a 48 kHz stereo wav in `cache`, named by its text and voice (tts-<12 hex>.wav), so a second
 * call for the same line finds the file. voice: { name, wpm }. say and ff take an argument list and are injectable.
 */
export async function tts(line, voice, cache, { say = defaultSay, ff = defaultFfmpeg } = {}) {
  const out = path.join(cache, `tts-${hash([line, voice])}.wav`)
  if (fs.existsSync(out)) return out
  const aiff = path.join(cache, `tts-${process.pid}-${hash(line)}.aiff`)
  await say(['-v', voice.name, '-r', String(voice.wpm), '-o', aiff, line])
  await ff(['-i', aiff, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000', '-ac', '2', '-c:a', 'pcm_s16le', `${out}.part.wav`])
  fs.renameSync(`${out}.part.wav`, out)
  fs.rmSync(aiff, { force: true })
  return out
}

/** Seconds in a 48 kHz stereo 16-bit wav of our own making (header of 44 bytes or a little more). */
export const wavSec = (file) => Math.max(0, fs.statSync(file).size - 78) / 192000

/** Is `say` on this machine? run is spawnSync-shaped: (cmd, args) gives { status, error }. */
export function sayAvailable({ run = (cmd, args) => spawnSync(cmd, args, { stdio: 'ignore' }) } = {}) {
  const r = run('say', ['-v', '?'])
  return !r.error && r.status === 0
}

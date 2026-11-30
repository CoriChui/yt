// A beat that changes speed without a focus move is cut out of its recording and retimed into its
// own clip, so the timeline needs no speed edit. Frames are repeated or dropped at the source's own
// rate; sound goes through atempo. Named by what it holds, so a rerun reuses it.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { capThreads } from '../../core/lib/ffthreads.mjs'

function run(bin, args) {
  const r = spawnSync(bin, args, { encoding: 'utf8' })
  if (r.error || r.status !== 0) throw new Error(`${bin}: ${(r.stderr || String(r.error)).trim()}`)
  return r.stdout
}

/** ffmpeg atempo takes 0.5..2 per filter; chain them for other speeds. */
export function atempo(speed) {
  const parts = []
  let s = speed
  while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5 }
  while (s > 2) { parts.push('atempo=2'); s /= 2 }
  parts.push(`atempo=${s.toFixed(4)}`)
  return parts.join(',')
}

/** The retimed clip's file. Its name holds the recording's path, size and change time, so a recording that changed or a key that points at another file is cut again. */
export function speedFile(dir, beat, src) {
  const st = fs.statSync(src)
  const h = crypto.createHash('sha1').update(JSON.stringify(['speed', path.resolve(src), st.size, st.mtimeMs, beat.inSec, beat.durSec, beat.speed])).digest('hex').slice(0, 8)
  return path.join(dir, `${beat.scene || 'beat'}-speed-${h}.mp4`)
}

export function renderSpeed(beat, src, dir) {
  const out = speedFile(dir, beat, src)
  if (fs.existsSync(out)) return out
  fs.mkdirSync(dir, { recursive: true })
  const fps = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', src]).trim()
  const audio = run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', src]).trim() !== ''
  const args = ['-v', 'error', '-ss', String(beat.inSec), '-t', String(beat.durSec), '-i', src, '-vf', `setpts=(PTS-STARTPTS)/${beat.speed},fps=${fps}`]
  if (audio) args.push('-af', atempo(beat.speed), '-c:a', 'aac', '-b:a', '192k')
  args.push('-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-y', `${out}.part.mp4`)
  run('ffmpeg', capThreads(args))
  fs.renameSync(`${out}.part.mp4`, out)
  return out
}

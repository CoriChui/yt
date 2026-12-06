// The file check before a Reel is sent: Instagram's own limits for Reels (IG User Media reference, "Reel video specifications").
// probe() asks ffprobe; check() is pure, so the tests feed it plain numbers.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'

export const LIMITS = { maxBytes: 300 * 1024 * 1024, minSec: 3, maxSec: 15 * 60, minFps: 23, maxFps: 60, maxWidth: 1920, audioMaxHz: 48000, ratio: 9 / 16, ratioTol: 0.01 }

const num = (v) => {
  if (typeof v === 'string' && v.includes('/')) {
    const [a, b] = v.split('/').map(Number)
    return b ? a / b : NaN
  }
  return Number(v)
}

/** ffprobe's facts about the file, in one plain object. */
export function probe(file, run = spawnSync) {
  const r = run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (r.error) throw new Error(`ffprobe not found (brew install ffmpeg): ${r.error.message}`)
  if (r.status !== 0) throw new Error(`ffprobe could not read ${file}: ${String(r.stderr).trim().split('\n')[0]}`)
  const d = JSON.parse(r.stdout)
  const v = d.streams?.find((s) => s.codec_type === 'video')
  const a = d.streams?.find((s) => s.codec_type === 'audio')
  return {
    container: String(d.format?.format_name ?? ''),
    sec: num(d.format?.duration),
    bytes: Number(d.format?.size),
    video: v ? { codec: v.codec_name, width: v.width, height: v.height, fps: num(v.avg_frame_rate !== '0/0' ? v.avg_frame_rate : v.r_frame_rate), pixFmt: v.pix_fmt, fieldOrder: v.field_order } : null,
    audio: a ? { codec: a.codec_name, hz: Number(a.sample_rate), channels: a.channels } : null,
  }
}

/** True when the moov box comes before the mdat box (the file starts playing without a full download). Reads top-level box headers only. */
export function moovFirst(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const head = Buffer.alloc(16)
    let pos = 0
    while (pos + 8 <= size) {
      fs.readSync(fd, head, 0, 16, pos)
      let len = head.readUInt32BE(0)
      const type = head.toString('latin1', 4, 8)
      if (type === 'moov') return true
      if (type === 'mdat') return false
      if (len === 1) len = Number(head.readBigUInt64BE(8))
      if (len < 8) return false
      pos += len
    }
    return false
  } finally {
    fs.closeSync(fd)
  }
}

/** { errors, warnings } for a probe result and the moov check. A problem in errors would make Instagram refuse the file or show it wrong. */
export function check(p, { moovAtFront = true, limits = LIMITS } = {}) {
  const errors = []
  const warnings = []
  if (!/mp4|mov/.test(p.container)) errors.push(`the container is ${p.container || 'unknown'}; Instagram takes MP4 or MOV`)
  if (!p.video) return { errors: [...errors, 'the file has no video stream'], warnings }
  const v = p.video
  if (!['h264', 'hevc'].includes(v.codec)) errors.push(`the video is ${v.codec}; Instagram takes H.264 or HEVC`)
  if (v.pixFmt && !/^yuv420p/.test(v.pixFmt)) errors.push(`the pixel format is ${v.pixFmt}; Instagram takes 4:2:0 (yuv420p)`)
  if (v.fieldOrder && !['progressive', 'unknown'].includes(v.fieldOrder)) errors.push('the video is interlaced; Instagram takes progressive')
  if (v.fps < limits.minFps - 0.01 || v.fps > limits.maxFps + 0.01) errors.push(`the frame rate is ${v.fps.toFixed(2)}; Instagram takes ${limits.minFps} to ${limits.maxFps}`)
  if (v.width > limits.maxWidth) errors.push(`the width is ${v.width}px; Instagram takes ${limits.maxWidth}px at most`)
  const ratio = v.width / v.height
  if (Math.abs(ratio - limits.ratio) > limits.ratio * limits.ratioTol) errors.push(`the picture is ${v.width}x${v.height}; a Reel is 9:16 (for example 1080x1920)`)
  if (p.sec < limits.minSec) errors.push(`the video is ${p.sec.toFixed(1)} s; Instagram takes ${limits.minSec} s at least`)
  if (p.sec > limits.maxSec) errors.push(`the video is ${Math.round(p.sec)} s; Instagram takes ${limits.maxSec / 60} minutes at most`)
  if (p.bytes > limits.maxBytes) errors.push(`the file is ${(p.bytes / 1048576).toFixed(0)} MB; Instagram takes ${limits.maxBytes / 1048576} MB at most`)
  if (!p.audio) warnings.push('the video has no audio track')
  else {
    if (p.audio.codec !== 'aac') errors.push(`the audio is ${p.audio.codec}; Instagram takes AAC`)
    if (p.audio.hz > limits.audioMaxHz) errors.push(`the audio is ${p.audio.hz} Hz; Instagram takes ${limits.audioMaxHz} Hz at most`)
    if (p.audio.channels > 2) errors.push(`the audio has ${p.audio.channels} channels; Instagram takes mono or stereo`)
  }
  if (!moovAtFront) errors.push('the moov box is after the video data; remix with: ffmpeg -i in.mp4 -c copy -movflags +faststart out.mp4')
  return { errors, warnings }
}

// yt cut unmark <beat>: a beat that plays a marked Telestrator render goes back to the raw clip under it.
// The marked render comes from a motion.json shot (composition Telestrator) whose props.video is the raw clip, drawn into a
// 1920 x 1080 frame with props.fit { x, y, k }: source point (x, y) at the top left, scaled by k (the scene's own maths,
// pieces/hf/Telestrator). Here the same window is cut from the raw clip with ffmpeg, scaled to the marked render's size at its
// frame rate, with the marked render's sound. The beat then plays that file. A raw clip shorter than the marked render holds
// its last frame, and the report says so.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'

import { shotBeatIndex } from '../../core/lib/beat-shots.mjs'
import { findBeat, freeKey } from './cut-src.mjs'

const even = (n) => Math.max(2, Math.round(n / 2) * 2)

/**
 * The window of a raw clip (native size w x h) that a Telestrator fit shows, and the ffmpeg filter that makes the unmarked
 * clip: crop, scale to outW x outH, frame rate, hold the last frame up to `seconds`, stop at `seconds`.
 * fit is { x, y, k } or null (the whole clip). The scene maps the clip to 1920 x 1080 and scales x and y by width / 1920.
 */
export function unmarkFilter({ w, h, fit = null, outW, outH, fps, seconds, rawSeconds }) {
  const k = fit && Number.isFinite(fit.k) && fit.k > 0 ? fit.k : 1
  const u = w / 1920 // one scene pixel in raw pixels
  let cw = (1920 / k) * u
  let ch = (1080 / k) * (h / 1080)
  let cx = (fit?.x ?? 0) * u
  let cy = (fit?.y ?? 0) * u
  cw = Math.min(w, cw)
  ch = Math.min(h, ch)
  cx = Math.min(Math.max(0, cx), w - cw)
  cy = Math.min(Math.max(0, cy), h - ch)
  const rect = { x: Math.round(cx), y: Math.round(cy), w: Math.min(w - Math.round(cx), Math.round(cw)), h: Math.min(h - Math.round(cy), Math.round(ch)) }
  const held = rawSeconds < seconds - 0.02 ? seconds - rawSeconds : 0
  const parts = [`crop=${rect.w}:${rect.h}:${rect.x}:${rect.y}`, `scale=${outW}:${outH}:flags=lanczos`, 'setsar=1', `fps=${fps}`]
  if (held > 0) parts.push(`tpad=stop_mode=clone:stop_duration=${(held + 0.2).toFixed(3)}`)
  parts.push(`trim=duration=${seconds.toFixed(4)}`, 'setpts=PTS-STARTPTS')
  return { vf: parts.join(','), rect, held }
}

const probe = (file) => {
  const o = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,duration:format=duration', '-of', 'json', file], { encoding: 'utf8' })
  const j = JSON.parse(o)
  const s = j.streams?.[0] ?? {}
  const [n, d] = String(s.r_frame_rate ?? '60/1').split('/').map(Number)
  const hasAudio = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim() !== ''
  return { w: s.width, h: s.height, fps: d ? n / d : n, seconds: Number(s.duration ?? j.format?.duration), hasAudio }
}

const fileOf = (v, root) => {
  const s = String(v ?? '').replace(/^file:/, '')
  return s.startsWith('/') ? s : resolve(root, s)
}

/**
 * Does the work for yt cut unmark. ctx: { root, file, raw }. hooks: { takeSnap, runLint, motionFileFor }.
 * Returns { lines }. Throws a sentence when the beat is not a marked Telestrator beat or a file is missing.
 */
export async function unmarkBeat(ctx, word, { takeSnap, runLint, motionFileFor }) {
  const { root, file, raw } = ctx
  const i = findBeat(raw.beats, word)
  const b = raw.beats[i]
  const media = raw.media ?? {}
  const markedFile = typeof media[b.src] === 'string' ? media[b.src] : null
  if (!markedFile) throw new Error(`beat ${i + 1} "${b.label ?? ''}" has no clip (src "${b.src ?? ''}")`)
  const mf = motionFileFor(file, root)
  if (!mf) throw new Error('no motion.json next to the cut list or in the video folder')
  const motion = JSON.parse(readFileSync(mf, 'utf8'))
  // by the render's file name first (a shot's beat number goes stale when beats move), then by the beat it names
  const tele = (motion.shots ?? []).filter((s) => s?.composition === 'Telestrator')
  const stem = basename(markedFile).replace(/\.draft\.mp4$|\.mp4$/, '')
  const shot = tele.find((s) => s.name === stem) ?? tele.find((s) => shotBeatIndex(s, raw.beats, media) === i)
  if (!shot) throw new Error(`beat ${i + 1} "${b.label ?? ''}" is not drawn by a Telestrator shot in ${basename(mf)} (no shot names this beat or has its clip ${basename(markedFile)}); nothing to unmark`)
  const rawFile = fileOf(shot.props?.video, root)
  if (!shot.props?.video || !existsSync(rawFile)) throw new Error(`the raw clip of shot "${shot.name}" is missing: ${rawFile}`)
  if (!existsSync(markedFile)) throw new Error(`the marked render ${markedFile} is missing; render the shot first (yt motion render)`)
  const rawP = probe(rawFile)
  const markP = probe(markedFile)
  const seconds = markP.seconds
  const f = unmarkFilter({ w: rawP.w, h: rawP.h, fit: shot.props.fit ?? null, outW: markP.w, outH: markP.h, fps: markP.fps, seconds, rawSeconds: rawP.seconds })
  const outDir = join(root, 'pieces', 'media')
  mkdirSync(outDir, { recursive: true })
  const name = `${basename(markedFile).replace(/\.draft\.mp4$|\.mp4$/, '')}-unmarked.mp4`
  const out = join(outDir, name)
  const args = ['-y', '-v', 'error', '-threads', '8', '-i', rawFile, ...(markP.hasAudio ? ['-i', markedFile] : []), '-filter_complex', `[0:v]${f.vf}[v]`, '-map', '[v]', ...(markP.hasAudio ? ['-map', '1:a', '-c:a', 'copy'] : []), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', '-t', seconds.toFixed(4), `${out}.part.mp4`]
  const cmd = process.platform === 'darwin' ? ['taskpolicy', ['-c', 'utility', 'ffmpeg', ...args]] : ['ffmpeg', args]
  execFileSync(cmd[0], cmd[1], { stdio: ['ignore', 'inherit', 'inherit'] })
  renameSync(`${out}.part.mp4`, out)

  const files = ['cut.json', 'editor-notes.md'].filter((x) => existsSync(join(root, x)))
  const cutRel = relative(root, file)
  const snap = takeSnap(root, `before-unmark-${i + 1}`, [cutRel, ...files.filter((x) => x !== cutRel)])
  const next = structuredClone(raw)
  next.media = next.media ?? {}
  const key = freeKey(next.media, `${b.src}_UNMARKED`)
  next.media[key] = out
  const nb = next.beats[i]
  nb.src = key
  const today = `unmarked: the marked clip ${basename(markedFile)} is replaced by the raw clip ${basename(rawFile)}${shot.props.fit ? ` with the same fit (${JSON.stringify(shot.props.fit)})` : ''}${f.held ? `; the last ${f.held.toFixed(2)} s hold the last frame because the raw clip is ${rawP.seconds.toFixed(2)} s` : ''}.`
  nb.note = `${nb.note ? `${nb.note} ` : ''}yt cut unmark: ${today}`
  const indent = /^\{\n(\s+)"/.exec(readFileSync(file, 'utf8'))?.[1]?.length ?? 2
  writeFileSync(`${file}.part`, `${JSON.stringify(next, null, indent)}\n`)
  renameSync(`${file}.part`, file)
  const notes = join(root, 'editor-notes.md')
  if (existsSync(notes)) writeFileSync(notes, `${readFileSync(notes, 'utf8').replace(/\n*$/, '\n')}\n## Unmarked beat (yt cut unmark)\n- beat ${i + 1} "${b.label ?? ''}": ${today}\n`)

  const lines = [
    `yt cut unmark: beat ${i + 1} "${b.label ?? ''}" now plays ${out} (key "${key}")`,
    `  from ${rawFile}, window ${f.rect.w}x${f.rect.h} at ${f.rect.x},${f.rect.y}, scaled to ${markP.w}x${markP.h} at ${markP.fps} fps, ${seconds.toFixed(2)} s${markP.hasAudio ? ', sound from the marked render' : ' (the marked render has no sound)'}`,
    f.held ? `  the raw clip is ${rawP.seconds.toFixed(2)} s, so the last ${f.held.toFixed(2)} s hold the last frame` : '  the raw clip covers the whole beat, no held frame',
    ...(snap.id ? [`  snapshot: ${snap.id}`] : []),
    '  lint:',
  ]
  console.log(lines.join('\n'))
  runLint()
  return { lines: [] }
}

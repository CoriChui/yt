// Shared bits of the stage 3 tests: a real picture and clip in a temp folder, scene contexts, and number readers for
// Remotion markup and HyperFrames pages.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after } from 'node:test'

import { parseDom, styleOf } from './hf-frames.mjs'
import { sceneProps } from './reveal-parity.mjs'

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

/** A temp folder with png pictures (name -> size) and optionally a short clip; returns { dir, media } with media as ctx.media wants it. */
export function mediaFolder({ pictures = { 'a.png': [800, 600] }, clip } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-stage3-'))
  made.push(dir)
  fs.mkdirSync(path.join(dir, '_assets'))
  const media = {}
  for (const [name, [w, h]] of Object.entries(pictures)) {
    const f = path.join(dir, '_assets', name)
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${w}x${h}:rate=1:duration=1`, '-frames:v', '1', f])
    if (r.status !== 0) throw new Error(`ffmpeg could not make ${name}`)
    media[`_assets/${name}`] = f
  }
  if (clip) {
    const f = path.join(dir, '_assets', 'c.mp4')
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${clip.size ?? '320x180'}:rate=30:duration=${clip.seconds ?? 2}`, '-pix_fmt', 'yuv420p', f])
    if (r.status !== 0) throw new Error('ffmpeg could not make the clip')
    media['_assets/c.mp4'] = f
  }
  return { dir, media }
}

/** Full props as the renderer hands them to a shot. */
export const full = (props, o = { seconds: 3 }) => sceneProps(props, o)
/** The scene context of full props. */
export const ctxOf = (props, o = {}) => ({ width: props.format.width, height: props.format.height, fps: props.format.fps, seconds: props.seconds, look: props.theme, scratch: fs.mkdtempSync(path.join(os.tmpdir(), 'yt-stage3-scratch-')), ...o })

const num = v => (v === undefined ? undefined : Number.parseFloat(v))
/** The number in a css value like "12.5px" or "-3deg", undefined when there is none. */
export const px = num

/** The Remotion markup of one frame as parsed elements (the same reader as the HyperFrames pages). */
export const domOf = html => parseDom(html)
export { styleOf, parseDom }

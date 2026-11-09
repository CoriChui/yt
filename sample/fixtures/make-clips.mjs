#!/usr/bin/env node
// Makes the sample's stand-in footage until Phase 4 records a real session: a 6 s clip of a
// test pattern with a countdown drawn on it and a tone, and a 4 s title card. Written into the
// sample's output folder (fixtures/), never into the repo. Generated, so nothing private is on it.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from '../../tools/core/lib/project.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { config } = loadConfig(root)
const dir = join(config.paths.output, 'fixtures')
mkdirSync(dir, { recursive: true })
const font = config.look.slateFont
const ff = args => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`)
}
const count = `drawtext=fontfile=${font}:text='TIMER %{eif\\:10-t\\:d}':fontcolor=white:fontsize=120:box=1:boxcolor=black@0.6:x=(w-text_w)/2:y=(h-text_h)/2`
ff(['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-vf', count, '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(dir, 'clip-a.mp4')])
const card = `drawtext=fontfile=${font}:text='One page, one timer':fontcolor=0xece6da:fontsize=96:x=(w-text_w)/2:y=(h-text_h)/2`
ff(['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=1920x1080:r=30:d=4', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=4', '-vf', card, '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(dir, 'card.mp4')])
console.log(`sample clips in ${dir}`)

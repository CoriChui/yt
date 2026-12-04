// Renders the Mug showcase (motion.json next to this file) with the Mug scene directly, one shot at a time, then joins
// them. The channel has no video folder yet, so `yt motion render` cannot run it.
//   node render.mjs <out dir> [--width 1280 --height 720] [--still <shot>:<seconds> ...]
// Start it with `taskpolicy -c utility`. Draft shots render at 720p; the join is a stream copy.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadChannelConfig } from '../../../../tools/core/lib/project.mjs'
import { build } from '../../../../tools/motion/hf/Mug/scene.mjs'
import { renderProject, writeProject } from '../../../../tools/motion/lib/hf.mjs'
import { lookFor } from '../../../../tools/motion/lib/shots.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const out = path.resolve(args[0] ?? fail('give an output folder'))
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }
const width = Number(opt('--width', 1280)), height = Number(opt('--height', 720)), fps = 30
const stills = args.flatMap((a, i) => (a === '--still' ? [args[i + 1]] : []))
function fail(m) { console.error(m); process.exit(1) }

const { shots } = JSON.parse(fs.readFileSync(path.join(here, 'motion.json'), 'utf8'))
const look = lookFor({ engine: 'hyperframes' }, 'Mug', loadChannelConfig('ai-stories').config.look.motion)
fs.mkdirSync(out, { recursive: true })

const projectOf = async shot => {
  const dir = path.join(out, 'projects', shot.name)
  writeProject(dir, (await build(shot.props, { width, height, fps, seconds: shot.seconds, look, media: {} })).files)
  return dir
}

if (stills.length) {
  for (const s of stills) {
    const [name, at] = s.split(':'), shot = shots.find(x => x.name === name) ?? fail(`no shot "${name}"`)
    const file = path.join(out, 'stills', `${name}-${at}.png`)
    renderProject({ dir: await projectOf(shot), out: file, width, height, fps, seconds: shot.seconds, still: Number(at) })
    console.log(file)
  }
} else {
  const parts = []
  for (const shot of shots) {
    const file = path.join(out, 'shots', `${shot.name}.mp4`)
    renderProject({ dir: await projectOf(shot), out: file, width, height, fps, seconds: shot.seconds, quality: 'draft' })
    parts.push(file)
    console.log(file)
  }
  const list = path.join(out, 'shots', 'list.txt')
  fs.writeFileSync(list, parts.map(f => `file '${f}'`).join('\n') + '\n')
  const final = path.join(out, 'mug-showcase.mp4')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', final])
  if (r.status !== 0) fail(String(r.stderr))
  console.log(final)
}

// node tools/motion/captions-render.mjs <spec.json>
// Renders a Short's captions overlay (hf/Captions/scene.mjs) as ProRes 4444 with alpha. The spec is written by
// roughcut lib/captions.mjs shortCaptionOverlay: { props, look, width, height, fps, seconds, out }. A child process, so the
// timeline build (which is synchronous) can wait for it.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { build } from './hf/Captions/scene.mjs'
import { renderProject, writeProject } from './lib/hf.mjs'

const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-captions-'))
try {
  const ctx = { width: spec.width, height: spec.height, fps: spec.fps, seconds: spec.seconds, look: spec.look }
  const { files } = await build(spec.props, ctx)
  writeProject(dir, files)
  renderProject({ dir, out: spec.out, width: spec.width, height: spec.height, fps: spec.fps, seconds: spec.seconds, format: 'mov' })
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}

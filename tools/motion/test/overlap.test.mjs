import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { chromePath, writeProject } from '../lib/hf.mjs'
import { page, vendor } from '../hf/_shared/stage.mjs'

const motion = fileURLToPath(new URL('../motion.mjs', import.meta.url))
const stage = new URL('../hf/_shared/stage.mjs', import.meta.url).href
const skip = chromePath() ? false : 'no HyperFrames headless Chrome'

function scene(y) {
  const css = '#root svg { display: block }'
  const body = `<svg width="200" height="100">
    <rect id="hero" x="0" y="20" width="20" height="20" />
    <g id="label-track"><rect id="label" x="40" y="${y}" width="20" height="20" /></g>
  </svg>`
  const script = `tl.to('#hero', { x: 100, duration: 1, ease: 'none' }, 0)
    .set('#label-track', { opacity: 0 }, 0.4)
    .set('#label-track', { opacity: 1 }, 0.5)`
  return { css, body, script }
}

function temp(testContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-overlap-'))
  testContext.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function run(input, args, env = {}) {
  return spawnSync(process.execPath, [motion, 'overlap', input, '--hero', '#hero', '--text', '#label', ...args], {
    encoding: 'utf8', timeout: 30000, env: { ...process.env, ...env },
  })
}

test('overlap reports the actual frame intervals and ignores hidden ancestors', { skip }, t => {
  const dir = temp(t)
  const context = { width: 200, height: 100, fps: 10, seconds: 1 }
  writeProject(dir, { 'index.html': page(context, scene(20)), ...vendor() })

  const result = run(path.join(dir, 'index.html'), ['--timeline-start', '32'])
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /32\.300–32\.400 s \(timeline time\).*1 frame\(s\)/)
  assert.match(result.stdout, /32\.500–32\.600 s \(timeline time\).*1 frame\(s\)/)
  assert.equal(result.stdout.trim().split('\n').length, 2)
})

test('overlap checks a motion-list shot and leaves a near miss clear without rendering', { skip }, t => {
  const dir = temp(t)
  const hfDir = path.join(dir, 'hf')
  fs.mkdirSync(path.join(hfDir, 'Check'), { recursive: true })
  const source = `import { page, vendor } from ${JSON.stringify(stage)}
export function build(props, ctx) {
  return { files: { 'index.html': page(ctx, ${JSON.stringify(scene(40))}), ...vendor() } }
}`
  fs.writeFileSync(path.join(hfDir, 'Check', 'scene.mjs'), source)
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({
    slug: 'check', title: 'Check', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') },
  }))
  const list = path.join(dir, 'motion.json')
  fs.writeFileSync(list, JSON.stringify({
    out: 'out',
    shots: [{ name: 'check', composition: 'Check', props: { seconds: 1 } }],
  }))
  // This fixture has no media. Use a private lock and represent the test runner's existing heavy slot.
  const lock = path.join(dir, 'render-lock')
  const result = run(list, ['--only', 'check'], { YT_MOTION_HF_DIR: hfDir, YT_RENDER_LOCK: lock, YT_HEAVY_LOCK_HELD: '1' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /No visible box overlap .* at .* fps/)
  assert.equal(fs.existsSync(path.join(dir, 'out')), false)
  assert.equal(fs.existsSync(lock), false)
})

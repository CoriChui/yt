// A HyperFrames video job holds the render lock from the start of its scene build (a scene may decode footage there), not
// only for the engine call. A still takes no lock.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { renderHfShot } from '../lib/hf-shot.mjs'
import { PROFILES } from '../lib/cache.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-lock-')))

async function run({ still }) {
  const dir = tmp()
  const lock = path.join(dir, 'lock')
  process.env.YT_RENDER_LOCK = lock
  const seen = path.join(dir, 'seen.txt')
  const hfDir = path.join(dir, 'hf')
  fs.mkdirSync(path.join(hfDir, 'Lk'), { recursive: true })
  fs.writeFileSync(path.join(hfDir, 'Lk', 'scene.mjs'), `import fs from 'node:fs'\nexport function build() { fs.writeFileSync(${JSON.stringify(seen)}, String(fs.existsSync(${JSON.stringify(lock)}))); return { files: { 'index.html': '<html></html>' } } }\n`)
  const t = { shot: { name: 'lk' }, comp: 'Lk', props: { seconds: 1, format: { width: 1080, height: 1920, fps: 30 } }, file: path.join(dir, 'lk.mp4'), frame: 0 }
  // the engine calls are stubbed and fail; only what the build saw matters
  await renderHfShot({ t, still, profile: PROFILES.draft, hfDir, publicDir: dir, run: () => ({ status: 1, stdout: '', stderr: 'stub' }) }).catch(() => {})
  assert.equal(fs.existsSync(lock), false, 'the lock is let go after the job')
  return fs.readFileSync(seen, 'utf8')
}

test('the scene build of a video job runs under the render lock', async () => {
  assert.equal(await run({ still: false }), 'true')
})

test('a still takes no lock', async () => {
  assert.equal(await run({ still: true }), 'false')
})

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveTool } from '../../yt/lib/dispatch.mjs'

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
const run = (dir, ...args) => spawnSync(process.execPath, [yt, 'obs', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
function video() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-obs-cli-'))
  // port 9 is closed: nothing here talks to the real OBS
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, obs: { url: 'ws://127.0.0.1:9', timeoutMs: 2000 } }))
  return dir
}

test('yt obs is a registered tool', () => {
  assert.deepEqual(resolveTool('obs'), { entry: 'obs/obs.mjs' })
})

test('yt obs without a known step prints usage and exits 2', () => {
  const r = run(video())
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: yt obs scene <name> \| window <scene>/)
})

test('yt obs scene with OBS out of reach says why and exits 1', () => {
  const r = run(video(), 'scene', 'Terminal')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt obs scene: (OBS is not running|OBS is running but its websocket server is off|can't reach OBS from here)/)
})

test('yt obs window refuses a scene that is not in the config', () => {
  const r = run(video(), 'window', 'Nope')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no scene "Nope" in recording\.scenes \(have: yt Terminal\)/)
})

test('yt obs setup takes only --apply', () => {
  const r = run(video(), 'setup', '--now')
  assert.equal(r.status, 2)
  assert.match(r.stderr, /setup \[--apply\]/)
})

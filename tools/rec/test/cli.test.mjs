import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveTool } from '../../yt/lib/dispatch.mjs'

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
function video() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-rec-cli-'))
  // port 9 is closed and the output is a temp folder: nothing here touches the real OBS or ~/Movies
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, obs: { url: 'ws://127.0.0.1:9', timeoutMs: 2000 }, paths: { output: join(dir, 'out') } }))
  return dir
}
const run = (dir, ...args) => spawnSync(process.execPath, [yt, 'rec', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })

test('yt rec is a registered tool', () => {
  assert.deepEqual(resolveTool('rec'), { entry: 'rec/rec.mjs' })
})

test('yt rec without a known step prints usage and exits 2', () => {
  const r = run(video(), 'bogus')
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: yt rec start \[--force\] \[--wait-window\] \| stop \[--force\] \| status \| check \| preflight \[--wait-window\] \[--allow-floating <n>\] \[--ignore-floating <prefix>\]/)
})

test('yt rec status with OBS out of reach says why and exits 1', () => {
  const r = run(video(), 'status')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt rec status: (OBS is not running|OBS is running but its websocket server is off|can't reach OBS from here)/)
})

test('yt rec preflight with a bad option says which and exits 2', () => {
  const r = run(video(), 'preflight', '--allow-floating', 'x')
  assert.equal(r.status, 2)
  assert.match(r.stderr, /--allow-floating takes a number of panes/)
})

test('yt rec check with OBS out of reach says why and exits 1', () => {
  const r = run(video(), 'check')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt rec check: (OBS is not running|OBS is running but its websocket server is off|can't reach OBS from here)/)
})

test('yt rec test needs a scene and a whole number of seconds', () => {
  const none = run(video(), 'test')
  assert.equal(none.status, 2)
  assert.match(none.stderr, /usage: yt rec test <scene> \[--seconds <n>\]/)
  const bad = run(video(), 'test', 'Terminal', '--seconds', 'x')
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /--seconds takes a whole number from 3 to 120/)
})

test('yt rec stop and test take --force (to go past a busy OBS)', () => {
  assert.equal(run(video(), 'stop', '--bogus').status, 2)
  const r = run(video(), 'stop', '--force')
  assert.notEqual(r.status, 2, r.stderr)
})

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveTool } from '../../yt/lib/dispatch.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { chromeArgs } from '../lib/browser.mjs'

test('the app window has its own empty profile and plays sound from the main process', () => {
  const a = chromeArgs({ url: 'http://localhost:5173', profile: '/m/state/profiles/demo', width: 1280, height: 800 })
  assert.ok(a.includes('--app=http://localhost:5173'))
  assert.ok(a.includes('--user-data-dir=/m/state/profiles/demo'))
  assert.ok(a.some(x => x.startsWith('--disable-features=') && x.includes('AudioServiceOutOfProcess')), 'sound the window capture can record')
  for (const f of ['--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-notifications', '--window-size=1280,800']) assert.ok(a.includes(f), f)
  assert.ok(!a.some(x => x.startsWith('--remote-debugging')), 'no debugging port')
})

test('an app in config names a url and a window scene', () => {
  const base = { slug: 's', title: 'S', pitch: { id: 'p' } }
  assert.deepEqual(validate('video', { ...base, apps: { demo: { url: 'http://localhost:5173', scene: 'App', width: 1280, height: 800 } } }), [])
  assert.notDeepEqual(validate('video', { ...base, apps: { demo: { scene: 'App' } } }), [])
})

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
test('yt app open names the apps it knows', () => {
  assert.deepEqual(resolveTool('app'), { entry: 'app/app.mjs' })
  const dir = mkdtempSync(join(tmpdir(), 'yt-app-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, apps: { demo: { url: 'http://localhost:1', scene: 'Terminal' } } }))
  const run = (...a) => spawnSync(process.execPath, [yt, 'app', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  assert.equal(run().status, 2)
  const r = run('open', 'nope')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no app "nope" in apps \(have: demo\)/)
})

test('optional debug port, position and browser for an app', () => {
  const a = chromeArgs({ url: 'http://x', profile: '/p', debugPort: 9333, x: 10, y: 20 })
  assert.ok(a.includes('--remote-debugging-port=9333'))
  assert.ok(a.includes('--window-position=10,20'))
  assert.ok(chromeArgs({ url: 'http://x', profile: '/p' }).includes('--window-position=80,80'))
  const base = { slug: 's', title: 'S', pitch: { id: 'p' } }
  const ok = { url: 'http://x', scene: 'App', debugPort: 9333, x: 0, y: 40, browser: '/Applications/Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' }
  assert.deepEqual(validate('video', { ...base, apps: { demo: ok } }), [])
  assert.notDeepEqual(validate('video', { ...base, apps: { demo: { ...ok, debugPort: 80 } } }), [])
  assert.notDeepEqual(validate('video', { ...base, apps: { demo: { ...ok, browser: '' } } }), [])
})

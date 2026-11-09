import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { stop } from '../lib/control.mjs'
import { protect } from '../lib/protect.mjs'

test('protect locks a closed raw file with chflags uchg, and a failure is a warning, not an error', () => {
  const calls = []
  assert.deepEqual(protect('/m/a b.mp4', (cmd, args) => { calls.push([cmd, ...args]); return { status: 0 } }), { ok: true, line: 'locked /m/a b.mp4 (chflags nouchg to change it on purpose)' })
  assert.deepEqual(calls, [['chflags', 'uchg', '/m/a b.mp4']])
  const bad = protect('/m/a.mp4', () => ({ status: 1, stderr: 'Operation not permitted' }))
  assert.equal(bad.ok, false)
  assert.match(bad.line, /could not lock \/m\/a\.mp4: Operation not permitted/)
})

test('yt rec stop locks the file OBS wrote, and a failed lock does not fail the stop', async () => {
  const { config } = loadConfig(null)
  let on = true
  const obs = async reqs => reqs.map(([t]) => (t === 'GetRecordStatus' ? { outputActive: on, outputTimecode: 'x' } : t === 'StopRecord' ? ((on = false), { outputPath: '/m/rec.mp4' }) : {}))
  const base = { config, obs, state: mkdtempSync(join(tmpdir(), 'yt-prot-')), alive: () => false, watchPid: () => null, kill: () => {}, caffeinate: { start() {}, stop() {} }, now: () => new Date(), sleep: async () => {} }
  const locked = []
  const r = await stop({ ...base, protect: f => { locked.push(f); return { ok: true, line: `locked ${f}` } } })
  assert.deepEqual(locked, ['/m/rec.mp4'])
  assert.match(r.lines.join('\n'), /locked \/m\/rec\.mp4/)
  on = true
  const r2 = await stop({ ...base, protect: f => ({ ok: false, line: `could not lock ${f}: no` }) })
  assert.equal(r2.ok, true)
  assert.match(r2.lines.join('\n'), /could not lock/)
})

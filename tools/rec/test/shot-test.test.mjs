import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { judgeShot, measureClip, runShotTest } from '../lib/shot-test.mjs'

const th = { minDistinctPerSec: 5, silentDb: -60 }
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const dir = mkdtempSync(join(tmpdir(), 'yt-shot-'))
const ff = args => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args])
  assert.equal(r.status, 0, String(r.stderr))
}

test('a moving picture with a tone on track 1 passes', () => {
  const r = judgeShot({ fps: 30, distinctPerSec: 29.5, tracks: [{ index: 1, meanDb: -24, maxDb: -9 }] }, { tracks: [1] }, th)
  assert.equal(r.ok, true, r.lines.join('\n'))
})

test('a still picture fails on pictures, and says what to do', () => {
  const r = judgeShot({ fps: 30, distinctPerSec: 0.2, tracks: [] }, { tracks: [] }, th)
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /still or frozen: 0\.2 distinct pictures a second \(needs 5\)/)
})

test('a silent or missing track fails and is named', () => {
  const silent = judgeShot({ fps: 30, distinctPerSec: 30, tracks: [{ index: 1, meanDb: -20, maxDb: -6 }, { index: 2, meanDb: -91, maxDb: -91 }] }, { tracks: [1, 2] }, th)
  assert.equal(silent.ok, false)
  assert.match(silent.lines.join('\n'), /track 2 is silent \(max -91 dB\): this scene records no sound/)
  const missing = judgeShot({ fps: 30, distinctPerSec: 30, tracks: [{ index: 1, meanDb: -20, maxDb: -6 }] }, { tracks: [1, 3] }, th)
  assert.match(missing.lines.join('\n'), /track 3 is missing: the file has 1 audio track/)
  const novideo = judgeShot({ fps: null, distinctPerSec: 0, tracks: [] }, { tracks: [] }, th)
  assert.match(novideo.lines.join('\n'), /no picture/)
})

test('measureClip counts distinct pictures and measures each audio track', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const moving = join(dir, 'moving.mp4')
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=2',
    '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', moving])
  const m = measureClip(moving)
  assert.ok(m.distinctPerSec > 20, JSON.stringify(m))
  assert.equal(m.tracks.length, 2)
  assert.ok(m.tracks[0].maxDb > -30)
  assert.ok(m.tracks[1].maxDb < -60)
  assert.equal(judgeShot(m, { tracks: [1] }, th).ok, true)
  assert.equal(judgeShot(m, { tracks: [1, 2] }, th).ok, false)
  const still = join(dir, 'still.mp4')
  ff(['-f', 'lavfi', '-i', 'color=c=gray:size=320x180:rate=30:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', still])
  assert.ok(measureClip(still).distinctPerSec < 1)
})

test('runShotTest records the scene, keeps the file and logs the result for rec start', async () => {
  const { config: base } = loadConfig(null)
  const state = mkdtempSync(join(tmpdir(), 'yt-shot-state-'))
  const sent = []
  let on = false
  const obs = async reqs => reqs.map(([type, data]) => {
    sent.push([type, data])
    if (type === 'GetRecordStatus') return { outputActive: on }
    if (type === 'GetSceneList') return { scenes: [{ sceneName: 'yt Terminal' }] }
    if (type === 'StartRecord') { on = true; return {} }
    if (type === 'StopRecord') { on = false; return { outputPath: '/m/test.mp4' } }
    return {}
  })
  const ctx = { config: { ...base, slug: 'v' }, obs, state, sleep: async () => {}, now: () => new Date('2026-11-09T10:00:00.000Z'), fileReady: async () => true,
    measure: () => ({ fps: 30, distinctPerSec: 30, tracks: [] }) }
  const r = await runShotTest(ctx, 'YT terminal', { seconds: 10 })
  assert.equal(r.ok, true, r.lines.join('\n'))
  assert.deepEqual(sent.filter(([t]) => ['SetCurrentProgramScene', 'StartRecord', 'StopRecord'].includes(t)).map(([t]) => t), ['SetCurrentProgramScene', 'StartRecord', 'StopRecord'])
  assert.match(r.lines.join('\n'), /\/m\/test\.mp4/)
  const logged = JSON.parse(readFileSync(join(state, 'rec-tests.jsonl'), 'utf8').trim())
  assert.deepEqual({ scene: logged.scene, ok: logged.ok, file: logged.file }, { scene: 'yt Terminal', ok: true, file: '/m/test.mp4' })
  on = true
  const busy = await runShotTest(ctx, 'yt Terminal', { seconds: 10 })
  assert.equal(busy.ok, false)
  assert.match(busy.lines.join('\n'), /OBS is recording: stop it first/)
  await assert.rejects(runShotTest(ctx, 'Nope', { seconds: 10 }), /no scene "Nope" in recording\.scenes/)
})

test('a window scene aimed at a terminal app gets a warning that names the cast', async () => {
  const { terminalWarning } = await import('../lib/shot-test.mjs')
  const config = { recording: { terminalApp: '/Applications/Ghostty.app' } }
  assert.match(terminalWarning({ name: 'T', kind: 'window', input: 'T window', window: 'Ghostty.*{session}' }, config), /terminal app \(ghostty\).*yt cast video/)
  assert.match(terminalWarning({ name: 'T', kind: 'window', input: 'x', window: '{session}' }, config), /yt cast video/)
  assert.equal(terminalWarning({ name: 'A', kind: 'window', input: 'App window', window: 'Google Chrome' }, config), null)
  assert.equal(terminalWarning({ name: 'S', kind: 'display', input: 'Ghostty display' }, config), null)
})

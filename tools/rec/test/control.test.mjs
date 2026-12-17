import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { start, status, stop } from '../lib/control.mjs'
import { readRecording, writeRecording } from '../lib/state.mjs'

const base = loadConfig(null).config

// A fake OBS: recording flips on with StartRecord and off with StopRecord; every request is kept.
function fakeObs({ active = false, scene = 'yt Terminal', inputs = { 'Mic/Aux': true } } = {}) {
  const sent = []
  let on = active
  let ms = 0
  const obs = async reqs => reqs.map(([type, data]) => {
    sent.push(type)
    if (type === 'GetRecordStatus') { ms += 1000; return { outputActive: on, outputTimecode: '00:00:01.000', outputDuration: ms } }
    if (type === 'StartRecord') { on = true; return {} }
    if (type === 'StopRecord') { on = false; return { outputPath: '/m/2026-11-09 10-00-00.mp4' } }
    if (type === 'GetCurrentProgramScene') return { sceneName: scene, currentProgramSceneName: scene }
    if (type === 'GetInputList') return { inputs: Object.keys(inputs).map(inputName => ({ inputName })) }
    if (type === 'GetInputMute') return { inputMuted: inputs[data.inputName] }
    return {}
  })
  return { obs, sent }
}

function ctx(over = {}) {
  const state = mkdtempSync(join(tmpdir(), 'yt-rec-ctl-'))
  const killed = []
  const caf = { started: 0, stopped: 0 }
  return {
    config: { ...base, slug: 'v', paths: { ...base.paths, output: join(state, '..') } },
    state,
    alive: pid => pid === 4242,
    spawnWatch: () => 4242,
    watchPid: () => null,
    caffeinate: { start: () => caf.started++, stop: () => caf.stopped++ },
    kill: pid => killed.push(pid),
    now: () => new Date('2026-11-09T10:00:00.000Z'),
    sleep: async () => {},
    killed,
    caf,
    ...over,
  }
}
const passed = (dir, scene = 'yt Terminal', ok = true) => writeFileSync(join(dir, 'rec-tests.jsonl'), JSON.stringify({ at: '1', scene, ok, lines: ok ? [] : ['track 1 is silent'] }) + '\n')

test('start records, writes recording.json with the watchdog pid, and keeps the Mac awake', async () => {
  const c = ctx()
  passed(c.state)
  const { obs, sent } = fakeObs()
  const r = await start({ ...c, obs })
  assert.equal(r.ok, true, r.lines.join('\n'))
  assert.ok(sent.includes('StartRecord'))
  const rec = readRecording(c.state, { alive: c.alive })
  assert.equal(rec.recording, true)
  assert.deepEqual({ watchPid: rec.state.watchPid, scene: rec.state.scene, video: rec.state.video }, { watchPid: 4242, scene: 'yt Terminal', video: 'v' })
  assert.equal(c.caf.started, 1)
  assert.match(r.lines.at(-1), /recording on .*watchdog running/)
})

test('start refuses a scene with no passing shot test, unless forced', async () => {
  const c = ctx()
  const { obs, sent } = fakeObs()
  const r = await start({ ...c, obs })
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /no yt rec test for scene yt Terminal yet: run yt rec test "yt Terminal", or use --force/)
  assert.ok(!sent.includes('StartRecord'))
  passed(c.state, 'yt Terminal', false)
  assert.match((await start({ ...c, obs })).lines.join('\n'), /the last yt rec test for yt Terminal failed \(track 1 is silent\)/)
  const forced = await start({ ...c, obs }, { force: true })
  assert.equal(forced.ok, true)
  assert.ok(sent.includes('StartRecord'))
})

test('start refuses when the mic is live, unless forced', async () => {
  const c = ctx()
  passed(c.state)
  const { obs, sent } = fakeObs({ inputs: { 'Mic/Aux': false } })
  const r = await start({ ...c, obs })
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /"Mic\/Aux" is not muted/)
  assert.ok(!sent.includes('StartRecord'))
})

test('start says when the live scene is not the configured one', async () => {
  const c = ctx()
  passed(c.state, 'App')
  const { obs } = fakeObs({ scene: 'App' })
  const r = await start({ ...c, obs })
  assert.match(r.lines.join('\n'), /live scene is App, not yt Terminal/)
})

test('stop ends the recording, the watchdog and caffeinate, and removes recording.json', async () => {
  const c = ctx({ watchPid: () => 4242 })
  writeRecording(c.state, { startedAt: 'x', watchPid: 4242, scene: 'Terminal', video: 'v' })
  const { obs, sent } = fakeObs({ active: true })
  const r = await stop({ ...c, obs })
  assert.ok(sent.includes('StopRecord'))
  assert.match(r.lines.join('\n'), /stopped, \/m\/2026-11-09 10-00-00\.mp4/)
  assert.match(r.lines.at(-1), /run \/yt:moments/)
  assert.deepEqual(c.killed, [4242])
  assert.equal(c.caf.stopped, 1)
  assert.equal(existsSync(join(c.state, 'recording.json')), false)
})

test('status clears a stale recording file and says so', async () => {
  const c = ctx()
  writeRecording(c.state, { startedAt: 'x', watchPid: 999999, scene: 'Terminal', video: 'v' })
  const { obs } = fakeObs()
  const r = await status({ ...c, obs })
  assert.match(r.lines.join('\n'), /recording off/)
  assert.match(r.lines.join('\n'), /cleared a stale recording\.json \(watchdog 999999 is gone\)/)
  assert.equal(existsSync(join(c.state, 'recording.json')), false)
})

test('status keeps the recording state when the watchdog died but OBS still records, and says so', async () => {
  const c = ctx()
  writeRecording(c.state, { startedAt: 'x', watchPid: 999999, scene: 'yt Terminal', video: 'v' })
  const { obs } = fakeObs({ active: true })
  const r = await status({ ...c, obs })
  assert.match(r.lines.join('\n'), /the watchdog died while OBS records: run yt rec start to bring it back/)
  assert.equal(existsSync(join(c.state, 'recording.json')), true)
})

test('start with a window that is not open yet warns and records', async () => {
  const { obs } = fakeObs()
  const c = ctx({ obs, checkCapture: async () => ({ scene: 'App window', state: 'no window yet' }) })
  const r = await start(c, { force: true })
  assert.equal(r.ok, true)
  assert.match(r.lines.join('\n'), /WARNING the window for "App window" does not exist yet/)
})

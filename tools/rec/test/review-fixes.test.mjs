// Phase 4 review findings, each pinned by a test that failed before its fix.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { ObsError } from '../../obs/lib/obs.mjs'
import { obsProcessRunning, reach } from '../../obs/lib/reach.mjs'
import { start, status, stop } from '../lib/control.mjs'
import { runPreflight } from '../lib/preflight.mjs'
import { castPattern } from '../lib/probe.mjs'
import { readRecording, writeRecording } from '../lib/state.mjs'
import { runShotTest } from '../lib/shot-test.mjs'
import { createWatchdog, runWatch } from '../lib/watchdog.mjs'
import { markerMoments, recMoments } from '../../moments/lib/find.mjs'
import { mergeMoments } from '../../moments/lib/ids.mjs'

const base = loadConfig(null).config
const URL = 'ws://localhost:4455'

test('#1 the OBS process is looked up without case, and an unknown answer is not "not running"', async () => {
  const calls = []
  const run = (cmd, args) => { calls.push([cmd, ...args]); return { status: 0 } }
  assert.equal(obsProcessRunning(run), true)
  assert.deepEqual(calls[0], ['pgrep', '-xi', 'obs'])
  assert.equal(obsProcessRunning(() => ({ status: 1 })), false)
  assert.equal(obsProcessRunning(() => ({ status: 3 })), null)
  assert.equal(obsProcessRunning(() => ({ error: new Error('EPERM') })), null)
  const r = await reach(URL, { connect: async () => ({ ok: false, code: 'ECONNREFUSED' }), obsRunning: () => null })
  assert.equal(r.why, 'blocked')
  assert.match(r.message, /can't reach OBS from here/)
})

// a world where OBS's state and each call can be set per test
function ctxFor({ active = true, statusThrows = false, running = true, stopsAfterPolls = 0 } = {}) {
  const state = mkdtempSync(join(tmpdir(), 'yt-rf-'))
  const sent = []
  let on = active
  let stopAsked = false
  let polls = 0
  const obs = async reqs => reqs.map(([type]) => {
    sent.push(type)
    if (type === 'GetRecordStatus') {
      if (statusThrows) throw new ObsError('OBS is not running')
      if (stopAsked && ++polls > stopsAfterPolls && stopsAfterPolls >= 0) on = false
      return { outputActive: on, outputTimecode: `00:00:${polls}`, outputDuration: 1000 * polls }
    }
    if (type === 'StopRecord') { stopAsked = true; return { outputPath: '/m/a.mp4' } }
    if (type === 'StartRecord') { on = true; return {} }
    if (type === 'GetCurrentProgramScene') return { currentProgramSceneName: 'yt Terminal' }
    if (type === 'GetInputList') return { inputs: [{ inputName: 'Mic/Aux' }] }
    if (type === 'GetInputMute') return { inputMuted: false }
    return {}
  })
  const killed = []
  const caf = { stopped: 0, started: 0 }
  return {
    sent, killed, caf,
    ctx: { config: { ...base, slug: 'v' }, obs, state, alive: pid => pid === 4242, spawnWatch: () => 4242, watchPid: () => 4242, obsRunning: () => running,
      caffeinate: { start: () => caf.started++, stop: () => caf.stopped++ }, kill: pid => killed.push(pid), now: () => new Date('2026-11-09T10:00:00Z'), sleep: async () => {} },
  }
}

test('#2 preflight finds the cast by its process, not by what zellij says the pane runs', async () => {
  const layout = { hideFloating: false, floating: 0, floatingNames: [], panes: { agent: 'node' } }
  let ms = 0
  const d = { recordStatus: async () => { ms += 3000; return { outputActive: true, outputTimecode: 'x', outputDuration: ms } }, now: () => ms, sleep: async () => {}, watchPid: () => 1,
    checkCapture: async () => ({ scene: 'T', state: 'live' }), audio: async () => [], layout: () => layout, session: 'v', agentPanes: ['agent'], paneRunsSomething: () => true,
    heavyJobs: async () => [], freeGb: () => 400, minFreeGb: 50, speedMin: 0.95, caffeinateAlive: () => true }
  const cast = (r, yes) => r.find(c => c.name === 'agent pane records a terminal cast').ok === yes
  assert.ok(cast(await runPreflight({ ...d, paneCasting: () => true }), true))
  assert.ok(cast(await runPreflight({ ...d, paneCasting: () => false }), false))
})

test('#2 the cast process pattern names the pane and this video\'s casts folder, escaped', () => {
  const re = new RegExp(castPattern('agent', '/v/my video (1)'))
  assert.ok(re.test('asciinema rec --quiet --title agent --command /bin/zsh /v/my video (1)/casts/2026-11-09-100000-agent.cast'))
  assert.ok(!re.test('asciinema rec --quiet --title agent --command /bin/zsh /other/casts/2026-11-09-100000-agent.cast'))
  assert.ok(!re.test('asciinema rec --quiet --title agent2 --command /bin/zsh /v/my video (1)/casts/x.cast'))
})

test('#2 the watchdog does not warn about a cast that is running', async () => {
  const logs = []
  const d = { config: { ...base, slug: 'v' }, obs: async reqs => reqs.map(([t]) => (t === 'GetRecordStatus' ? { outputActive: true, outputDuration: 0 } : t === 'GetStats' ? { renderSkippedFrames: 0 } : { currentProgramSceneName: 'None' })),
    now: () => 0, log: m => logs.push(m), marker: async () => {}, layout: () => ({ hideFloating: false, floating: 0, floatingNames: [], panes: { agent: 'node' } }), reembed: () => [],
    heavyJobs: async () => [], paneCasting: () => true, clearRecording: () => {} }
  await createWatchdog(d).step()
  assert.ok(!logs.some(l => /not recording a terminal cast/.test(l)), logs.join('\n'))
})

test('#3 a stop OBS ignores keeps the recording state and fails', async () => {
  const w = ctxFor({ stopsAfterPolls: 10_000 })
  writeRecording(w.ctx.state, { startedAt: 'x', watchPid: 4242, scene: 'Terminal', video: 'v' })
  const r = await stop(w.ctx)
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /still says recording/)
  assert.equal(readRecording(w.ctx.state, { alive: w.ctx.alive }).recording, true)
  assert.deepEqual(w.killed, [])
  assert.equal(w.caf.stopped, 0)
})

test('#4 stop and status clear the state when OBS is gone', async () => {
  for (const fn of [stop, status]) {
    const w = ctxFor({ statusThrows: true, running: false })
    writeRecording(w.ctx.state, { startedAt: 'x', watchPid: 4242, scene: 'Terminal', video: 'v' })
    const r = await fn(w.ctx)
    assert.match(r.lines.join('\n'), /OBS is not running: cleared the recording state/, fn.name)
    assert.equal(existsSync(join(w.ctx.state, 'recording.json')), false, fn.name)
    assert.deepEqual(w.killed, [4242], fn.name)
  }
  const w = ctxFor({ statusThrows: true, running: true })
  await assert.rejects(stop(w.ctx), /OBS is not running/, 'OBS alive but out of reach: nothing is cleared')
})

test('#4 the watchdog ends and clears the state after three rounds with OBS gone', async () => {
  let cleared = 0
  const logs = []
  const d = { config: { ...base, slug: 'v' }, obs: async () => { throw new ObsError('OBS is not running') }, obsRunning: () => false, now: () => 0, log: m => logs.push(m), marker: async () => {}, clearRecording: () => cleared++ }
  const end = await runWatch(createWatchdog(d), { sleep: async () => {}, log: m => logs.push(m), marker: async () => {}, intervalMs: 1 })
  assert.equal(end, 'done')
  assert.equal(cleared, 1)
  assert.match(logs.join('\n'), /OBS is gone/)
})

test('#5 start adopts a recording that is already running even when a check fails', async () => {
  const w = ctxFor({ active: true })
  w.ctx.watchPid = () => null
  const r = await start(w.ctx)
  assert.equal(r.ok, true)
  assert.match(r.lines.join('\n'), /already recording.*watchdog started anyway/s)
  assert.match(r.lines.join('\n'), /Mic\/Aux/)
  assert.equal(readRecording(w.ctx.state, { alive: w.ctx.alive }).recording, true)
  assert.ok(!w.sent.includes('StartRecord'))
})

test('#6 yt cast is a heavy command for the hooks', () => {
  const heavy = base.guard.heavyCommands.map(p => new RegExp(p))
  for (const cmd of ['yt cast video casts/a.cast', 'agg in.cast out.gif']) assert.ok(heavy.some(re => re.test(cmd)), cmd)
})

test('#6 #U3 yt cast video refuses while recording, and never writes into the raw casts folder', () => {
  const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
  const root = mkdtempSync(join(tmpdir(), 'yt-castrf-'))
  const out = join(root, 'out')
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: out } }))
  mkdirSync(join(root, 'casts'))
  const cast = join(root, 'casts', 'a.cast')
  writeFileSync(cast, JSON.stringify({ version: 3, term: { cols: 2, rows: 2 }, timestamp: 0 }) + '\n' + JSON.stringify([0.5, 'o', 'x']) + '\n')
  const run = (...a) => spawnSync(process.execPath, [yt, 'cast', 'video', ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: root } })
  for (const bad of [cast, join(root, 'casts', 'a.mp4'), join(root, 'raw', 'a.mp4')]) {
    const r = run(cast, '--out', bad)
    assert.equal(r.status, 1, bad)
    assert.match(r.stderr, /raw folder/, bad)
  }
  mkdirSync(join(out, 'state'), { recursive: true })
  writeFileSync(join(out, 'state', 'recording.json'), '{}')
  const busy = run(cast)
  assert.equal(busy.status, 1)
  assert.match(busy.stderr, /OBS is recording/)
})

test('#7 a marker voided after mining is dropped from moments.json on the next run', () => {
  const old = [{ id: 'm-aaaaaaaa', at: '2026-11-09T10:00:00.000Z', side: 'obs', kind: 'marker', text: 'oops', marker: 'k-2', where: [] }, { id: 'm-bbbbbbbb', at: '2026-11-09T10:01:00.000Z', side: 'agent', kind: 'prompt', text: 'x', where: [] }]
  assert.deepEqual(mergeMoments(old, [], { voidedMarkers: new Set(['k-2']) }).map(m => m.id), ['m-bbbbbbbb'])
  assert.equal(markerMoments([{ id: 'k-3', at: '2026-11-09T10:00:00.000Z', name: 'n', chapter: true }])[0].marker, 'k-3')
})

test('#8 the record-prep skill has the owner start the session in the recorded window', () => {
  const text = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'skills', 'record-prep', 'SKILL.md'), 'utf8')
  assert.match(text, /the owner types `yt session start` in the terminal window the scene captures/)
})

test('#U1 a repointed capture becomes a moment', () => {
  const r = recMoments('2026-11-09T10:00:00.000Z watch: Terminal capture stalled at 00:01:00, repointed to window 5\n')
  assert.equal(r.length, 1)
})

test('#U2 a marker without a chapter says why, not "OBS not recording"', () => {
  const [m] = markerMoments([{ id: 'k-1', at: '2026-11-09T10:00:00.000Z', name: 'x', chapter: false, error: "can't reach OBS from here" }])
  assert.match(m.text, /logged only, no OBS chapter: can't reach OBS from here/)
  assert.doesNotMatch(m.text, /OBS not recording/)
})

test('#U4 a shot test that fails mid-way stops the recording and puts the scene back', async () => {
  const sent = []
  let on = false
  const obs = async reqs => reqs.map(([type, data]) => {
    sent.push([type, data])
    if (type === 'GetRecordStatus') return { outputActive: on }
    if (type === 'GetSceneList') return { scenes: [{ sceneName: 'yt Terminal' }, { sceneName: 'App' }] }
    if (type === 'GetCurrentProgramScene') return { currentProgramSceneName: 'App' }
    if (type === 'StartRecord') { on = true; return {} }
    if (type === 'StopRecord') { on = false; return { outputPath: '/m/t.mp4' } }
    return {}
  })
  const ctx = { config: { ...base, slug: 'v' }, obs, state: mkdtempSync(join(tmpdir(), 'yt-u4-')), sleep: async () => { throw new Error('interrupted') }, now: () => new Date(), fileReady: async () => true, measure: () => ({}) }
  await assert.rejects(runShotTest(ctx, 'yt Terminal'), /interrupted/)
  assert.ok(sent.some(([t]) => t === 'StopRecord'), 'the recording was stopped')
  assert.deepEqual(sent.filter(([t]) => t === 'SetCurrentProgramScene').map(([, d]) => d.sceneName), ['yt Terminal', 'App'])
})

test('#U5 a log write that throws does not kill the watchdog', async () => {
  let n = 0
  const wd = { step: async () => { n++; if (n === 1) throw new Error('boom'); return { done: n >= 3 } } }
  const end = await runWatch(wd, { sleep: async () => {}, log: () => { throw new Error('disk full') }, marker: async () => {}, intervalMs: 1 })
  assert.equal(end, 'done')
})

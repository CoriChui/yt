import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { ObsError } from '../../obs/lib/obs.mjs'
import { createWatchdog, runWatch } from '../lib/watchdog.mjs'

const base = loadConfig(null).config
const config = {
  ...base,
  slug: 'v',
  recording: { ...base.recording, scenes: { ...base.recording.scenes, Screen: { input: 'Display', kind: 'display' } } },
}

// A fake world for one watchdog: OBS state, the session, and everything the watchdog did.
function world({ scene = 'yt Terminal', active = true } = {}) {
  const w = { scene, active, t: 0, logs: [], markers: [], recreated: [], sampled: [], cleared: 0, samples: [] }
  w.deps = {
    config,
    obs: async reqs => reqs.map(([type]) => {
      if (type === 'GetRecordStatus') return { outputActive: w.active, outputTimecode: '00:00:10.000', outputDuration: w.t }
      if (type === 'GetCurrentProgramScene') return { currentProgramSceneName: w.scene }
      if (type === 'GetStats') return { renderSkippedFrames: 0 }
      return {}
    }),
    now: () => w.t,
    log: m => w.logs.push(m),
    marker: async name => { w.markers.push(name) },
    layout: () => ({ hideFloating: false, floating: 0, floatingNames: [], panes: { agent: 'asciinema' } }),
    reembed: () => [],
    paneCasting: () => true,
    heavyJobs: async () => [],
    sample: async cfg => { w.sampled.push(cfg.input); return w.samples.shift() ?? { win: 'a', obs: 'x' } },
    measureRate: async () => ({ win: 1, obs: 20, moving: 0.8 }),
    recreate: async cfg => { w.recreated.push(cfg.input); return 77 },
    writeRate: () => {},
    clearRecording: () => { w.cleared++ },
  }
  return w
}

test('a display scene is never sampled or recreated', async () => {
  const w = world({ scene: 'Screen' })
  const wd = createWatchdog(w.deps)
  for (let i = 0; i < 4; i++) { w.t += 10_000; await wd.step() }
  assert.deepEqual(w.sampled, [])
  assert.deepEqual(w.recreated, [])
})

test('two stalled samples in a row repoint the window and drop a marker', async () => {
  const w = world()
  w.samples = [{ win: 'a', obs: 'x' }, { win: 'b', obs: 'x' }, { win: 'c', obs: 'x' }]
  const wd = createWatchdog(w.deps)
  for (let i = 0; i < 3; i++) { w.t += 10_000; await wd.step() }
  assert.deepEqual(w.recreated, ['yt terminal window'])
  assert.deepEqual(w.markers, ['capture restarted (yt Terminal)'])
})

test('a recording that was seen and then stopped ends the watch and clears recording.json', async () => {
  const w = world()
  const wd = createWatchdog(w.deps)
  w.t += 10_000
  assert.equal((await wd.step()).done, false)
  w.active = false
  assert.equal((await wd.step()).done, true)
  assert.equal(w.cleared, 1)
  assert.match(w.logs.at(-1), /recording stopped/)
})

test('an error in one step is logged and the next step runs; three in a row drop one marker and the watch goes on', async () => {
  const logs = []
  const markers = []
  let n = 0
  const wd = { step: async () => { n++; if (n <= 4) throw n === 1 ? new Error('boom') : new ObsError('OBS did not answer in time'); return { done: n >= 6 } } }
  const end = await runWatch(wd, { sleep: async () => {}, log: m => logs.push(m), marker: async m => { markers.push(m) }, intervalMs: 1 })
  assert.equal(end, 'done')
  assert.equal(n, 6)
  assert.match(logs[0], /watch: Error: boom/)
  assert.equal(logs.filter(l => /did not answer/.test(l)).length, 1, 'a repeated error is logged once')
  assert.deepEqual(markers, ['watchdog errors'])
})

test('checkCapture: two samples, a stalled capture is repointed, other scene kinds are not watched', async () => {
  const { checkCapture } = await import('../lib/watchdog.mjs')
  const w = world()
  w.samples = [{ win: 'a', obs: 'x' }, { win: 'b', obs: 'x' }]
  assert.deepEqual(await checkCapture({ ...w.deps, sleep: async () => {} }), { scene: 'yt Terminal', state: 'stalled, recreated' })
  assert.deepEqual(w.recreated, ['yt terminal window'])
  w.samples = [{ win: 'a', obs: 'x' }, { win: 'b', obs: 'y' }]
  assert.deepEqual(await checkCapture({ ...w.deps, sleep: async () => {} }), { scene: 'yt Terminal', state: 'live' })
  const d = world({ scene: 'Screen' })
  const r = await checkCapture({ ...d.deps, sleep: async () => {} })
  assert.equal(r.scene, 'Screen')
  assert.equal(r.state, 'not watched')
  assert.deepEqual(d.sampled, [])
})

test('checkCapture says why a scene is not watched and what to do', async () => {
  const { checkCapture } = await import('../lib/watchdog.mjs')
  // a display capture: only window captures stall
  const screen = await checkCapture({ ...world({ scene: 'Screen' }).deps, sleep: async () => {} })
  assert.match(screen.why, /"Screen" is a display capture, not a window capture/)
  assert.match(screen.why, /switch OBS to "yt Terminal" \(recording\.liveScene\) and run yt rec check again/)
  // an OBS scene video.json does not know (OBS shows it while nothing records)
  const other = await checkCapture({ ...world({ scene: 'Terminal', active: false }).deps, sleep: async () => {} })
  assert.equal(other.state, 'not watched')
  assert.match(other.why, /OBS shows the scene "Terminal", which is not in recording\.scenes/)
  assert.match(other.why, /switch OBS to "yt Terminal" \(recording\.liveScene\) and run yt rec check again, or add "Terminal" to recording\.scenes/)
})

test('checkCaptureWaiting: a missing window is the state "no window yet", other errors still throw', async () => {
  const { checkCaptureWaiting } = await import('../lib/watchdog.mjs')
  const { ObsError } = await import('../../obs/lib/obs.mjs')
  const missing = async () => { throw new ObsError('no window matching /Chrome/ for "App window"') }
  assert.deepEqual(await checkCaptureWaiting({ obs: missing }), { scene: 'App window', state: 'no window yet' })
  const other = async () => { throw new ObsError('OBS closed the connection') }
  await assert.rejects(() => checkCaptureWaiting({ obs: other }), /closed the connection/)
})

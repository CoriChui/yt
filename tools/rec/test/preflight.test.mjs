import assert from 'node:assert/strict'
import { test } from 'node:test'

import { runPreflight } from '../lib/preflight.mjs'

const layout = { hideFloating: false, floating: 0, floatingNames: [], panes: { agent: 'asciinema' } }
let ms = 0
// everything fine; each test breaks one thing
const good = () => ({
  recordStatus: async () => { ms += 3000; return { outputActive: true, outputTimecode: '00:01:00.000', outputDuration: ms } },
  now: () => ms,
  sleep: async () => {},
  watchPid: () => 4242,
  checkCapture: async () => ({ scene: 'Terminal', state: 'live' }),
  audio: async () => [],
  layout: () => layout,
  session: 'v',
  agentPanes: ['agent'],
  paneRunsSomething: () => true,
  heavyJobs: async () => [],
  freeGb: () => 400,
  minFreeGb: 50,
  speedMin: 0.95,
  caffeinateAlive: () => true,
})

test('preflight: all clear lists every check in order', async () => {
  const r = await runPreflight(good())
  assert.deepEqual(r.filter(c => !c.ok), [])
  assert.deepEqual(r.map(c => c.name), [
    'OBS is recording', 'recording at full speed', 'watchdog running', 'capture live (not stalled)', 'OBS audio for the live scene',
    'recording session running', 'agent pane records a terminal cast', 'agent agent running in its pane', 'agent panes in the layout',
    'no floating pane on screen', 'no heavy jobs outside the recording', 'disk space for recording', 'Mac kept awake (caffeinate)',
  ])
})

test('preflight: each broken thing is one FAIL with its detail', async () => {
  const cases = [
    [{ recordStatus: async () => ({ outputActive: false }) }, 'OBS is recording', /yt rec start/],
    [{ recordStatus: async () => { ms += 3000; return { outputActive: true, outputDuration: ms * 0.5 } } }, 'recording at full speed', /%/],
    [{ watchPid: () => null }, 'watchdog running', /yt rec start/],
    [{ checkCapture: async () => ({ scene: 'Terminal', state: 'stalled, recreated' }) }, 'capture live (not stalled)', /Terminal: stalled, recreated/],
    [{ audio: async () => ['"Mic/Aux" is not muted'] }, 'OBS audio for the live scene', /Mic\/Aux/],
    [{ paneRunsSomething: () => false }, 'agent agent running in its pane', /start the agent/],
    [{ layout: () => ({ ...layout, floating: 1, floatingNames: ['agent'] }) }, 'agent panes in the layout', /agent floating/],
    [{ layout: () => ({ ...layout, floating: 1, floatingNames: ['shell'] }) }, 'no floating pane on screen', /exit the shell/],
    [{ heavyJobs: async () => [{ comm: '/usr/bin/ffmpeg', cpu: 300 }] }, 'no heavy jobs outside the recording', /ffmpeg 300%/],
    [{ freeGb: () => 20 }, 'disk space for recording', /20 GB free/],
    [{ caffeinateAlive: () => false }, 'Mac kept awake (caffeinate)', /yt rec start/],
  ]
  for (const [over, name, detail] of cases) {
    const failed = (await runPreflight({ ...good(), ...over })).filter(c => !c.ok)
    assert.ok(failed.some(c => c.name === name && detail.test(c.detail)), `${name}: ${JSON.stringify(failed)}`)
  }
  const noSession = (await runPreflight({ ...good(), layout: () => null })).filter(c => !c.ok).map(c => c.name)
  assert.ok(noSession.includes('recording session running'))
  assert.ok(noSession.includes('agent pane records a terminal cast'))
})

test('preflight: allowed and ignored floating panes do not count', async () => {
  const shown = () => ({ ...layout, floating: 2, floatingNames: ['tool-a', 'shell'] })
  const r = await runPreflight({ ...good(), layout: shown }, { allow: 1, ignorePrefix: 'tool-' })
  assert.ok(r.find(c => c.name.startsWith('no floating pane on screen')).ok)
})

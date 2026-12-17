import assert from 'node:assert/strict'
import { test } from 'node:test'

import { preflightLines, runPreflight } from '../lib/preflight.mjs'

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
  paneCasting: () => true,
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
})

test('preflight: allowed and ignored floating panes do not count', async () => {
  const shown = () => ({ ...layout, floating: 2, floatingNames: ['tool-a', 'shell'] })
  const r = await runPreflight({ ...good(), layout: shown }, { allow: 1, ignorePrefix: 'tool-' })
  assert.ok(r.find(c => c.name.startsWith('no floating pane on screen')).ok)
})

test('preflight: candidates missing or unpicked in a new folder is a FAIL with the reason', async () => {
  const name = 'packaging candidates checked and picked'
  const run = detail => runPreflight({ ...good(), candidates: () => ({ ok: false, warn: false, detail }) })
  const failed = (await run('no packaging/candidates.json; /yt:candidates drafts it')).filter(c => !c.ok)
  assert.deepEqual(failed.map(c => c.name), [name])
  assert.match(failed[0].detail, /\/yt:candidates/)
  const lines = preflightLines(await run('no pick: the owner picks a title and a thumbnail (/yt:candidates)'))
  assert.ok(lines.some(l => l.startsWith('FAIL') && l.includes(name) && /no pick/.test(l)))
  assert.equal(lines.at(-1), 'preflight: 1 failed. Fix these before going on camera.')
})

test('preflight: an old folder without candidates gets a warn line and stays all clear', async () => {
  const results = await runPreflight({ ...good(), candidates: () => ({ ok: true, warn: true, detail: 'no packaging/candidates.json (a folder from before candidates)' }) })
  assert.deepEqual(results.filter(c => !c.ok), [])
  const lines = preflightLines(results)
  assert.ok(lines.some(l => l.startsWith('warn') && /before candidates/.test(l)), lines.join('\n'))
  assert.equal(lines.at(-1), 'preflight: all clear')
})

test('preflight: the candidates check sits after the wall check and before the awake check', async () => {
  const names = (await runPreflight({ ...good(), wall: () => ({ ok: true, detail: '' }), candidates: () => ({ ok: true, warn: false, detail: '' }) })).map(c => c.name)
  const at = names.indexOf('packaging candidates checked and picked')
  assert.ok(at > names.indexOf('the wall holds (tested since its settings changed)'))
  assert.equal(names[at + 1], 'Mac kept awake (caffeinate)')
})

test('preflight: a window that opens later is a warning, not a failure', async () => {
  const r = await runPreflight({ ...good(), checkCapture: async () => ({ scene: 'App', state: 'no window yet' }) })
  const c = r.find(x => x.name === 'capture live (not stalled)')
  assert.equal(c.ok, true)
  assert.equal(c.warn, true)
  assert.match(c.detail, /window not open yet/)
})

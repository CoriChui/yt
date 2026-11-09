import assert from 'node:assert/strict'
import { test } from 'node:test'

import { busyReasons, obsClients } from '../lib/busy.mjs'

const LSOF = `COMMAND     PID           USER   FD   TYPE             DEVICE SIZE/OFF NODE NAME
OBS       23965 konstantintsoy   28u  IPv6 0xa2a991f267d1fc5d      0t0  TCP *:4455 (LISTEN)
OBS       23965 konstantintsoy   31u  IPv4 0xa2a991f267d1fc5e      0t0  TCP 127.0.0.1:4455->127.0.0.1:52344 (ESTABLISHED)
node       4321 konstantintsoy   23u  IPv4 0xa2a991f267d1fc5f      0t0  TCP 127.0.0.1:52344->127.0.0.1:4455 (ESTABLISHED)
streamdeck 777 konstantintsoy   12u  IPv6 0xa2a991f267d1fc60      0t0  TCP [::1]:61000->[::1]:4455 (ESTABLISHED)
`

test('the programs connected to OBS are read from lsof, without OBS itself', () => {
  assert.deepEqual(obsClients(LSOF, 4455), [{ command: 'node', pid: 4321 }, { command: 'streamdeck', pid: 777 }])
  assert.deepEqual(obsClients('', 4455), [])
})

test('another program connected, or OBS recording without us, is a reason to keep out', () => {
  const r = busyReasons({ clients: obsClients(LSOF, 4455), ownPids: [777], recordingOutside: false })
  assert.deepEqual(r, ['another program is connected to OBS: node 4321'])
  assert.deepEqual(busyReasons({ clients: [], ownPids: [], recordingOutside: true }), ['OBS is recording, but no video of ours started it'])
  assert.deepEqual(busyReasons({ clients: obsClients(LSOF, 4455), ownPids: [4321, 777], recordingOutside: false }), [], 'our own watchdog is not someone else')
})

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { busyFor } from '../lib/busy.mjs'

const lsofWith = pid => `COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
node ${pid} me 23u IPv4 0x1 0t0 TCP 127.0.0.1:52344->127.0.0.1:4455 (ESTABLISHED)
`
function videoWith({ recordingFile = false } = {}) {
  const out = mkdtempSync(join(tmpdir(), 'yt-busy-'))
  mkdirSync(join(out, 'state'), { recursive: true })
  if (recordingFile) writeFileSync(join(out, 'state', 'recording.json'), JSON.stringify({ watchPid: 999999 }))
  return { config: { obs: { url: 'ws://localhost:4455' }, paths: { output: out, outputBase: join(out, '..') } }, recordingFile: join(out, 'state', 'recording.json') }
}

test('our own watchdog connected to OBS does not make OBS busy', async () => {
  const v = videoWith()
  const r = await busyFor({ ...v, root: '/v', watchPid: 4321, recordingNow: async () => false, run: () => ({ stdout: lsofWith(4321) }) })
  assert.deepEqual(r, [])
  const other = await busyFor({ ...v, root: '/v', watchPid: 4321, recordingNow: async () => false, run: () => ({ stdout: lsofWith(5555) }) })
  assert.deepEqual(other, ['another program is connected to OBS: node 5555'])
})

test('stopping our own recording after its watchdog died is not someone else\'s recording', async () => {
  const v = videoWith({ recordingFile: true })
  const base = { ...v, root: '/v', watchPid: null, recordingNow: async () => true, run: () => ({ stdout: '' }) }
  assert.deepEqual(await busyFor({ ...base, forStop: true }), [])
  assert.deepEqual(await busyFor({ ...base, forStop: false }), ['OBS is recording, but no video of ours started it'])
})

test('yt obs and yt rec both ask busyFor, with the watchdog exempt', async () => {
  const { readFileSync } = await import('node:fs')
  const { FOUNDATION_ROOT } = await import('../../core/lib/foundation.mjs')
  for (const f of ['tools/obs/obs.mjs', 'tools/rec/rec.mjs']) {
    const s = readFileSync(join(FOUNDATION_ROOT, f), 'utf8')
    assert.match(s, /busyFor\(\{[^}]*watchPid/, f)
    assert.doesNotMatch(s, /checkBusy\(/, `${f} goes through busyFor`)
  }
})

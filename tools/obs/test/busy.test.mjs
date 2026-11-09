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

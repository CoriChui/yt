// yt session start and attach, with zellij, the window opener and the terminal faked: nothing real starts.
// The refusal and the warnings must reach the caller's own terminal, before any window opens (review 2026-11-13).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { attachSession, startSession } from '../lib/steps.mjs'

const config = { slug: 'mdc', recording: { panes: [{ name: 'agent' }, { name: 'notes' }], terminalApp: '/Apps/Term.app', windowTitle: '{session} | recording' } }
const dump = (names) => `layout {\n    tab name="main" {\n        pane split_direction="vertical" {\n${names.map((n) => `            pane command="/n/node" name="${n}" {\n                args "/f/yt.mjs" "session" "pane" "${n}"\n            }`).join('\n')}\n        }\n    }\n}\n`
const OWNER = 'layout {\n    tab name="work" {\n        pane command="yazi" name="yazi"\n        pane command="lazygit" name="lazygit"\n    }\n}\n'

// Every call and every printed line, in order.
function fakeIo({ sessions = [], dumps = {} } = {}) {
  const events = []
  const io = {
    node: '/n/node',
    yt: '/f/yt.mjs',
    layoutPath: '/out/state/session-layout.kdl',
    exists: () => true,
    run: (cmd, args) => {
      events.push(`run ${cmd} ${args.join(' ')}`)
      if (cmd === 'zellij' && args[0] === 'list-sessions') return { status: 0, stdout: sessions.map((s) => `${s}\n`).join('') }
      if (cmd === 'zellij' && args[3] === 'dump-layout') return dumps[args[1]] === undefined ? { status: 1, stdout: '' } : { status: 0, stdout: dumps[args[1]] }
      return { status: 0, stdout: '', stderr: '' }
    },
    interactive: (cmd, args) => { events.push(`interactive ${cmd} ${args.join(' ')}`); return 0 },
    writeLayout: (path) => events.push(`write ${path}`),
    out: (line) => events.push(`out ${line}`),
    err: (line) => events.push(`err ${line}`),
  }
  return { io, events }
}
const opened = (events) => events.some((e) => /^run open /.test(e))

test('start refuses in the caller\'s terminal and opens no window when the session is not a recording session', () => {
  const { io, events } = fakeIo({ sessions: ['mdc-rec'], dumps: { 'mdc-rec': OWNER } })
  assert.equal(startSession({ config, root: '/v/mdc', io }), 1)
  assert.ok(!opened(events), events.join('\n'))
  assert.ok(events.some((e) => /^err yt session start: the zellij session "mdc-rec" is not this video's recording session/.test(e)), events.join('\n'))
})

test('start prints the stale-session warning before it opens the window', () => {
  const { io, events } = fakeIo({ sessions: ['mdc-rec'], dumps: { 'mdc-rec': dump(['agent']) } })
  assert.equal(startSession({ config, root: '/v/mdc', io }), 0)
  const warn = events.findIndex((e) => /^err yt session start: warning: .*video\.json has agent, notes/.test(e))
  const open = events.findIndex((e) => /^run open -na \/Apps\/Term\.app/.test(e))
  assert.ok(warn >= 0 && open > warn, events.join('\n'))
})

test('start opens the window with no warning when no session by that name runs yet', () => {
  const { io, events } = fakeIo({ sessions: ['mdc'] })
  assert.equal(startSession({ config, root: '/v/mdc', io }), 0)
  assert.ok(opened(events))
  assert.ok(!events.some((e) => /^err /.test(e)), events.join('\n'))
  assert.ok(events.some((e) => /^out session: opened a window titled "mdc-rec \| recording"/.test(e)))
})

test('attach still refuses on its own: nothing is attached or created', () => {
  const { io, events } = fakeIo({ sessions: ['mdc-rec'], dumps: { 'mdc-rec': OWNER } })
  assert.equal(attachSession({ config, root: '/v/mdc', io }), 1)
  assert.ok(!events.some((e) => /^interactive /.test(e)), events.join('\n'))
  assert.ok(events.some((e) => /^err yt session attach: the zellij session "mdc-rec" is not this video's recording session/.test(e)))
})

test('attach warns, then attaches to a stale recording session; it creates a missing one from the layout', () => {
  const stale = fakeIo({ sessions: ['mdc-rec'], dumps: { 'mdc-rec': dump(['agent']) } })
  assert.equal(attachSession({ config, root: '/v/mdc', io: stale.io }), 0)
  const warn = stale.events.findIndex((e) => /^err yt session attach: warning: /.test(e))
  const attach = stale.events.findIndex((e) => e === 'interactive zellij attach mdc-rec')
  assert.ok(warn >= 0 && attach > warn, stale.events.join('\n'))
  const fresh = fakeIo({ sessions: [] })
  assert.equal(attachSession({ config, root: '/v/mdc', io: fresh.io }), 0)
  assert.ok(fresh.events.includes('write /out/state/session-layout.kdl'))
  assert.ok(fresh.events.some((e) => /^interactive zellij --session mdc-rec --new-session-with-layout \/out\/state\/session-layout\.kdl/.test(e)), fresh.events.join('\n'))
})

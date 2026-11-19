// yt session run / keys with zellij faked: nothing real is typed. The target must be this video's own
// recording session; anything else is refused before a single key is sent.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { parseTyping, typeIntoPane } from '../lib/steps.mjs'
import { agentLine, commandLine, findPane } from '../lib/type.mjs'

const config = { slug: 'mdc', recording: { panes: [{ name: 'agent' }, { name: 'notes' }] } }
const dump = (names) => `layout {\n    tab name="main" {\n${names.map((n) => `        pane command="/n/node" name="${n}" {\n            args "/f/yt.mjs" "session" "pane" "${n}"\n        }`).join('\n')}\n    }\n}\n`
const OWNER = 'layout {\n    tab name="work" {\n        pane command="yazi" name="yazi"\n    }\n}\n'
const panes = [
  { id: 0, is_plugin: true, title: 'tab-bar', terminal_command: null },
  { id: 3, is_plugin: false, title: 'agent', terminal_command: '/n/node /f/yt.mjs session pane agent', exited: false },
  { id: 4, is_plugin: false, title: 'notes', terminal_command: '/n/node /f/yt.mjs session pane notes', exited: false },
]

function fake({ sessions = ['mdc-rec'], layout = dump(['agent', 'notes']), list = panes } = {}) {
  const calls = []
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(' '))
    if (args[0] === 'list-sessions') return { status: 0, stdout: sessions.join('\n') }
    if (args.includes('dump-layout')) return layout === null ? { status: 1, stdout: '' } : { status: 0, stdout: layout }
    if (args.includes('list-panes')) return { status: 0, stdout: JSON.stringify(list) }
    return { status: 0, stdout: '', stderr: '' }
  }
  return { run, calls }
}
const typed = (calls) => calls.filter((c) => /write-chars|send-keys/.test(c))

test('run types the command and Enter into the pane\'s own id', () => {
  const { run, calls } = fake()
  const r = typeIntoPane({ config, parsed: parseTyping('run', ['notes', '--', 'ls', '-la', 'my dir']), run })
  assert.equal(r.ok, true, r.message)
  assert.deepEqual(typed(calls), [
    "zellij -s mdc-rec action write-chars -p terminal_4 ls -la 'my dir'",
    'zellij -s mdc-rec action send-keys -p terminal_4 Enter',
  ])
})

test('one argument is a whole command line, typed as it is', () => {
  assert.equal(commandLine(['cd x && ls | head']), 'cd x && ls | head')
  assert.throws(() => commandLine(['a\nb']), /line break/)
  assert.throws(() => commandLine(['  ']), /no command/)
})

test('--agent builds the runtime command with a permission mode and the pane name, never a literal vendor word', () => {
  assert.equal(agentLine({ pane: 'agent', mode: 'acceptEdits' }), `${runtimeName()} --permission-mode acceptEdits -n agent`)
  assert.throws(() => agentLine({ pane: 'agent', mode: 'yolo' }), /not one of/)
  const { run, calls } = fake()
  const r = typeIntoPane({ config: { ...config, recording: { ...config.recording, agentMode: 'plan' } }, parsed: parseTyping('run', ['agent', '--agent']), run })
  assert.equal(r.ok, true)
  assert.match(typed(calls)[0], new RegExp(`terminal_3 ${runtimeName()} --permission-mode plan -n agent$`))
  const m = typeIntoPane({ config, parsed: parseTyping('run', ['agent', '--agent', '--mode', 'bypassPermissions']), run })
  assert.match(m.message, /--permission-mode bypassPermissions/)
})

test('keys sends text first, then one send-keys per key', () => {
  const { run, calls } = fake()
  const r = typeIntoPane({ config, parsed: parseTyping('keys', ['agent', '--text', '1', 'Enter', 'Ctrl c']), run })
  assert.equal(r.ok, true)
  assert.deepEqual(typed(calls), [
    'zellij -s mdc-rec action write-chars -p terminal_3 1',
    'zellij -s mdc-rec action send-keys -p terminal_3 Enter',
    'zellij -s mdc-rec action send-keys -p terminal_3 Ctrl c',
  ])
})

test('refuses a session that is not running, with nothing typed', () => {
  const { run, calls } = fake({ sessions: ['mdc'] })
  const r = findPane({ config, name: 'agent', run })
  assert.equal(r.ok, false)
  assert.match(r.message, /"mdc-rec" is not running/)
  assert.equal(typed(calls).length, 0)
})

test('refuses the owner\'s own workspace: a session by that name that runs no yt session pane', () => {
  const { run, calls } = fake({ layout: OWNER })
  const r = typeIntoPane({ config, parsed: parseTyping('run', ['agent', '--', 'ls']), run })
  assert.equal(r.ok, false)
  assert.match(r.message, /not this video's recording session/)
  assert.equal(typed(calls).length, 0)
})

test('refuses an unreadable layout, an unknown pane, an exited pane and a pane the layout lacks', () => {
  assert.match(findPane({ config, name: 'agent', run: fake({ layout: null }).run }).message, /could not read the layout/)
  assert.match(findPane({ config, name: 'nope', run: fake().run }).message, /no pane "nope" in recording.panes/)
  assert.match(findPane({ config, name: 'notes', run: fake({ layout: dump(['agent']) }).run }).message, /has no pane "notes"/)
  const gone = panes.map((p) => (p.id === 3 ? { ...p, exited: true } : p))
  assert.match(findPane({ config, name: 'agent', run: fake({ list: gone }).run }).message, /has exited/)
})

test('a missing zellij is said plainly', () => {
  const r = findPane({ config, name: 'agent', run: () => ({ error: new Error('ENOENT') }) })
  assert.match(r.message, /zellij is not installed/)
})

test('a pane found only by its title still works, two matches are refused', () => {
  const byTitle = panes.map((p) => ({ ...p, terminal_command: null }))
  assert.equal(findPane({ config, name: 'agent', run: fake({ list: byTitle }).run }).paneId, 'terminal_3')
  const twice = [...panes, { id: 9, is_plugin: false, title: 'x', terminal_command: 'node yt.mjs session pane agent' }]
  assert.match(findPane({ config, name: 'agent', run: fake({ list: twice }).run }).message, /found 2 panes/)
})

test('argument parsing', () => {
  assert.equal(parseTyping('run', []), null)
  assert.equal(parseTyping('run', ['agent']), null)
  assert.equal(parseTyping('run', ['agent', '--mode', 'plan', '--', 'x']), null)
  assert.equal(parseTyping('run', ['agent', '--bogus', '--', 'x']), null)
  assert.deepEqual(parseTyping('run', ['agent', '--', 'ls']).command, ['ls'])
  assert.equal(parseTyping('keys', ['agent']), null)
  assert.equal(parseTyping('keys', ['agent', '--text']), null)
  assert.equal(parseTyping('keys', ['agent', 'Enter']).keys[0], 'Enter')
})

test('screen prints the pane\'s viewport, with the same refusals', () => {
  const calls = []
  const run = (cmd, args) => {
    calls.push(args.join(' '))
    if (args.includes('dump-screen')) return { status: 0, stdout: 'Do you trust this folder?\n\n' }
    return fake().run(cmd, args)
  }
  const r = typeIntoPane({ config, parsed: parseTyping('screen', ['agent']), run })
  assert.deepEqual(r, { ok: true, message: 'Do you trust this folder?' })
  assert.ok(calls.some((c) => c === '-s mdc-rec action dump-screen -p terminal_3'))
  assert.equal(typeIntoPane({ config, parsed: parseTyping('screen', ['agent']), run: fake({ layout: OWNER }).run }).ok, false)
  assert.equal(parseTyping('screen', ['agent', 'x']), null)
})

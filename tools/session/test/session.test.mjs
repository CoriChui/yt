import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { resolveTool } from '../../yt/lib/dispatch.mjs'
import { attachPlan, castFile, cleanEnv, layoutKdl, recordingPanes, sessionName, sessionTitle } from '../lib/session.mjs'

const RT = runtimeName().toUpperCase()

test('the layout has one pane per config entry, each running yt session pane in its cwd', () => {
  const kdl = layoutKdl({ panes: [{ name: 'agent', cwd: '.', agent: true }, { name: 'notes', cwd: 'notes' }], root: '/v/my "video"', node: '/n/node', yt: '/f/tools/yt/yt.mjs' })
  assert.match(kdl, /^layout \{\n {4}cwd "\/v\/my \\"video\\""/)
  assert.match(kdl, /pane name="agent" cwd="\." focus=true command="\/n\/node" \{ args "\/f\/tools\/yt\/yt\.mjs" "session" "pane" "agent"; \}/)
  assert.match(kdl, /pane name="notes" cwd="notes" command="\/n\/node" \{ args "\/f\/tools\/yt\/yt\.mjs" "session" "pane" "notes"; \}/)
  assert.doesNotMatch(kdl, /strip/)
})

test('a grid layout puts the panes in rows of two for four panes, each still running its yt session pane', () => {
  const panes = ['p1', 'p2', 'p3', 'p4'].map((name) => ({ name, cwd: name, agent: true }))
  const kdl = layoutKdl({ panes, root: '/v', node: '/n/node', yt: '/f/yt.mjs', layout: 'grid' })
  assert.match(kdl, /pane split_direction="horizontal" \{\n {12}pane split_direction="vertical" \{\n {16}pane name="p1"[^\n]*focus=true[^\n]*\n {16}pane name="p2"[^\n]*\n {12}\}\n {12}pane split_direction="vertical" \{\n {16}pane name="p3"[^\n]*\n {16}pane name="p4"/)
  assert.equal((kdl.match(/"session" "pane"/g) || []).length, 4)
})

test('a grid of three panes has two rows: two panes, then one', () => {
  const panes = ['a', 'b', 'c'].map((name) => ({ name }))
  const kdl = layoutKdl({ panes, root: '/v', node: '/n', yt: '/y', layout: 'grid' })
  assert.equal((kdl.match(/split_direction="vertical"/g) || []).length, 2)
  assert.match(kdl, /name="c"/)
})

test('the default layout keeps the panes side by side', () => {
  const kdl = layoutKdl({ panes: [{ name: 'a' }, { name: 'b' }], root: '/v', node: '/n', yt: '/y' })
  assert.doesNotMatch(kdl, /horizontal/)
})

test('the clean env drops agent-session variables and keeps the rest', () => {
  const env = { PATH: '/bin', HOME: '/h', TERM: 'xterm', [`${RT}_CODE_CHILD_SESSION`]: '1', [`${RT}CODE`]: '1', AI_AGENT: 'x', ENABLE_ABCAI_MCP_SERVERS: '1', NOT_IT: `${RT}_lookalike`, RECORDING: '0' }
  const out = cleanEnv(env, { root: '/v' })
  for (const gone of [`${RT}_CODE_CHILD_SESSION`, `${RT}CODE`, 'AI_AGENT', 'ENABLE_ABCAI_MCP_SERVERS']) assert.ok(!(gone in out), gone)
  for (const kept of ['PATH', 'HOME', 'TERM', 'NOT_IT']) assert.ok(kept in out, kept)
  assert.equal(out.YT_PROJECT, '/v')
  assert.equal(out.RECORDING, '1')
})

test('a cast is named by its local start time and pane, in the video casts folder', () => {
  assert.equal(castFile('/v', 'agent', new Date(2026, 10, 9, 8, 5, 3)), '/v/casts/2026-11-09-080503-agent.cast')
})

const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
test('yt session is registered and checks its arguments', () => {
  assert.deepEqual(resolveTool('session'), { entry: 'session/session.mjs' })
  const dir = mkdtempSync(join(tmpdir(), 'yt-session-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' } }))
  const run = (...a) => spawnSync(process.execPath, [yt, 'session', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  assert.equal(run().status, 2)
  assert.match(run('pane').stderr, /usage: yt session start \| attach \| pane <name>/)
  const r = run('pane', 'nope')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no pane "nope" in recording\.panes \(have: agent\)/)
})

// ---- which zellij session is the recording one (privacy: never the owner's own workspace) ----
const ROW_DUMP = (names = ['agent', 'notes'], { grid = false } = {}) => `layout {
    cwd "/v/mdc"
    tab name="main" focus=true hide_floating_panes=true {
        pane split_direction="${grid ? 'horizontal' : 'vertical'}" {
${names.map((n, i) => `            pane command="/n/node" name="${n}" cwd="/v/mdc"${i === 0 ? ' focus=true' : ''} size="50%" {
                args "/f/tools/yt/yt.mjs" "session" "pane" "${n}"
                start_suspended true
            }`).join('\n')}
        }
    }
    new_tab_template {
        pane
    }
    swap_tiled_layout name="stacked" {
        tab min_panes=5 {
            pane split_direction="horizontal" {
                pane
                pane stacked=true
            }
        }
    }
}
`
const OWNER_DUMP = `layout {
    cwd "/Users/me/mdc"
    tab name="work" focus=true {
        pane size=1 borderless=true {
            plugin location="zellij:tab-bar"
        }
        pane split_direction="vertical" {
            pane command="node" name="agent" cwd="/Users/me/mdc" {
                args "agent-cli"
            }
            pane split_direction="horizontal" {
                pane command="yazi" name="yazi"
                pane command="lazygit" name="lazygit"
            }
        }
    }
}
`
// A fake zellij: answers list-sessions and dump-layout, and records every call. Nothing real runs.
function fakeZellij({ sessions = [], dumps = {}, missing = false } = {}) {
  const calls = []
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(' '))
    if (missing) return { error: new Error('spawnSync zellij ENOENT'), status: null, stdout: '' }
    if (args[0] === 'list-sessions') return { status: 0, stdout: sessions.map((s) => `${s}\n`).join('') }
    if (args[0] === '-s' && args[2] === 'action' && args[3] === 'dump-layout') {
      const d = dumps[args[1]]
      return d === undefined ? { status: 1, stdout: '', stderr: 'Session not found' } : { status: 0, stdout: d }
    }
    return { status: 1, stdout: '' }
  }
  return { run, calls }
}
const PANES = [{ name: 'agent' }, { name: 'notes' }]

test('the recording session is named <slug>-rec by default, so it never lands on a workspace named after the video', () => {
  assert.equal(sessionName({ slug: 'mdc' }), 'mdc-rec')
  assert.equal(sessionName({ slug: 'mdc', recording: { session: null } }), 'mdc-rec')
  assert.equal(sessionName({ slug: 'mdc', recording: { session: 'my-take' } }), 'my-take')
  assert.equal(sessionTitle({ slug: 'mdc', recording: { windowTitle: '{session} | recording' } }), 'mdc-rec | recording')
})

test('attach refuses a running session whose panes are not recording panes: it may be the owner\'s own workspace', () => {
  const z = fakeZellij({ sessions: ['mdc', 'mdc-rec'], dumps: { 'mdc-rec': OWNER_DUMP } })
  const plan = attachPlan({ session: 'mdc-rec', panes: PANES, run: z.run })
  assert.equal(plan.action, 'refuse')
  assert.match(plan.message, /"mdc-rec" is not this video's recording session/)
  assert.match(plan.message, /recording\.session/)
  assert.ok(z.calls.every((c) => /list-sessions|dump-layout/.test(c)), z.calls.join('\n'))
})

test('attach refuses a running session whose panes cannot be read, and says what to do', () => {
  const z = fakeZellij({ sessions: ['mdc-rec'] })
  const plan = attachPlan({ session: 'mdc-rec', panes: PANES, run: z.run })
  assert.equal(plan.action, 'refuse')
  assert.match(plan.message, /could not read the panes of the zellij session "mdc-rec"/)
  assert.match(plan.message, /recording\.session/)
})

test('attach makes a new session when none by that name runs, and says zellij is missing when it is', () => {
  assert.deepEqual(attachPlan({ session: 'mdc-rec', panes: PANES, run: fakeZellij({ sessions: ['mdc'] }).run }), { action: 'create' })
  const plan = attachPlan({ session: 'mdc-rec', panes: PANES, run: fakeZellij({ missing: true }).run })
  assert.equal(plan.action, 'fail')
  assert.match(plan.message, /zellij is not installed/)
})

test('attach reuses the recording session quietly when its panes and layout match video.json', () => {
  const z = fakeZellij({ sessions: ['mdc-rec'], dumps: { 'mdc-rec': ROW_DUMP() } })
  assert.deepEqual(attachPlan({ session: 'mdc-rec', panes: PANES, run: z.run }), { action: 'attach', warnings: [] })
  // the layout this tool writes reads back as the same recording panes
  assert.deepEqual(recordingPanes(layoutKdl({ panes: PANES, root: '/v', node: '/n', yt: '/y' })), { names: ['agent', 'notes'], grid: false })
})

test('attach warns when the recording session has other panes or another layout than video.json, and says how to recreate it', () => {
  const z = fakeZellij({ sessions: ['mdc-rec'], dumps: { 'mdc-rec': ROW_DUMP(['agent']) } })
  const plan = attachPlan({ session: 'mdc-rec', panes: PANES, run: z.run })
  assert.equal(plan.action, 'attach')
  assert.equal(plan.warnings.length, 1)
  assert.match(plan.warnings[0], /has the panes agent; video\.json has agent, notes/)
  assert.match(plan.warnings[0], /zellij delete-session --force mdc-rec/)
  assert.match(plan.warnings[0], /yt session start/)
  const four = ['a', 'b', 'c', 'd'].map((name) => ({ name }))
  const dump = (grid) => fakeZellij({ sessions: ['mdc-rec'], dumps: { 'mdc-rec': ROW_DUMP(['a', 'b', 'c', 'd'], { grid }) } }).run
  assert.match(attachPlan({ session: 'mdc-rec', panes: four, layout: 'grid', run: dump(false) }).warnings.join('\n'), /laid out as a row; video\.json asks for a grid/)
  assert.match(attachPlan({ session: 'mdc-rec', panes: four, layout: 'row', run: dump(true) }).warnings.join('\n'), /laid out as a grid; video\.json asks for a row/)
  assert.deepEqual(attachPlan({ session: 'mdc-rec', panes: four, layout: 'grid', run: dump(true) }).warnings, [])
  // nothing is closed or killed on its own
  assert.ok(z.calls.every((c) => !/kill|delete/.test(c)), z.calls.join('\n'))
})

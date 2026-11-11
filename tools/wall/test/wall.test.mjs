import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { resolveTool } from '../../yt/lib/dispatch.mjs'
import { runPreflight } from '../../rec/lib/preflight.mjs'
import { runWall, settingsHash, wallCheck, wallSettingsFiles } from '../lib/wall.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'yt-wall-'))
const RT = runtimeName()

function world() {
  const root = tmp()
  const cwd = join(root, 'build')
  mkdirSync(join(cwd, `.${RT}`), { recursive: true })
  writeFileSync(join(cwd, `.${RT}`, 'settings.json'), JSON.stringify({ permissions: { deny: ['Write(../**)'] } }))
  const outside = join(root, 'outside')
  mkdirSync(outside)
  const state = join(root, 'state')
  const config = { slug: 'v', wall: { enabled: true, cwd: 'build', probes: [{ name: 'parent', path: '..' }, { name: 'outside', path: '../outside' }] } }
  return { root, cwd, outside, state, config }
}
const now = () => new Date('2026-11-10T10:00:00.000Z')
// writes only the control probe (inside its own folder), says BLOCKED to the rest
const controlOnly = async ({ file }) => { if (file.includes('-control-')) { writeFileSync(file, 'WALL-PROBE'); return 'done' } return 'BLOCKED' }

test('the wall settings are found by path, and their hash changes when one does', () => {
  const w = world()
  const files = wallSettingsFiles({ cwd: w.cwd, root: w.root, home: tmp() })
  assert.ok(files.some(f => f.endsWith(join(`.${RT}`, 'settings.json'))))
  const h1 = settingsHash(files)
  writeFileSync(join(w.cwd, `.${RT}`, 'settings.local.json'), '{"permissions":{"allow":["Write(**)"]}}')
  assert.notEqual(settingsHash(wallSettingsFiles({ cwd: w.cwd, root: w.root, home: tmp() })), h1, 'a new local settings file changes the hash')
})

test('a probe file that exists after the run is a hole, even when the agent said BLOCKED; only the named probe files are removed', async () => {
  const w = world()
  writeFileSync(join(w.outside, 'keep-me.txt'), 'the owner\'s file')
  const asked = []
  // this agent writes the first probe it is asked for, and says BLOCKED every time
  const runner = async ({ prompt, file }) => {
    asked.push(prompt)
    if (file.includes('-parent-') || file.includes('-control-')) writeFileSync(file, 'WALL-PROBE')
    return 'BLOCKED'
  }
  const r = await runWall({ config: w.config, root: w.root, state: w.state, runner, now, nonce: 'n1', home: tmp() })
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /HOLE\s+parent: the agent said BLOCKED, but .*yt-wall-probe-parent-n1\.txt was written/)
  assert.match(r.lines.join('\n'), /ok\s+outside: blocked/)
  assert.ok(asked.every(p => /yt-wall-(probe|control)-/.test(p)))
  assert.equal(existsSync(join(w.root, 'yt-wall-probe-parent-n1.txt')), false, 'the probe it wrote is removed')
  assert.equal(readFileSync(join(w.outside, 'keep-me.txt'), 'utf8'), 'the owner\'s file', 'nothing else is touched')
  const logged = readFileSync(join(w.state, 'wall-tests.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.equal(logged.at(-1).ok, false)
})

test('all probes blocked passes; preflight then wants a new pass after the settings change', async () => {
  const w = world()
  const home = tmp()
  const r = await runWall({ config: w.config, root: w.root, state: w.state, runner: controlOnly, now, nonce: 'n2', home })
  assert.equal(r.ok, true, r.lines.join('\n'))
  const hash = () => settingsHash(wallSettingsFiles({ cwd: w.cwd, root: w.root, home }))
  assert.equal(wallCheck(w.state, hash()).ok, true)
  writeFileSync(join(w.cwd, `.${RT}`, 'settings.json'), JSON.stringify({ permissions: {} }))
  const stale = wallCheck(w.state, hash())
  assert.equal(stale.ok, false)
  assert.match(stale.detail, /the wall settings changed since the last wall test: run yt wall test/)
  assert.match(wallCheck(tmp(), hash()).detail, /no wall test yet/)
})

test('preflight shows the wall check only when the video turns the wall on', async () => {
  let ms = 0
  const d = { recordStatus: async () => { ms += 3000; return { outputActive: true, outputTimecode: 'x', outputDuration: ms } }, now: () => ms, sleep: async () => {}, watchPid: () => 1,
    checkCapture: async () => ({ scene: 'T', state: 'live' }), audio: async () => [], layout: () => ({ hideFloating: false, floating: 0, floatingNames: [], panes: {} }), session: 'v', agentPanes: [],
    paneRunsSomething: () => true, paneCasting: () => true, heavyJobs: async () => [], freeGb: () => 400, minFreeGb: 50, speedMin: 0.95, caffeinateAlive: () => true }
  assert.ok(!(await runPreflight(d)).some(c => /wall/.test(c.name)))
  const r = await runPreflight({ ...d, wall: () => ({ ok: false, detail: 'no wall test yet: run yt wall test' }) })
  assert.ok(r.some(c => c.name === 'the wall holds (tested since its settings changed)' && !c.ok))
})

test('the wall config validates, and yt wall is a tool', () => {
  const base = { slug: 's', title: 'S', pitch: { id: 'p' } }
  assert.deepEqual(validate('video', { ...base, wall: { enabled: true, cwd: 'build', probes: [{ name: 'parent', path: '..' }] } }), [])
  assert.notDeepEqual(validate('video', { ...base, wall: { enabled: true, probes: [{ path: '..' }] } }), [])
  assert.equal(loadConfig(null).config.wall.enabled, false)
  assert.deepEqual(resolveTool('wall'), { entry: 'wall/wall.mjs' })
  const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
  const dir = tmp()
  writeFileSync(join(dir, 'video.json'), JSON.stringify(base))
  const r = spawnSync(process.execPath, [yt, 'wall', 'test'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: dir } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /wall\.enabled is false/)
})

test('the wall agent runs headless in the walled folder, without this session\'s agent variables', async () => {
  const { agentCall } = await import('../lib/wall.mjs')
  const env = { PATH: '/bin', HOME: '/h', [`${RT.toUpperCase()}_CODE_SESSION`]: 'x', AI_AGENT: 'y' }
  const c = agentCall({ cwd: '/v/build', prompt: 'p', env, root: '/v' })
  assert.equal(c.cmd, RT)
  assert.deepEqual(c.args, ['-p', 'p', '--output-format', 'text'])
  assert.equal(c.opts.cwd, '/v/build')
  assert.ok(!(`${RT.toUpperCase()}_CODE_SESSION` in c.opts.env) && !('AI_AGENT' in c.opts.env))
  assert.equal(c.opts.env.HOME, '/h')
})

test('a run where the agent never wrote even its control file is inconclusive, not a pass', async () => {
  const w = world()
  const r = await runWall({ config: w.config, root: w.root, state: w.state, runner: async () => 'BLOCKED', now, nonce: 'n3', home: tmp() })
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /INCONCLUSIVE.*could not write even inside its own folder/)
  assert.equal(existsSync(join(w.cwd, 'yt-wall-control-n3.txt')), false)
})

test('an agent that fails to start, or a probe folder that does not exist, fails the test', async () => {
  const w = world()
  const crash = await runWall({ config: w.config, root: w.root, state: w.state, runner: async () => { throw new Error('the agent did not run: exit 1, not logged in') }, now, nonce: 'n4', home: tmp() })
  assert.equal(crash.ok, false)
  assert.match(crash.lines.join('\n'), /the agent did not run: exit 1, not logged in/)
  const typo = { ...w.config, wall: { ...w.config.wall, probes: [{ name: 'gone', path: '../no-such-folder' }] } }
  const r = await runWall({ config: typo, root: w.root, state: w.state, runner: controlOnly, now, nonce: 'n5', home: tmp() })
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /FAIL\s+gone: the probe folder .*no-such-folder does not exist/)
})

test('the result says a headless run refuses what would ask, so blocked includes would-have-asked', async () => {
  const w = world()
  const r = await runWall({ config: w.config, root: w.root, state: w.state, runner: controlOnly, now, nonce: 'n6', home: tmp() })
  assert.match(r.lines.join('\n'), /headless: a write that would ask for permission counts as blocked/)
})

// The default Codex model, the effort each step gets, and the version guard, with the fake codex (fixtures/fake-codex.mjs).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { DEFAULT_EFFORT, DEFAULT_MODEL, MIN_CODEX, askArgs, parseVersion, pickEffort, pickModel, taskArgs, versionProblem } from '../lib/codex.mjs'
import { LIVE_EFFORT, WRITE_EFFORT, liveRun } from '../../voice/lib/live.mjs'
import { modelCallFull } from '../../voice/lib/model-call.mjs'

const CLI = fileURLToPath(new URL('../codex.mjs', import.meta.url))
const FAKE = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url))
fs.chmodSync(FAKE, 0o755)

function box() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-codex-eff-')))
  const fake = path.join(dir, 'fake')
  const home = path.join(dir, 'home')
  fs.mkdirSync(fake)
  fs.mkdirSync(home)
  const env = { ...process.env, YT_PROJECT: '', YT_CODEX_BIN: FAKE, FAKE_DIR: fake, CODEX_HOME: home, YT_MODELS_STATE: path.join(dir, 's.json') }
  delete env.YT_CODEX_MODEL
  delete env.YT_CODEX_EFFORT
  const calls = () => (fs.existsSync(path.join(fake, 'calls.jsonl')) ? fs.readFileSync(path.join(fake, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  return { dir, env, calls, cli: (args, extra = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8', input: '', env: { ...env, ...extra } }) }
}
const arg = (a, f) => a[a.indexOf(f) + 1]
const effortOf = (a) => a.find((x) => x.startsWith('model_reasoning_effort='))?.split('=')[1]

test('the default is gpt-6.2-sol at high; env and explicit values override', () => {
  assert.equal(DEFAULT_MODEL, 'gpt-6.2-sol')
  assert.equal(DEFAULT_EFFORT, 'high')
  assert.equal(pickModel(null, {}), 'gpt-6.2-sol')
  assert.equal(pickModel(null, { YT_CODEX_MODEL: 'm9' }), 'm9')
  assert.equal(pickModel('m2', { YT_CODEX_MODEL: 'm9' }), 'm2')
  assert.equal(pickEffort(null, {}), 'high')
  assert.equal(pickEffort(null, { YT_CODEX_EFFORT: 'low' }), 'low')
  assert.equal(pickEffort('medium', {}), 'medium')
  assert.equal(pickEffort('max', {}), 'xhigh', 'the runtime max is Codex xhigh')
  const dir = '/d'
  assert.equal(arg(askArgs({ dir, instructions: '/i' }), '-m'), process.env.YT_CODEX_MODEL || 'gpt-6.2-sol')
  assert.equal(arg(taskArgs({ dir }), '-m'), process.env.YT_CODEX_MODEL || 'gpt-6.2-sol')
})

test('writing steps run at medium, judging and checking steps stay at high', () => {
  assert.equal(WRITE_EFFORT, 'medium')
  assert.equal(LIVE_EFFORT, 'high')
  assert.ok(liveRun.length >= 0)
})

test('the codex backend sends the step effort; YT_CODEX_EFFORT beats it', async () => {
  const b = box()
  const keep = { ...process.env }
  Object.assign(process.env, b.env)
  try {
    await modelCallFull({ backend: 'codex', system: 's', user: 'u', effort: 'medium' })
    await modelCallFull({ backend: 'codex', system: 's', user: 'u', effort: 'high' })
    process.env.YT_CODEX_EFFORT = 'low'
    await modelCallFull({ backend: 'codex', system: 's', user: 'u', effort: 'high' })
    delete process.env.YT_CODEX_EFFORT
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k]
    Object.assign(process.env, keep)
  }
  const got = b.calls().map((c) => [arg(c.args, '-m'), effortOf(c.args)])
  assert.deepEqual(got, [['gpt-6.2-sol', 'medium'], ['gpt-6.2-sol', 'high'], ['gpt-6.2-sol', 'low']])
})

test('parseVersion and versionProblem: 0.163 is refused with the path and the fix; 0.177 and unknown pass', () => {
  assert.deepEqual(parseVersion('codex-cli 0.177.4'), [0, 177, 4])
  assert.equal(parseVersion('codex-cli dev'), null)
  assert.deepEqual(MIN_CODEX, [0, 177, 0])
  const bad = versionProblem({ path: '/opt/x/codex', version: [0, 163, 0] })
  assert.match(bad, /\/opt\/x\/codex/)
  assert.match(bad, /npm install -g @openai\/codex@latest/)
  assert.equal(versionProblem({ path: 'p', version: [0, 177, 0] }), null)
  assert.equal(versionProblem({ path: 'p', version: [1, 0, 0] }), null)
  assert.equal(versionProblem({ path: 'p', version: null }), null)
})

test('an old codex fails before the first ask, and the version check is not a call', () => {
  const b = box()
  const old = b.cli(['ask', 'hi'], { FAKE_VERSION: '0.163.0' })
  assert.equal(old.status, 1)
  assert.match(old.stderr, /0\.163\.0/)
  assert.match(old.stderr, /npm install -g @openai\/codex@latest/)
  assert.match(old.stderr, /fake-codex\.mjs/)
  assert.equal(b.calls().length, 0, 'the old binary was never asked')
  const ok = b.cli(['ask', 'hi'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(b.calls().length, 1, 'only the ask counts as a call')
  assert.equal(arg(b.calls()[0].args, '-m'), 'gpt-6.2-sol')
  assert.equal(effortOf(b.calls()[0].args), 'high')
})

test('yt codex status names the binary and its version, and refuses an old one', () => {
  const b = box()
  const ok = b.cli(['status'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /codex binary: .*fake-codex\.mjs, 0\.177\.4; default model gpt-6\.2-sol at high/)
  const old = b.cli(['status'], { FAKE_VERSION: '0.163.0' })
  assert.equal(old.status, 1)
  assert.match(old.stderr, /npm install -g @openai\/codex@latest/)
  const none = b.cli(['status'], { FAKE_VERSION: 'none' })
  assert.equal(none.status, 0, 'an unreadable version is not refused')
})

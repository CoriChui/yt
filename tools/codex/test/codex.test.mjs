// yt codex and the codex backend of model-call.mjs, with a fake codex binary (fixtures/fake-codex.mjs). Never the real one.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { askArgs, inlineRefs, jsonOf, limitLines, strictSafe } from '../lib/codex.mjs'
import { AllOutError, LimitError, lastUsed, orderFor, orderForMode, readState, resetFrom, withFallback } from '../lib/route.mjs'
import { backendFor, modelCall, modelCallFull } from '../../voice/lib/model-call.mjs'

const CLI = fileURLToPath(new URL('../codex.mjs', import.meta.url))
const MODELS = fileURLToPath(new URL('../models.mjs', import.meta.url))
const VOICE = fileURLToPath(new URL('../../voice/voice.mjs', import.meta.url))
const FAKE = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url))
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
fs.chmodSync(FAKE, 0o755)

function box(video = null) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-codex-')))
  const fake = path.join(dir, 'fake')
  const home = path.join(dir, 'codex-home')
  const cwd = path.join(dir, 'video')
  fs.mkdirSync(fake)
  fs.mkdirSync(home)
  fs.mkdirSync(cwd)
  if (video) fs.writeFileSync(path.join(cwd, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, ...video }))
  const env = { ...process.env, YT_PROJECT: '', YT_CODEX_BIN: FAKE, FAKE_DIR: fake, CODEX_HOME: home, YT_MODELS_STATE: path.join(dir, 'models-state.json') }
  const run = (args, { at = cwd, input, extra = {} } = {}) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd: at, encoding: 'utf8', input: input ?? '', env: { ...env, ...extra } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const reply = (n, x) => fs.writeFileSync(path.join(fake, `reply-${n}.txt`), typeof x === 'string' ? x : JSON.stringify(x))
  const calls = () => (fs.existsSync(path.join(fake, 'calls.jsonl')) ? fs.readFileSync(path.join(fake, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const put = (f, x) => {
    fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true })
    fs.writeFileSync(path.join(cwd, f), typeof x === 'string' ? x : JSON.stringify(x))
  }
  const read = (f) => JSON.parse(fs.readFileSync(path.join(cwd, f), 'utf8'))
  const models = (args, extra = {}) => {
    const r = spawnSync(process.execPath, [MODELS, ...args], { cwd, encoding: 'utf8', env: { ...env, ...extra } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const state = () => JSON.parse(fs.readFileSync(env.YT_MODELS_STATE, 'utf8'))
  return { dir, fake, home, cwd, env, run, reply, calls, put, read, models, state }
}

test('strictSafe: closed objects with every property required pass, optional keys and conditionals do not', () => {
  assert.equal(strictSafe({ type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: 'string' } } }), true)
  assert.equal(strictSafe({ type: 'object', additionalProperties: false, required: [], properties: { a: { type: 'string' } } }), false)
  assert.equal(strictSafe({ type: 'object', properties: {} }), false)
  const judgment = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema/judgment.schema.json'), 'utf8'))
  assert.equal(strictSafe(inlineRefs(judgment)), false)
  assert.equal(strictSafe(JSON.parse(fs.readFileSync(path.join(ROOT, 'schema/spoken-judge-answer.schema.json'), 'utf8'))), true)
})

test('inlineRefs puts local definitions in place and drops $schema', () => {
  const s = inlineRefs({ $schema: 'x', type: 'array', items: { $ref: '#/definitions/hit' }, definitions: { hit: { type: 'string' } } })
  assert.deepEqual(s, { type: 'array', items: { type: 'string' } })
})

test('jsonOf reads a bare value, a fenced block or the outer object', () => {
  assert.deepEqual(jsonOf('{"a":1}'), { a: 1 })
  assert.deepEqual(jsonOf('here:\n```json\n[1,2]\n```'), [1, 2])
  assert.deepEqual(jsonOf('so {"b":2} done'), { b: 2 })
  assert.throws(() => jsonOf('no json'), /no JSON/)
})

test('limitLines names the windows by length and says when there is no 5-hour one', () => {
  const weekly = limitLines({ at: 't', rateLimits: { plan_type: 'prolite', primary: { used_percent: 12.4, window_minutes: 10080 }, secondary: null } })
  assert.match(weekly.join('\n'), /weekly window: 12% used/)
  assert.match(weekly.join('\n'), /5-hour window: none on this plan/)
  const both = limitLines({ at: 't', rateLimits: { primary: { used_percent: 40, window_minutes: 300 }, secondary: { used_percent: 5, window_minutes: 10080 }, rate_limit_reached_type: 'primary' } })
  assert.match(both.join('\n'), /5-hour window: 40% used/)
  assert.doesNotMatch(both.join('\n'), /none on this plan/)
  assert.match(both.join('\n'), /limit reached: primary/)
  assert.match(limitLines(null)[0], /--refresh/)
})

test('backendFor: missing goes to codex, default stays default, codex and codex:<id> go to codex', () => {
  assert.deepEqual(backendFor({}, 'judge'), { backend: 'codex', model: null, effort: null })
  assert.deepEqual(backendFor({}, 'script-writer'), { backend: 'codex', model: null, effort: null })
  assert.deepEqual(backendFor({ models: { judge: 'default' } }, 'judge'), { backend: 'default' })
  assert.deepEqual(backendFor({ models: { judge: 'codex' }, codex: { model: 'm1', effort: 'high' } }, 'judge'), { backend: 'codex', model: 'm1', effort: 'high' })
  assert.deepEqual(backendFor({ models: { critic: 'codex:m2' }, codex: { model: 'm1' } }, 'critic'), { backend: 'codex', model: 'm2', effort: null })
})

test('askArgs: read-only, the instructions file, the shell off, the default model and effort when none is set', () => {
  const a = askArgs({ dir: '/d', instructions: '/d/i.md' })
  assert.equal(a[a.indexOf('-m') + 1], process.env.YT_CODEX_MODEL || 'gpt-6.2-sol')
  assert.ok(a.includes(`model_reasoning_effort=${process.env.YT_CODEX_EFFORT || 'high'}`))
  assert.equal(askArgs({ dir: '/d', instructions: '/d/i.md', model: 'm2', effort: 'low' })[askArgs({ dir: '/d', instructions: '/d/i.md', model: 'm2' }).indexOf('-m') + 1], 'm2')
  assert.equal(a[a.indexOf('-s') + 1], 'read-only')
  assert.ok(a.includes('model_instructions_file=/d/i.md'))
  assert.ok(a.includes('project_doc_max_bytes=0') && a.includes('web_search=disabled'))
  assert.equal(a[a.indexOf('shell_tool') - 1], '--disable')
  assert.ok(!a.includes('--output-schema'))
})

test('yt codex ask: files left loose by a glob or a list reach Codex as content, a missing path is an error, an empty file is refused', () => {
  const b = box()
  b.put('a.txt', 'first file body')
  b.put('b.txt', 'second file body')
  b.put('empty.txt', '')
  b.reply(1, 'ok')
  const r = b.run(['ask', 'Judge it.', '--in', 'a.txt', 'b.txt'])
  assert.equal(r.code, 0, r.err)
  const u = b.calls()[0].user
  assert.match(u, /=== a\.txt ===\nfirst file body/)
  assert.match(u, /=== b\.txt ===\nsecond file body/)
  assert.match(u, /^Judge it\./)
  const gone = b.run(['ask', 'Judge it.', '--in', 'a.txt', 'packet/missing.txt'])
  assert.equal(gone.code, 2)
  assert.match(gone.err, /no file packet\/missing\.txt/)
  const empty = b.run(['ask', 'Judge it.', '--in', 'empty.txt'])
  assert.equal(empty.code, 2)
  assert.match(empty.err, /empty\.txt is empty/)
})

test('yt codex ask: --in flags left inside the quoted prompt are refused, not sent as plain words (bug 20261213-112121-7bd1)', () => {
  const b = box()
  b.put('packet/a.txt', 'the material')
  b.reply(1, 'an answer')
  const quoted = b.run(['ask', `Judge the sfx step. --in ${path.join(b.cwd, 'packet/a.txt')} --in packet/b.txt`])
  assert.equal(quoted.code, 2)
  assert.match(quoted.err, /--in .*inside the prompt/)
  assert.equal(b.calls().length, 0, 'Codex is not called with a prompt that has paths and no files')
  const outInside = b.run(['ask', 'Judge it. --out judge=j.json', '--in', 'packet/a.txt'])
  assert.equal(outInside.code, 2)
  assert.match(outInside.err, /--out .*inside the prompt/)
  // a prompt that only talks about the flag in words still goes through
  assert.equal(b.run(['ask', 'Say what --in does.', '--in', 'packet/a.txt']).code, 0)
})

test('yt codex ask: the prompt and the --in files on stdin, the answer printed', () => {
  const b = box()
  b.put('notes.txt', 'the hero fell')
  b.reply(1, 'an answer')
  const r = b.run(['ask', 'What happened?', '--in', 'notes.txt'])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out.trim(), 'an answer')
  const c = b.calls()[0]
  assert.match(c.user, /^What happened\?/)
  assert.match(c.user, /=== notes\.txt ===\nthe hero fell/)
  assert.equal(c.args[c.args.indexOf('-s') + 1], 'read-only')
})

test('yt codex ask --agent: the agent file without front matter, after the no-tools note', () => {
  const b = box()
  b.run(['ask', 'x', '--agent', 'spoken-judge'])
  const { instructions } = b.calls()[0]
  assert.match(instructions, /^You have no tools/)
  assert.match(instructions, /You are a blind judge/)
  assert.doesNotMatch(instructions, /^name: spoken-judge/m)
})

test('yt codex ask --schema: a strict schema goes to --output-schema, the model field gets the served model, the file is written', () => {
  const b = box()
  b.put('s.json', { type: 'object', additionalProperties: false, required: ['model', 'items'], properties: { model: { type: 'string' }, items: { type: 'array', items: { type: 'string' } } } })
  b.reply(1, { model: 'x', items: ['a'] })
  const r = b.run(['ask', 'go', '--schema', 's.json', '--out', 'out/answer.json', '--model-field', 'model'], { extra: { FAKE_SERVED: 'gpt-served-9' } })
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /codex \(gpt-served-9\): wrote out\/answer\.json/)
  assert.deepEqual(b.read('out/answer.json'), { model: 'gpt-served-9', items: ['a'] })
  assert.ok(b.calls()[0].schema)
  assert.match(b.calls()[0].user, /It must match this JSON Schema/)
})

test('yt codex ask --schema: a reply that fails the schema is sent back once with the problems', () => {
  const b = box()
  b.put('s.json', { type: 'object', required: ['n'], properties: { n: { type: 'number' } } })
  b.reply(1, { n: 'three' })
  b.reply(2, { n: 3 })
  const r = b.run(['ask', 'go', '--schema', 's.json'])
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(JSON.parse(r.out), { n: 3 })
  const c = b.calls()
  assert.equal(c.length, 2)
  assert.equal(c[0].schema, null, 'a loose schema is not sent as --output-schema')
  assert.match(c[1].user, /It had these problems:\n\/n must be number/)
})

test('yt codex ask --schema: still wrong after the retry is refused', () => {
  const b = box()
  b.put('s.json', { type: 'object', required: ['n'], properties: { n: { type: 'number' } } })
  b.reply(1, { n: 'x' })
  const r = b.run(['ask', 'go', '--schema', 's.json'])
  assert.equal(r.code, 1)
  assert.match(r.err, /does not match the schema after one retry/)
})

test('yt codex ask with the judgment schema: an empty options list is a problem, sent back once, then refused', () => {
  const j = (options) => ({ step: 'hook', judge: { model: '?', at: 'unavailable' }, options })
  const one = [{ id: 'h1', score: 7, verdict: 'keep', fails: [], notes: [], why: 'clear' }]
  const args = ['ask', '--agent', 'judge', 'material', '--schema', `judge=${path.join(ROOT, 'schema/judgment.schema.json')}`, '--schema', `rules=${path.join(ROOT, 'schema/rules-check.schema.json')}`, '--out', 'judge=judge/hook.json', '--out', 'rules=rules/hook.json']
  const b = box()
  b.reply(1, { judge: j([]), rules: [] })
  b.reply(2, { judge: j(one), rules: [{ id: 'HK1', verdict: 'pass', why: 'ok' }] })
  const r = b.run(args)
  assert.equal(r.code, 0, r.err)
  assert.equal(b.calls().length, 2)
  assert.match(b.calls()[1].user, /judge\/options must NOT have fewer than 1 items/)
  assert.equal(b.read('judge/hook.json').options.length, 1)
  const c = box()
  c.reply(1, { judge: j([]), rules: [] })
  const bad = c.run(args)
  assert.equal(bad.code, 1)
  assert.match(bad.err, /does not match the schema after one retry/)
})

test('yt codex ask: text piped on stdin is sent under a name, like a file', () => {
  const b = box()
  b.reply(1, 'ok')
  const r = b.run(['ask', 'Judge it.', '-'], { input: 'the packet text' })
  assert.equal(r.code, 0, r.err)
  assert.match(b.calls()[0].user, /=== stdin ===\nthe packet text\n=== end of stdin ===/)
})

test('yt codex ask with named parts: one answer split into the judge and rules files, judge.model set', () => {
  const b = box()
  const judge = { step: 'hook', judge: { model: '?', at: '2026-12-12T10:00:00Z' }, options: [{ id: 'h1', score: 7, verdict: 'keep', fails: [], notes: [], why: 'clear' }] }
  const rules = [{ id: 'HK1', verdict: 'pass', why: 'ok' }]
  b.reply(1, { judge, rules })
  const r = b.run(['ask', '--agent', 'judge', 'material', '--schema', `judge=${path.join(ROOT, 'schema/judgment.schema.json')}`, '--schema', `rules=${path.join(ROOT, 'schema/rules-check.schema.json')}`,
    '--out', 'judge=judge/hook.json', '--out', 'rules=rules/hook.json', '--model-field', 'judge:judge.model'])
  assert.equal(r.code, 0, r.err)
  assert.equal(b.read('judge/hook.json').judge.model, 'gpt-fake-1')
  assert.deepEqual(b.read('rules/hook.json'), rules)
})

test('yt codex ask: a usage limit exits 3 with a clear line', () => {
  const b = box()
  const r = b.run(['ask', 'go'], { extra: { FAKE_MODE: 'limit' } })
  assert.equal(r.code, 3)
  assert.match(r.err, /Codex usage limit reached: You've hit your usage limit/)
  assert.match(r.err, /yt codex status/)
})

test('yt codex ask: a tool event voids the call', () => {
  const b = box()
  const r = b.run(['ask', 'go'], { extra: { FAKE_MODE: 'tool' } })
  assert.equal(r.code, 1)
  assert.match(r.err, /tried a tool \(command_execution\)/)
})

test('yt codex ask: a crash with no events is one clear line', () => {
  const b = box()
  const r = b.run(['ask', 'go'], { extra: { FAKE_MODE: 'crash' } })
  assert.equal(r.code, 1)
  assert.match(r.err, /codex exited 1 without a reply: boom/)
})

test('yt codex status: the windows from the newest session on disk', () => {
  const b = box()
  assert.match(b.run(['status']).out, /no Codex session on disk/)
  b.run(['ask', 'go'])
  const r = b.run(['status'])
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /plan prolite/)
  assert.match(r.out, /weekly window: 12% used, resets 20\d\d-/)
  assert.match(r.out, /5-hour window: none on this plan/)
})

test('yt codex status --refresh makes one tiny call', () => {
  const b = box()
  const r = b.run(['status', '--refresh'])
  assert.equal(r.code, 0, r.err)
  assert.equal(b.calls().length, 1)
  assert.match(r.out, /weekly window: 12% used/)
})

test('yt codex route: codex unless a step says otherwise', () => {
  const b = box({ models: { judge: 'default', critic: 'codex:gpt-x' } })
  assert.equal(b.run(['route', 'judge']).out.trim(), 'default')
  assert.equal(b.run(['route', 'spokenJudge']).out.trim(), 'codex')
  assert.equal(b.run(['route', 'script-writer']).out.trim(), 'codex')
  assert.equal(b.run(['route', 'scriptWriter']).out.trim(), 'codex')
  const all = b.run(['route']).out
  assert.match(all, /critic: codex \(gpt-x\)/)
  assert.match(all, /factcheck: codex > default/)
  assert.match(all, /scriptWriter: codex > default/)
  assert.match(all, /judge: default/)
})

test('yt codex task: refuses a folder that is not a linked worktree', () => {
  const b = box()
  execFileSync('git', ['init', '-q', b.cwd])
  const r = b.run(['task', '--dir', b.cwd, 'fix it'])
  assert.equal(r.code, 2)
  assert.match(r.err, /not a linked git worktree/)
  assert.equal(b.calls().length, 0)
})

test('yt codex task: workspace-write in the worktree, the report, the files changed and the session id', () => {
  const b = box()
  const repo = path.join(b.dir, 'repo')
  const wt = path.join(b.dir, 'wt')
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' })
  fs.mkdirSync(repo)
  git('init', '-q')
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a')
  git('add', '.')
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'one')
  git('worktree', 'add', '-q', '-b', 'feature/x', wt)
  fs.writeFileSync(path.join(wt, 'b.txt'), 'b')
  b.reply(1, 'Added b.txt. Tests pass.')
  const r = b.run(['task', '--dir', wt, 'add b'], { extra: { FAKE_MODE: 'tool' } })
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /Added b\.txt\. Tests pass\./)
  assert.match(r.out, /files changed: \n\?\? b\.txt/)
  assert.match(r.out, /session 0{8}-.*codex exec resume/)
  const c = b.calls()[0]
  assert.equal(c.args[c.args.indexOf('-s') + 1], 'workspace-write')
  assert.equal(c.args[c.args.indexOf('-C') + 1], wt)
  assert.match(c.user, /^add b\n\nWork only inside this worktree\..*Do not commit/s)
})

test('yt codex task --commit: the common git dir is writable and the prompt allows a commit; without it, nothing extra', () => {
  const b = box()
  const repo = path.join(b.dir, 'repo')
  const wt = path.join(b.dir, 'wt')
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' })
  fs.mkdirSync(repo)
  git('init', '-q')
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a')
  git('add', '.')
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'one')
  git('worktree', 'add', '-q', '-b', 'feature/y', wt)
  b.reply(2, 'Done.')
  let r = b.run(['task', '--dir', wt, 'plain'], { extra: { FAKE_MODE: 'tool' } })
  assert.equal(r.code, 0, r.err)
  assert.equal(b.calls()[0].args.includes('--add-dir'), false)
  r = b.run(['task', '--dir', wt, '--commit', 'do and commit'], { extra: { FAKE_MODE: 'tool' } })
  assert.equal(r.code, 0, r.err)
  const c = b.calls()[1]
  const dirs = c.args.flatMap((a, i) => (a === '--add-dir' ? [fs.realpathSync(c.args[i + 1])] : []))
  assert.ok(dirs.includes(fs.realpathSync(path.join(repo, '.git'))), dirs.join(','))
  assert.match(c.user, /You may commit/)
})

test('modelCall with the codex backend goes to Codex; modelCallFull names the served model', async () => {
  const b = box()
  b.reply(1, 'from codex')
  const saved = { ...process.env }
  Object.assign(process.env, { YT_CODEX_BIN: FAKE, FAKE_DIR: b.fake, CODEX_HOME: b.home, YT_MODELS_STATE: b.env.YT_MODELS_STATE })
  try {
    assert.equal(await modelCall({ backend: 'codex', system: 's', user: 'u', model: 'ignored' }), 'from codex')
    b.put('frame.jpg', 'image bytes')
    const image = path.join(b.cwd, 'frame.jpg')
    const r = await modelCallFull({ backend: 'codex', codexModel: 'gpt-pin', system: 's', user: 'u', model: 'ignored', images: [image] })
    assert.equal(r.model, 'gpt-fake-1')
    const c = b.calls()[1]
    assert.equal(c.args[c.args.indexOf('-m') + 1], 'gpt-pin')
    assert.equal(c.args[c.args.indexOf('--image') + 1], image)
  } finally {
    for (const k of ['YT_CODEX_BIN', 'FAKE_DIR', 'CODEX_HOME', 'YT_MODELS_STATE']) if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

test('pictureFacts routes Codex first without config, honors overrides and auto mode, and is listed by route', () => {
  assert.deepEqual(orderFor({}, 'pictureFacts').map((s) => s.backend), ['codex', 'default'])
  assert.deepEqual(orderFor({ models: { pictureFacts: 'default' } }, 'pictureFacts').map((s) => s.backend), ['default'])
  assert.deepEqual(orderForMode('auto').pictureFacts, ['codex', 'default'])
  const b = box({})
  assert.equal(b.run(['route', 'pictureFacts']).out.trim(), 'codex')
  assert.match(b.run(['route']).out, /pictureFacts: codex > default/)
})

test('yt voice factcheck with models.factcheck codex: the check goes to Codex and the report names its model', () => {
  const b = box({ voice: { mode: 'lines', style: 'building-games' }, models: { factcheck: 'codex' } })
  b.put('voice-facts.json', { fall: [{ id: 'f1', text: 'the hero fell through the floor', source: 's' }] })
  b.put('voice-draft.json', { version: 1, bankRead: [], beats: [{ label: 'fall', versions: ['1a', '1b'].map((id) => ({ id, text: 'The hero fell through the floor.', template: 't', bank: 'monologue', facts: ['f1'] })) }] })
  b.reply(1, { problems: [] })
  const r = spawnSync(process.execPath, [VOICE, 'factcheck'], { cwd: b.cwd, encoding: 'utf8', env: { ...b.env, YT_MODEL_BIN: '/nonexistent' } })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(b.calls().length, 1)
  assert.match(fs.readFileSync(path.join(b.cwd, 'voice-draft.factcheck.md'), 'utf8'), /gpt-fake-1/)
})

// ---- the fallback order ----

const MODEL_FAKE = fileURLToPath(new URL('../../voice/test/fixtures/fake-model.mjs', import.meta.url))
const RESET_ISO = new Date(1797697786 * 1000).toISOString()

test('orderFor: a string, a list, nothing; a repeated backend counts once', () => {
  assert.deepEqual(orderFor({}, 'judge').map((x) => x.backend), ['codex', 'default'])
  assert.deepEqual(orderFor({ models: { factcheck: 'default' } }, 'factcheck'), [{ backend: 'default' }])
  assert.deepEqual(orderFor({ models: { scriptWriter: 'default' } }, 'script-writer'), [{ backend: 'default' }])
  assert.deepEqual(orderFor({ models: { judge: 'codex:m2' } }, 'judge'), [{ backend: 'codex', model: 'm2', effort: null }])
  assert.deepEqual(orderFor({ models: { judge: ['codex', 'default', 'codex:x'] }, codex: { model: 'm1' } }, 'judge').map((x) => [x.backend, x.model ?? null]), [['codex', 'm1'], ['default', null]])
})

test('orderForMode: codex, default and auto', () => {
  assert.deepEqual(orderForMode('codex').factcheck, ['codex', 'default'])
  assert.deepEqual(orderForMode('default').judge, ['default', 'codex'])
  const auto = orderForMode('auto')
  for (const s of ['judge', 'spokenJudge', 'critic', 'beatChecker', 'agePanel']) assert.deepEqual(auto[s], ['codex', 'default'])
  assert.deepEqual(auto.factcheck, ['default', 'codex'])
  assert.throws(() => orderForMode('both'), /no mode both/)
})

test('resetFrom reads an epoch, a clock time and a wait; nothing gives null', () => {
  const now = new Date(2026, 11, 12, 10, 0)
  assert.equal(resetFrom('AI usage limit reached|1797697786', now), RESET_ISO)
  assert.equal(new Date(resetFrom("You've hit your limit · resets 3pm (Europe/Paris)", now)).getHours(), 15)
  const early = new Date(resetFrom('Try again at 9:05 AM', now))
  assert.deepEqual([early.getDate(), early.getHours(), early.getMinutes()], [13, 9, 5])
  assert.equal(new Date(resetFrom('try again in 2 hours 5 minutes', now)) - now, 125 * 60_000)
  assert.equal(resetFrom('rate limit', now), null)
})

test('withFallback: a limit moves on with one line, marks the backend out, and the next call skips it', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-route-')), 's.json')
  const config = { models: { judge: ['codex', 'default'] } }
  const said = []
  const tried = []
  const run = async (s) => {
    tried.push(s.backend)
    if (s.backend === 'codex') throw new LimitError('codex', 'limit', RESET_ISO)
    return { model: 'm' }
  }
  const r = await withFallback({ config, step: 'judge', root: '/v', run, say: (l) => said.push(l), file })
  assert.equal(r.backend.backend, 'default')
  assert.equal(said[0], 'codex hit its limit, judge continues on default')
  assert.match(said[1], /^CODEX FALLBACK: judge runs on Claude/)
  assert.equal(said.length, 2)
  assert.equal(readState(file).out.codex.until, RESET_ISO)
  assert.equal(lastUsed('/v', 'judge', { file }).backend, 'default')
  await withFallback({ config, step: 'judge', root: '/v', run, say: (l) => said.push(l), file })
  assert.deepEqual(tried, ['codex', 'default', 'default'])
  assert.ok(said.some((l) => /^codex is out of its limit until .*, judge goes on default$/.test(l)))
  // after the reset time it is tried again
  tried.length = 0
  await withFallback({ config, step: 'judge', run, say: () => {}, file, now: () => new Date(Date.parse(RESET_ISO) + 1000) })
  assert.deepEqual(tried, ['codex', 'default'])
})

test('withFallback: other errors do not fall back; all out is AllOutError with the soonest reset', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-route-')), 's.json')
  const config = { models: { critic: ['default', 'codex'] } }
  await assert.rejects(withFallback({ config, step: 'critic', run: async () => { throw new Error('bad reply') }, say: () => {}, file }), /bad reply/)
  assert.deepEqual(readState(file).out, {})
  const run = async (s) => { throw new LimitError(s.backend, 'limit', s.backend === 'codex' ? RESET_ISO : null) }
  const e = await withFallback({ config, step: 'critic', run, say: () => {}, file }).catch((x) => x)
  assert.ok(e instanceof AllOutError)
  assert.match(e.message, /every backend for critic is out of its limit \(default until .*, codex until .*\)\. Try again after/)
  assert.ok(readState(file).out.default.until < RESET_ISO, 'no reset time: out for 30 minutes')
  assert.equal(readState(file).out.default.known, false)
})

test('yt codex ask --step: a Codex limit names the next backend, exits 3, and the next ask skips Codex', () => {
  const b = box({ models: { judge: ['codex', 'default'] } })
  const r = b.run(['ask', '--step', 'judge', 'go'], { extra: { FAKE_MODE: 'limit' } })
  assert.equal(r.code, 3)
  assert.match(r.err, /^codex hit its limit \(resets about 20\d\d-\d\d-\d\d \d\d:\d\d\), judge continues on default$/m)
  assert.equal(b.state().out.codex.until, RESET_ISO, 'the reset time comes from the full window in the session file')
  const again = b.run(['ask', '--step', 'judge', 'go'])
  assert.equal(again.code, 3)
  assert.match(again.err, /codex is out of its limit until .*, judge continues on default/)
  assert.equal(b.calls().length, 1, 'no second call to Codex')
  assert.equal(b.run(['route', 'judge']).out.trim(), 'default')
  const shown = b.models([]).out
  assert.match(shown, /judge: codex \[out\] > default, last default at/)
  assert.match(shown, /codex is out of its limit until/)
  assert.equal(b.models(['back', 'codex']).code, 0)
  assert.equal(b.run(['route', 'judge']).out.trim(), 'codex')
})

test('yt codex ask --step: a reset time in the refusal wins; success notes the model; only Codex out is exit 3 with the reset', () => {
  const b = box({ models: { judge: ['codex', 'default'], spokenJudge: 'codex' } })
  b.reply(1, 'ok')
  assert.equal(b.run(['ask', '--step', 'judge', 'go']).code, 0)
  assert.match(b.models([]).out, /judge: codex > default, last codex \(gpt-fake-1\) at/)
  const r = b.run(['ask', '--step', 'spokenJudge', 'go'], { extra: { FAKE_MODE: 'limit', FAKE_LIMIT_MSG: 'You hit your usage limit. Try again in 3 hours.' } })
  assert.equal(r.code, 3)
  assert.match(r.err, /every backend for spokenJudge is out of its limit \(codex until .*\)\. Try again after/)
  const until = Date.parse(b.state().out.codex.until)
  assert.ok(Math.abs(until - Date.now() - 3 * 3600_000) < 60_000, 'three hours from now, from the words')
  const all = b.run(['route', 'spokenJudge'])
  assert.equal(all.code, 3)
  assert.match(all.err, /every backend for spokenJudge is out/)
})

test('yt models use writes every step into video.json; out and back by hand', () => {
  const b = box({})
  const r = b.models(['use', 'auto'])
  assert.equal(r.code, 0, r.err)
  const v = b.read('video.json')
  assert.deepEqual(v.models.judge, ['codex', 'default'])
  assert.deepEqual(v.models.factcheck, ['default', 'codex'])
  assert.match(r.out, /critic: codex > default/)
  b.models(['use', 'default'])
  assert.deepEqual(b.read('video.json').models.critic, ['default', 'codex'])
  assert.equal(b.models(['use', 'both']).code, 2)
  assert.match(b.models(['out', 'default', '--until', '23:59']).out, /default is out until \d{4}-\d\d-\d\d 23:59/)
  assert.equal(b.run(['route', 'judge']).out.trim(), 'codex')
  b.models(['back', 'default'])
  assert.equal(b.run(['route', 'judge']).out.trim(), 'default')
})

test('yt voice factcheck: the default backend hits its limit, the check goes on on Codex and the report names it', () => {
  const b = box({ voice: { mode: 'lines', style: 'building-games' }, models: { factcheck: ['default', 'codex'] } })
  b.put('voice-facts.json', { fall: [{ id: 'f1', text: 'the hero fell through the floor', source: 's' }] })
  b.put('voice-draft.json', { version: 1, bankRead: [], beats: [{ label: 'fall', versions: ['1a', '1b'].map((id) => ({ id, text: 'The hero fell through the floor.', template: 't', bank: 'monologue', facts: ['f1'] })) }] })
  b.reply(1, { problems: [] })
  const env = { ...b.env, YT_MODEL_BIN: MODEL_FAKE, FAKE_ERROR: "You've hit your limit · resets 3pm (Europe/Paris)" }
  const r = spawnSync(process.execPath, [VOICE, 'factcheck'], { cwd: b.cwd, encoding: 'utf8', env })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /default hit its limit, factcheck continues on codex/)
  assert.equal(new Date(b.state().out.default.until).getHours(), 15)
  assert.match(fs.readFileSync(path.join(b.cwd, 'voice-draft.factcheck.md'), 'utf8'), /gpt-fake-1/)
  assert.match(b.models([]).out, /factcheck: default \[out\] > codex, last codex \(gpt-fake-1\)/)
})

test('yt voice factcheck: with every backend out it exits 3 with the reset time', () => {
  const b = box({ voice: { mode: 'lines', style: 'building-games' }, models: { factcheck: 'default' } })
  b.put('voice-facts.json', { fall: [{ id: 'f1', text: 'the hero fell through the floor', source: 's' }] })
  b.put('voice-draft.json', { version: 1, bankRead: [], beats: [{ label: 'fall', versions: ['1a', '1b'].map((id) => ({ id, text: 'The hero fell through the floor.', template: 't', bank: 'monologue', facts: ['f1'] })) }] })
  const env = { ...b.env, YT_MODEL_BIN: MODEL_FAKE, FAKE_ERROR: 'AI usage limit reached|1797697786' }
  const r = spawnSync(process.execPath, [VOICE, 'factcheck'], { cwd: b.cwd, encoding: 'utf8', env })
  assert.equal(r.status, 3, r.stderr)
  assert.match(r.stderr, /every backend for factcheck is out of its limit \(default until .*\)\. Try again after/)
  assert.equal(b.state().out.default.until, RESET_ISO)
  assert.equal(b.calls().filter((c) => c.args[0] === 'exec').length, 0, 'Codex is not in the order, so it is never called')
})

// ---- rate bursts and the in-flight cap ----

const FAST = { YT_CODEX_BACKOFF_MS: '20,20,20,20' }

test('a 429 burst is retried on the same backend, then answers; the backend is never marked out', () => {
  const b = box()
  b.reply(2, 'second try')
  const r = b.run(['ask', '--step', 'judge', 'go'], { extra: { ...FAST, FAKE_MODE: 'burst', FAKE_BURST_COUNT: '2' } })
  assert.equal(r.code, 0, r.err)
  assert.match(r.err, /codex rate burst \(429\), retry 1 of 4/)
  assert.equal(b.calls().length, 3)
  assert.equal(fs.existsSync(b.env.YT_MODELS_STATE) ? Object.keys(b.state().out).length : 0, 0)
  assert.doesNotMatch(r.err, /continues on default/)
})

test('a 429 burst that never clears fails after 4 retries, without marking codex out or falling back', () => {
  const b = box()
  const r = b.run(['ask', '--step', 'judge', 'go'], { extra: { ...FAST, FAKE_MODE: 'burst', FAKE_BURST_COUNT: '99' } })
  assert.notEqual(r.code, 0)
  assert.match(r.err, /rate burst \(429\), still refused after 5 tries/)
  assert.equal(b.calls().length, 5)
  assert.equal(fs.existsSync(b.env.YT_MODELS_STATE) ? Object.keys(b.state().out).length : 0, 0)
  assert.doesNotMatch(r.err, /continues on default|usage limit/)
})

test('classify: a 429 is a burst, a usage limit stays a usage limit, even when it mentions both', async () => {
  const { classify, backoffMs, BURST_BACKOFF_MS } = await import('../lib/throttle.mjs')
  assert.equal(classify('Reconnecting... 1/5 (exceeded retry limit, last status: 429 Too Many Requests)'), 'burst')
  assert.equal(classify("You've hit your usage limit. Try again later."), 'usage')
  assert.equal(classify('usage limit reached, last status 429'), 'usage')
  assert.equal(classify('boom'), null)
  assert.deepEqual(BURST_BACKOFF_MS, [15000, 30000, 60000, 120000])
  assert.equal(backoffMs(0, {}, () => 0.5), 15000)
  assert.equal(backoffMs(3, {}, () => 0), 90000)
  assert.equal(backoffMs(9, {}, () => 1), 150000)
})

test('the in-flight cap holds across two yt processes', async () => {
  const { spawn } = await import('node:child_process')
  const b = box()
  const slots = path.join(b.dir, 'slots')
  const env = { ...b.env, YT_CODEX_SLOTS_DIR: slots, YT_CODEX_MAX_INFLIGHT: '2', FAKE_HOLD_MS: '400' }
  const runOne = () => new Promise((res) => {
    const p = spawn(process.execPath, [CLI, 'ask', 'go'], { cwd: b.cwd, env, stdio: ['pipe', 'ignore', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('close', (code) => res({ code, err }))
    p.stdin.end('')
  })
  // two processes, two calls each: four calls, at most two at once
  const rs = await Promise.all([runOne(), runOne(), runOne(), runOne()])
  for (const r of rs) assert.equal(r.code, 0, r.err)
  let live = 0
  let peak = 0
  for (const l of fs.readFileSync(path.join(b.fake, 'flight.log'), 'utf8').split('\n').filter(Boolean)) {
    live += l.startsWith('start') ? 1 : -1
    peak = Math.max(peak, live)
  }
  assert.equal(peak, 2)
  assert.deepEqual(fs.readdirSync(slots), [])
})

test('a slot left by a dead process is taken over', async () => {
  const { acquireSlot } = await import('../lib/throttle.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-slots-'))
  fs.writeFileSync(path.join(dir, 'slot-0'), '2147483646')
  const release = await acquireSlot({ env: { YT_CODEX_SLOTS_DIR: dir, YT_CODEX_MAX_INFLIGHT: '1' } })
  assert.equal(fs.readFileSync(path.join(dir, 'slot-0'), 'utf8'), String(process.pid))
  release()
  assert.deepEqual(fs.readdirSync(dir), [])
})

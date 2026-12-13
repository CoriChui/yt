// yt voice factcheck end to end in a temp video folder, with a fake model binary (fixtures/fake-model.mjs). Never the real model.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const VOICE = fileURLToPath(new URL('../voice.mjs', import.meta.url))
const FAKE = fileURLToPath(new URL('./fixtures/fake-model.mjs', import.meta.url))

function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-fact-')))
  const root = path.join(dir, 'video')
  const fake = path.join(dir, 'fake')
  fs.mkdirSync(root)
  fs.mkdirSync(fake)
  const put = (f, x) => fs.writeFileSync(path.join(root, f), typeof x === 'string' ? x : JSON.stringify(x))
  put('video.json', { slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { mode: 'lines', style: 'building-games' }, models: { factcheck: 'default' } })
  put('voice-facts.json', { fall: [{ id: 'f1', text: 'the hero fell through the floor', source: 's' }], win: [{ id: 'f1', text: 'we won', source: 's' }] })
  const v = (id, text) => ({ id, text, template: 't', bank: 'monologue', facts: ['f1'] })
  put('voice-draft.json', { version: 1, bankRead: [], beats: [
    { label: 'fall', versions: [v('1a', 'The hero fell through the floor.'), v('1b', 'It fell because the AI wanted to.')] },
    { label: 'win', picked: '2a', words: 'ok', versions: [v('2a', 'We won after 412 tries.'), v('2b', 'We won.')] },
  ] })
  const run = (...args) => {
    const r = spawnSync(process.execPath, [VOICE, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_MODEL_BIN: FAKE, FAKE_DIR: fake } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const calls = () => (fs.existsSync(path.join(fake, 'calls.jsonl')) ? fs.readFileSync(path.join(fake, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const draft = () => JSON.parse(fs.readFileSync(path.join(root, 'voice-draft.json'), 'utf8'))
  return { dir, root, fake, put, run, calls, draft }
}
const problem = { problems: [{ label: 'fall', id: '1b', text: 'because the AI wanted to', why: 'a cause the facts do not give' }] }

test('check only: a report next to the draft, a short summary, the draft untouched, exit 0', () => {
  const f = folder()
  fs.writeFileSync(path.join(f.fake, 'check-1.json'), JSON.stringify(problem))
  const before = fs.readFileSync(path.join(f.root, 'voice-draft.json'), 'utf8')
  const r = f.run('factcheck')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /fact check of voice-draft\.json: 4 versions, 2 problems at the start, 2 left \(1 from the model, 1 from the lint\)/)
  assert.match(r.out, /1 on picked lines, left alone/)
  assert.match(r.out, /fall \/ 1b: "because the AI wanted to"/)
  const report = fs.readFileSync(path.join(f.root, 'voice-draft.factcheck.md'), 'utf8')
  assert.match(report, /## Left \(2\)/)
  assert.equal(fs.readFileSync(path.join(f.root, 'voice-draft.json'), 'utf8'), before)
  assert.equal(f.calls().length, 1)
})

test('the call is headless model call with no tools and no settings, the prompt on stdin', () => {
  const f = folder()
  f.run('factcheck')
  const { args, user } = f.calls()[0]
  const at = (flag) => args[args.indexOf(flag) + 1]
  assert.equal(args[0], '-p')
  assert.equal(at('--tools'), '')
  assert.equal(at('--setting-sources'), '')
  assert.ok(args.includes('--strict-mcp-config') && args.includes('--no-session-persistence'))
  assert.equal(at('--output-format'), 'json')
  assert.ok(at('--model') && at('--effort'))
  assert.match(at('--system-prompt'), /^You check a voice-over/)
  assert.match(user, /the hero fell through the floor/)
  assert.ok(!args.some((a) => /key|token/i.test(a)))
  assert.equal(f.run('factcheck', '--model', 'other-model-id').code, 0)
  assert.equal(f.calls()[1].args[f.calls()[1].args.indexOf('--model') + 1], 'other-model-id')
})

test('picture facts reach the default image reader in an isolated folder; missing frames stop the check', () => {
  const f = folder()
  const source = ['start.jpg', 'middle.jpg', 'end.jpg']
  for (const name of source) f.put(name, 'image evidence')
  f.put('voice-facts.json', { fall: [{ id: 'p1', kind: 'picture', text: 'The hero is on the floor.', source }] })
  const r = f.run('factcheck')
  assert.equal(r.code, 0, r.err)
  const visual = f.calls().find((c) => c.args[c.args.indexOf('--tools') + 1] === 'Read')
  assert.ok(visual)
  assert.match(visual.user, /Read every image/)
  assert.match(visual.user, /p1: start = image 1, middle = image 2, end = image 3/)
  const dir = visual.args[visual.args.indexOf('--add-dir') + 1]
  assert.ok(!fs.existsSync(dir), 'temporary image copies removed after the call')
  assert.equal(visual.args[visual.args.indexOf('--allowedTools') + 1], 'Read')
  fs.unlinkSync(path.join(f.root, 'end.jpg'))
  const missing = f.run('factcheck')
  assert.equal(missing.code, 1)
  assert.match(missing.err, /missing frame/)
})

test('--fix rewrites the unpicked flagged line, notes the old text, leaves the picked one, and checks again', () => {
  const f = folder()
  fs.writeFileSync(path.join(f.fake, 'check-1.json'), JSON.stringify(problem))
  fs.writeFileSync(path.join(f.fake, 'check-2.json'), '{"problems":[]}')
  fs.writeFileSync(path.join(f.fake, 'fix.txt'), 'It fell, that was fast.\n')
  const r = f.run('factcheck', '--fix')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /rewrote 1 version in 1 round/)
  const d = f.draft()
  assert.equal(d.beats[0].versions[1].text, 'It fell, that was fast.')
  assert.match(d.beats[0].versions[1].note, /^Fact check \d{4}-\d{2}-\d{2}: was "It fell because the AI wanted to\."$/)
  assert.equal(d.beats[1].versions[0].text, 'We won after 412 tries.', 'the picked line stays')
  assert.equal(f.calls().filter((c) => c.args[c.args.indexOf('--system-prompt') + 1].startsWith('You fix')).length, 1)
  assert.match(fs.readFileSync(path.join(f.root, 'voice-draft.factcheck.md'), 'utf8'), /## Rewritten \(1\)/)
})

test('a model error, a missing draft, missing facts and bad flags are one clear line', () => {
  const f = folder()
  const r = spawnSync(process.execPath, [VOICE, 'factcheck'], { cwd: f.root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', YT_MODEL_BIN: FAKE, FAKE_DIR: f.fake, FAKE_ERROR: '1' } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /yt voice: model call: the model failed/)
  assert.match(f.run('factcheck', 'nope.json').err, /no voice draft at .*nope\.json/)
  assert.match(f.run('factcheck', '--bad').err, /usage: yt voice factcheck/)
  fs.unlinkSync(path.join(f.root, 'voice-facts.json'))
  assert.match(f.run('factcheck').err, /no facts at/)
})

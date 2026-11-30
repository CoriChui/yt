import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { scoreRun } from '../lib/agents.mjs'
import { compareAgentRuns, readHistory } from '../lib/history.mjs'
import { AGENT_FILES, dueKinds, gitChangedSince, prepareRun } from '../lib/prepare.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-agents-'))
const write = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v)) }

// a cases folder with one case of each kind, built from scratch (the committed fixtures have no input files)
function cases(root) {
  const mk = (id, kind, expect, inputs, files) => {
    const dir = path.join(root, id)
    write(path.join(dir, 'case.json'), { id, kind, record: { file: 'record.txt', words: 'fake' }, inputs, expect })
    write(path.join(dir, 'record.txt'), 'the recorded answer')
    for (const [f, v] of Object.entries(files)) write(path.join(dir, f), v)
    return dir
  }
  const cut = { beats: [{ label: 'a', dur: 4 }, { label: 'slow', dur: 4 }, { label: 'c', dur: 4 }] }
  return [
    mk('critic-1', 'critic', { beats: ['slow'], within: 1 }, ['cut.json'], { 'cut.json': cut }),
    mk('editor-1', 'editor', { beat: 'slow', change: 'removed', reach: 1 }, ['cut.json', 'video.json'], { 'cut.json': cut, 'video.json': { slug: 'x' } }),
    mk('hook-1', 'hook', { pick: 'The toy that broke', within: 1 }, ['candidates.json'], { 'candidates.json': ['The toy that broke', 'Another'] }),
    mk('packaging-1', 'packaging', { pick: 'Toy Test', field: 'title', within: 2 }, ['candidates.json'], { 'candidates.json': ['Toy Test', 'A game-changer toy'] }),
  ]
}
const load = (dirs) => dirs.map((dir) => ({ case: JSON.parse(fs.readFileSync(path.join(dir, 'case.json'), 'utf8')), dir }))

test('prepare writes one folder per case with its inputs and a brief that names the output file', () => {
  const root = tmp()
  const dirs = cases(path.join(root, 'cases'))
  const runDir = path.join(root, 'runs', 'r1')
  const written = prepareRun(load(dirs), runDir)
  assert.equal(written.length, 4)
  for (const d of written) {
    const brief = fs.readFileSync(path.join(d, 'brief.md'), 'utf8')
    assert.match(brief, /output\.json/)
    assert.equal(fs.existsSync(path.join(d, 'record.txt')), false, 'the recorded answer is never copied')
    assert.equal(fs.existsSync(path.join(d, 'case.json')), false)
  }
  assert.ok(fs.existsSync(path.join(runDir, 'editor-1', 'cut.json')))
  assert.ok(fs.existsSync(path.join(runDir, 'editor-1', 'video.json')))
  assert.match(fs.readFileSync(path.join(runDir, 'hook-1', 'brief.md'), 'utf8'), /commands\/hook\.md/)
  // a re-run names output.2.json
  write(path.join(runDir, 'hook-1', 'output.json'), { ranked: [] })
  prepareRun(load(dirs).filter((c) => c.case.id === 'hook-1'), runDir)
  assert.match(fs.readFileSync(path.join(runDir, 'hook-1', 'brief.md'), 'utf8'), /output\.2\.json/)
})

const answers = (runDir, { editorOk = true } = {}) => {
  write(path.join(runDir, 'critic-1', 'output.json'), { beats: [{ n: 1, label: 'a', time: '0:00', score: 9, why: 'w' }, { n: 2, label: 'slow', time: '0:04', score: 2, why: 'w' }], leaves: [] })
  write(path.join(runDir, 'editor-1', 'output.json'), { beats: [{ label: 'a', dur: 4 }, { label: 'c', dur: 4 }] })
  write(path.join(runDir, 'hook-1', 'output.json'), { ranked: ['The toy that broke', 'Another'] })
  write(path.join(runDir, 'hook-1', 'output.2.json'), { ranked: ['Another', 'The toy that broke'] })
  write(path.join(runDir, 'packaging-1', 'output.json'), { ranked: ['A game-changer toy', 'Toy Test'] })
}
const config = { packaging: { stockPhrases: ['game-changer'], vendorNames: [] } }
const setup = () => {
  const root = tmp()
  const dirs = cases(path.join(root, 'cases'))
  const runDir = path.join(root, 'runs', 'r1')
  prepareRun(load(dirs), runDir)
  return { root, casesDir: path.join(root, 'cases'), runDir, historyFile: path.join(root, 'history.jsonl') }
}

test('score reads output.json and output.2.json and appends one agents row with per-case results', () => {
  const s = setup()
  answers(s.runDir)
  const execs = []
  const exec = (argv, { cwd }) => { execs.push({ argv, cwd }); return { ok: true, output: '' } }
  const r = scoreRun({ ...s, config, root: s.root, exec, now: new Date('2026-11-18T10:00:00Z') })
  const rows = readHistory(s.historyFile)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].type, 'agents')
  const by = Object.fromEntries(rows[0].cases.map((c) => [c.id, c]))
  assert.equal(by['critic-1'].pass, true)
  assert.equal(by['editor-1'].pass, true)
  assert.equal(by['hook-1'].results.length, 2)
  assert.deepEqual(by['hook-1'].results.map((x) => x.pass), [true, false])
  assert.equal(by['hook-1'].pass, true, 'any output passing passes the case')
  // the stock phrase in the first ranked packaging entry fails the case
  assert.equal(by['packaging-1'].pass, false)
  assert.match(by['packaging-1'].results[0].why, /stock phrase/)
  // editor: lint then story, each in a temp copy that is gone after, with the output cut in place of the original
  assert.deepEqual(execs.map((e) => e.argv.slice(1, 3)), [['cut', 'lint'], ['cut', 'story']])
  assert.equal(execs[0].cwd, path.dirname(execs[0].argv[3]))
  assert.equal(fs.readdirSync(path.join(s.runDir, 'editor-1')).some((f) => f.startsWith('check-')), false)
  assert.match(r.lines[0], /3 of 4 cases pass/)
})

test('editor checks that cannot run count as checksOk false with the reason', () => {
  const s = setup()
  answers(s.runDir)
  const r = scoreRun({ ...s, config, root: s.root, exec: () => ({ ok: false, output: 'boom: no video\nmore' }), now: new Date('2026-11-18T10:00:00Z') })
  const ed = r.row.cases.find((c) => c.id === 'editor-1')
  assert.equal(ed.pass, false)
  assert.match(ed.results[0].checks.reason, /yt cut lint failed: boom/)
})

test('a run with no outputs at all is refused', () => {
  const s = setup()
  assert.throws(() => scoreRun({ ...s, config, root: s.root, exec: () => ({ ok: true, output: '' }) }), /nothing to score/)
  assert.equal(readHistory(s.historyFile).length, 0)
})

test('the compare with the last run lists cases that went from pass to fail first', () => {
  const prev = { cases: [{ id: 'b', pass: true }, { id: 'a', pass: false }, { id: 'z', pass: true }, { id: 'c', pass: true }] }
  const cur = { cases: [{ id: 'a', pass: true }, { id: 'b', pass: false }, { id: 'z', pass: false }, { id: 'c', pass: true }, { id: 'n', pass: true }] }
  assert.deepEqual(compareAgentRuns(prev, cur), ['b: pass to fail', 'z: pass to fail', 'a: fail to pass', 'n: new'])
  assert.deepEqual(compareAgentRuns(null, cur), [])
})

test('score prints the compare against the last agents run', () => {
  const s = setup()
  answers(s.runDir)
  const exec = () => ({ ok: true, output: '' })
  scoreRun({ ...s, config, root: s.root, exec, now: new Date('2026-11-18T10:00:00Z') })
  write(path.join(s.runDir, 'critic-1', 'output.json'), { beats: [{ n: 1, label: 'a', time: '0:00', score: 1, why: 'w' }, { n: 2, label: 'slow', time: '0:04', score: 9, why: 'w' }], leaves: [] })
  const r = scoreRun({ ...s, config, root: s.root, exec, now: new Date('2026-11-18T11:00:00Z') })
  assert.ok(r.lines.includes('critic-1: pass to fail'))
  assert.equal(readHistory(s.historyFile).length, 2)
})

const row = (at, kinds) => ({ at, type: 'agents', cases: kinds.map((kind, i) => ({ id: `${kind}-${i}`, kind, pass: true })) })
test('a kind never scored is due', () => {
  const due = dueKinds([row('2026-11-01T00:00:00Z', ['critic', 'hook'])], () => false)
  assert.deepEqual(due, ['editor', 'packaging'])
})

test('a kind is due when its agent files changed after its last scored run', () => {
  const seen = []
  const changedSince = (paths, since) => { seen.push([paths, since]); return paths.includes('agents/editor.md') }
  const history = [row('2026-11-01T00:00:00Z', ['critic', 'editor', 'hook', 'packaging']), row('2026-11-05T00:00:00Z', ['critic'])]
  assert.deepEqual(dueKinds(history, changedSince), ['editor'])
  assert.deepEqual(seen.find(([p]) => p === AGENT_FILES.critic)[1], '2026-11-05T00:00:00Z', 'the last scored run of that kind')
  assert.deepEqual(seen.find(([p]) => p === AGENT_FILES.hook)[1], '2026-11-01T00:00:00Z')
})

test('due fails with the git error when git log fails, and does not say nothing is due', () => {
  const notRepo = tmp()
  assert.throws(() => gitChangedSince(notRepo, ['agents'], '2026-11-01T00:00:00Z'), /^Error: git log failed: .+/)
  // through the CLI: a git that cannot read its repo gives one yt eval line and exit 1
  const proj = tmp()
  write(path.join(proj, 'video.json'), { slug: 'x', title: 'x', pitch: { id: 'x' }, paths: { outputBase: path.join(proj, 'base') } })
  write(path.join(proj, 'base', '_eval', 'history.jsonl'), `${JSON.stringify(row('2026-11-01T00:00:00Z', ['critic', 'editor', 'hook', 'packaging']))}\n`)
  const cli = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'eval.mjs')
  const r = spawnSync(process.execPath, [cli, 'agents', 'due'], { cwd: proj, encoding: 'utf8', env: { ...process.env, GIT_DIR: path.join(proj, 'no-such-git-dir') } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt eval: git log failed: /)
  assert.doesNotMatch(r.stdout, /no kind is due/)
})

test('real yt cut lint and story on the temp copy: a clean output cut passes the checks, a broken one fails', () => {
  const root = tmp()
  const dir = path.join(root, 'cases', 'editor-real')
  const cut = { name: 'Sample', media: {}, story: { artifact: 'a timer', use: 'it counts down', claim: 'it rings on time' }, beats: [
    { label: 'Hook', placeholder: 6, shows: 'artifact', built: true, goal: true, peak: 'reveal' },
    { label: 'Build', placeholder: 6, shows: 'process', peak: 'fail' },
    { label: 'Ring', placeholder: 6, shows: 'artifact', peak: 'reveal' }] }
  write(path.join(dir, 'case.json'), { id: 'editor-real', kind: 'editor', record: { file: 'record.txt', words: 'fake' }, inputs: ['cut.json', 'video.json'], expect: { beat: 'Build', change: 'removed', reach: 5 } })
  write(path.join(dir, 'record.txt'), 'x')
  write(path.join(dir, 'cut.json'), cut)
  write(path.join(dir, 'video.json'), { slug: 'x', title: 'x', pitch: { id: 'x' }, paths: { output: path.join(root, 'out'), outputBase: path.join(root, 'base') } })
  const runDir = path.join(root, 'runs', 'r1')
  prepareRun(load([dir]), runDir)
  write(path.join(runDir, 'editor-real', 'output.json'), { ...cut, beats: [cut.beats[0], cut.beats[2]] })
  write(path.join(runDir, 'editor-real', 'output.2.json'), { ...cut, beats: [cut.beats[0], { label: 'Ring', src: 'NOPE', dur: 6, shows: 'artifact' }] })
  const r = scoreRun({ runDir, casesDir: path.join(root, 'cases'), historyFile: path.join(root, 'h.jsonl'), config, root })
  const [clean, broken] = r.row.cases[0].results
  assert.equal(clean.checks.ok, true, clean.checks.reason)
  assert.equal(broken.checks.ok, false)
  assert.match(broken.checks.reason, /yt cut lint failed/)
  assert.equal(fs.readdirSync(path.join(runDir, 'editor-real')).some((f) => f.startsWith('check-')), false)
})

test('prepare refuses an input named like a file the run folder writes', () => {
  const root = tmp()
  const runDir = path.join(root, 'run')
  for (const name of ['brief.md', 'output.json', 'output.2.json']) {
    const kase = { id: 'c', kind: 'critic', record: { file: 'r', words: 'x' }, inputs: [name], expect: { beats: ['a'], within: 1 } }
    write(path.join(root, name), '{}')
    assert.throws(() => prepareRun([{ case: kase, dir: root }], runDir), new RegExp(name.replaceAll('.', '\\.')))
  }
})

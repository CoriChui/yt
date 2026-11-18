import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { heavyOutsiders } from '../../rec/lib/session.mjs'
import { readHistory } from '../lib/history.mjs'
import { compareRuns, formatDiff, heavyGuard, readReplays, replayVerdict, runResult } from '../lib/pipeline.mjs'
import { runPipeline, wrapCommand } from '../lib/run-pipeline.mjs'

const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval.mjs')
const YT = '/yt.mjs'
const allSteps = ['lint', 'story', 'coverage', 'verify', 'honesty', 'focus', 'picture', 'times', 'timeline', 'preview', 'qa'].map((name) => ({ name, argv: [YT, name === 'picture' || name === 'times' ? 'audio' : 'cut', name, '/c/cut.json', ...(name === 'qa' ? ['--gate'] : [])] }))

function fixture() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-full-')))
  const evalDir = path.join(dir, '_eval')
  const snap = path.join(evalDir, 'ep1')
  fs.mkdirSync(path.join(snap, 'audio'), { recursive: true })
  fs.writeFileSync(path.join(snap, 'audio', 'voice.txt'), 'voice')
  fs.writeFileSync(path.join(snap, 'cut.json'), JSON.stringify({ name: 'Fx', fps: 30, width: 320, height: 180, media: {}, beats: [{ label: 'a', placeholder: 2 }, { label: 'b', placeholder: 3 }] }))
  fs.writeFileSync(path.join(snap, 'old-cut.json'), JSON.stringify({ name: 'Old', fps: 30, width: 320, height: 180, media: {}, beats: [{ label: 'a', placeholder: 2 }, { label: 'b', placeholder: 3 }] }))
  fs.writeFileSync(path.join(snap, 'video.json'), JSON.stringify({ slug: 'fx', title: 'Fx', pitch: { id: 'fx' }, paths: { output: path.join(snap, 'out') } }))
  fs.writeFileSync(path.join(snap, 'manifest.json'), JSON.stringify({ files: [] }))
  return { dir, evalDir, snap }
}
const tree = (root) => fs.readdirSync(root, { recursive: true }).sort().map((p) => {
  const f = path.join(root, p)
  return `${p}:${fs.statSync(f).isFile() ? crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex') : 'dir'}`
})
const qaReport = (flags) => JSON.stringify({ meta: {}, flags })

// ---- the guard ----
test('full refuses while recording', () => {
  assert.match(heavyGuard({ recording: true, heavy: [] }), /OBS is recording/)
  assert.equal(heavyGuard({ recording: false, heavy: [] }), null)
})

test('full runs beside one other heavy job, refuses beside two and names them', () => {
  const one = ' 4242     1 310.0 /usr/local/bin/ffmpeg\n 7     1   2.0 /bin/zsh\n  99    1 400.0 /Applications/OBS.app/Contents/MacOS/OBS\n'
  assert.equal(heavyGuard({ recording: false, heavy: heavyOutsiders(one) }), null)
  const ps = one + ' 5151     1 250.0 /usr/local/bin/ffmpeg\n'
  const heavy = heavyOutsiders(ps)
  const why = heavyGuard({ recording: false, heavy })
  assert.match(why, /two heavy jobs are already running/)
  assert.match(why, /ffmpeg 4242/)
  assert.match(why, /ffmpeg 5151/)
  assert.ok(!/OBS/.test(why.replace('OBS is recording', '')))
})

test('a refused run (recording or busy) exits 1 with one yt eval line, runs nothing, and writes a history row with the reason', () => {
  for (const full of [false, true]) {
    const f = fixture()
    let ran = 0
    const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', full, buildStepsFn: () => allSteps, exec: () => { ran++; return { ok: true, output: '' } }, busy: () => 'OBS is recording: stop it first.' })
    assert.equal(r.exit, 1)
    assert.equal(r.lines.length, 1)
    assert.match(r.lines[0], /^yt eval: OBS is recording/)
    assert.equal(ran, 0)
    assert.ok(!fs.existsSync(path.join(f.snap, 'runs')))
    const rows = readHistory(path.join(f.evalDir, 'history.jsonl'))
    assert.equal(rows.length, 1)
    assert.equal(rows[0].exit, 1)
    assert.match(rows[0].refused, /OBS is recording/)
  }
})

test('the CLI refuses a light run while OBS records: exit 1, one yt eval line', () => {
  const f = fixture()
  const base = f.dir
  fs.writeFileSync(path.join(f.dir, 'video.json'), JSON.stringify({ slug: 'x', title: 'x', pitch: { id: 'x' }, paths: { outputBase: base } }))
  fs.mkdirSync(path.join(base, 'vid', 'state'), { recursive: true })
  fs.writeFileSync(path.join(base, 'vid', 'state', 'recording.json'), JSON.stringify({ recording: true }))
  const r = spawnSync(process.execPath, [entry, 'pipeline'], { cwd: f.dir, encoding: 'utf8' })
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stderr, /^yt eval: OBS is recording/)
  assert.equal(r.stderr.trim().split('\n').length, 1)
})

// ---- exit codes ----
test('a corrupt baseline counts as none: exit 2, no crash', () => {
  const f = fixture()
  fs.mkdirSync(path.join(f.snap, 'baseline'))
  fs.writeFileSync(path.join(f.snap, 'baseline', 'result.json'), '{not json')
  const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', buildStepsFn: () => allSteps, exec: () => ({ ok: true, output: '' }) })
  assert.equal(r.exit, 2)
  assert.match(r.lines[0], /no baseline/)
})

test('a missing step exits 1 with one yt eval line and a history row', () => {
  const f = fixture()
  const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', buildStepsFn: () => allSteps.filter((s) => s.name !== 'story'), exec: () => ({ ok: true, output: '' }) })
  assert.equal(r.exit, 1)
  assert.equal(r.lines.length, 1)
  assert.match(r.lines[0], /^yt eval: .*story/)
  assert.match(readHistory(path.join(f.evalDir, 'history.jsonl'))[0].refused, /story/)
})

test('an invalid cut exits 1 with one yt eval line, not 2', () => {
  const f = fixture()
  fs.writeFileSync(path.join(f.snap, 'cut.json'), '{broken')
  const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', buildStepsFn: () => allSteps, exec: () => ({ ok: true, output: '' }) })
  assert.equal(r.exit, 1)
  assert.equal(r.lines.length, 1)
  assert.match(r.lines[0], /^yt eval: .*cut/)
  assert.equal(readHistory(path.join(f.evalDir, 'history.jsonl')).length, 1)
})

// ---- the frozen snapshot stays frozen ----
test('a run leaves the snapshot unchanged (audio is copied, not linked), except for runs/', () => {
  const f = fixture()
  const before = tree(f.snap)
  runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', full: true, buildStepsFn: () => allSteps, exec: (step, { cwd }) => {
    fs.writeFileSync(path.join(cwd, 'audio', 'voice.txt'), 'changed by a step')
    fs.writeFileSync(path.join(cwd, 'audio', 'new.txt'), 'x')
    return { ok: true, output: '' }
  } })
  const after = tree(f.snap).filter((l) => !l.startsWith('runs'))
  assert.deepEqual(after, before)
  assert.equal(fs.readFileSync(path.join(f.snap, 'audio', 'voice.txt'), 'utf8'), 'voice')
  assert.ok(!fs.lstatSync(fs.readdirSync(path.join(f.snap, 'runs')).map((d) => path.join(f.snap, 'runs', d, 'audio'))[0]).isSymbolicLink())
})

// ---- full mode ----
test('wrapCommand runs a step at heavy-job priority under taskpolicy -c utility', () => {
  const w = wrapCommand(['/yt.mjs', 'cut', 'preview'], { taskpolicy: '/usr/sbin/taskpolicy' })
  assert.deepEqual([w.cmd, ...w.args], ['/usr/sbin/taskpolicy', '-c', 'utility', process.execPath, '/yt.mjs', 'cut', 'preview'])
  const plain = wrapCommand(['/yt.mjs', 'cut', 'lint'], { taskpolicy: null })
  assert.deepEqual([plain.cmd, ...plain.args], [process.execPath, '/yt.mjs', 'cut', 'lint'])
})

test('--full runs preview at 720p and qa, reads the QA report the run wrote, and checks the gate on each replay', () => {
  const f = fixture()
  fs.writeFileSync(path.join(f.snap, 'replays.json'), JSON.stringify([{ id: 'flicker-a', cutFile: 'old-cut.json', preview: 'old-preview.mp4', beats: [2], expectRule: 'flicker' }]))
  fs.writeFileSync(path.join(f.snap, 'old-preview.mp4'), 'x')
  const calls = []
  const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', full: true, buildStepsFn: () => allSteps, exec: (step, { cwd }) => {
    calls.push({ name: step.name, argv: step.argv, cwd })
    if (step.name === 'story-json') return { ok: true, output: '{"findings":[]}' }
    if (step.name === 'qa') {
      fs.mkdirSync(path.join(cwd, 'out', 'qa'), { recursive: true })
      fs.writeFileSync(path.join(cwd, 'out', 'qa', 'cut-qa.json'), qaReport([{ rule: 'leak', severity: 'error', beat: 1, at: '0:00.0', where: 'beat 1 "a" at 0:00.0' }]))
    }
    if (step.name === 'replay-flicker-a') {
      fs.mkdirSync(path.join(cwd, 'out', 'qa'), { recursive: true })
      fs.writeFileSync(path.join(cwd, 'out', 'qa', 'replay-flicker-a-qa.json'), qaReport([{ rule: 'flicker', severity: 'error', beat: 2, at: '0:02.0', where: 'beat 2 "b" at 0:02.0' }]))
    }
    return { ok: step.name !== 'qa', output: '' }
  } })
  const preview = calls.find((c) => c.name === 'preview')
  assert.deepEqual(preview.argv.slice(-2), ['--height', '720'])
  const qaFinding = r.result.findings.find((x) => x.rule === 'qa:leak')
  assert.ok(qaFinding, 'the run read out/qa/cut-qa.json')
  assert.equal(r.result.gate, 'fail')
  const rc = calls.find((c) => c.name === 'replay-flicker-a')
  assert.equal(rc.argv[0], YT)
  assert.deepEqual(rc.argv.slice(1, 3), ['cut', 'qa'])
  assert.ok(rc.argv[3].startsWith(path.join(f.snap, 'runs')), 'the replay runs on a copy inside the run, not the snapshot')
  assert.deepEqual(rc.argv.slice(4), ['--beats', '2', '--gate', '--preview', path.join(f.snap, 'old-preview.mp4')])
  assert.deepEqual(r.result.replays.map((x) => [x.id, x.pass]), [['flicker-a', true]])
  assert.deepEqual(r.result.replays[0].at, ['0:02.0'])
  assert.ok(!fs.existsSync(path.join(f.snap, 'out')))
})

function replayRun(f, replays, { previewMade = true } = {}) {
  fs.writeFileSync(path.join(f.snap, 'replays.json'), JSON.stringify(replays))
  const calls = []
  const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', full: true, buildStepsFn: () => allSteps, exec: (step, { cwd }) => {
    calls.push({ name: step.name, argv: step.argv })
    if (step.name === 'preview' && previewMade) {
      fs.mkdirSync(path.join(cwd, 'out', 'preview'), { recursive: true })
      fs.writeFileSync(path.join(cwd, 'out', 'preview', 'cut-focus.mp4'), 'x')
    }
    if (step.name === 'story-json') return { ok: true, output: '{}' }
    if (step.name.startsWith('replay-')) {
      fs.mkdirSync(path.join(cwd, 'out', 'qa'), { recursive: true })
      fs.writeFileSync(path.join(cwd, 'out', 'qa', `${step.name}-qa.json`), qaReport([{ rule: 'flicker', severity: 'error', beat: 1 }]))
    }
    return { ok: true, output: '' }
  } })
  return { r, calls }
}

test('a replay on the run\'s own cut uses the preview the full run just rendered', () => {
  const f = fixture()
  const { r, calls } = replayRun(f, [{ id: 'own', cutFile: 'cut.json', beats: [1], expectRule: 'flicker' }])
  const rc = calls.find((c) => c.name === 'replay-own')
  const i = rc.argv.indexOf('--preview')
  assert.ok(i > 0)
  assert.ok(rc.argv[i + 1].endsWith(path.join('out', 'preview', 'cut-focus.mp4')) && rc.argv[i + 1].startsWith(path.join(f.snap, 'runs')))
  assert.equal(r.result.replays[0].pass, true)
})

test('a replay with no preview to check is not run: pass null, never a fail, and null to null is no difference', () => {
  const f = fixture()
  const own = replayRun(f, [{ id: 'own', cutFile: 'cut.json', beats: [1], expectRule: 'flicker' }], { previewMade: false })
  assert.ok(!own.calls.some((c) => c.name === 'replay-own'), 'the gate is not called')
  assert.deepEqual([own.r.result.replays[0].id, own.r.result.replays[0].pass, own.r.result.replays[0].why], ['own', null, 'not run: no preview'])
  const f2 = fixture()
  const other = replayRun(f2, [{ id: 'old', cutFile: 'old-cut.json', beats: [1], expectRule: 'flicker' }])
  assert.equal(other.r.result.replays[0].pass, null)
  assert.equal(other.r.result.replays[0].why, 'not run: no preview')
  const f3 = fixture()
  const gone = replayRun(f3, [{ id: 'old', cutFile: 'old-cut.json', preview: 'nope.mp4', beats: [1], expectRule: 'flicker' }])
  assert.equal(gone.r.result.replays[0].pass, null)
  const nullRun = runResult({ replays: [{ id: 'a', pass: null, why: 'not run: no preview', at: [] }] })
  assert.deepEqual(compareRuns(nullRun, nullRun), [])
  const failing = runResult({ replays: [{ id: 'a', pass: false, why: 'x', at: [] }] })
  const lost = compareRuns(runResult({ replays: [{ id: 'a', pass: true, why: 'ok', at: ['0:05.0'] }] }), nullRun)
  assert.equal(lost.length, 1)
  assert.equal(lost[0].kind, 'replay')
  assert.match(lost[0].what, /"a" passed in the baseline and did not run now: not run: no preview/)
  const lostGone = compareRuns(runResult({ replays: [{ id: 'a', pass: true, why: 'ok', at: ['0:05.0'] }] }), runResult({}))
  assert.equal(lostGone.length, 1)
  assert.match(lostGone[0].what, /"a" passed in the baseline and is missing now/)
  assert.equal(lostGone[0].at, '0:05.0')
  assert.deepEqual(compareRuns(runResult({ replays: [{ id: 'a', pass: null, why: 'n', at: [] }] }), runResult({})), [], 'a replay that never passed is not lost')
  assert.equal(compareRuns(nullRun, failing).length, 1)
})

test('replays.json with a repeated id is refused with one yt eval line', () => {
  const f = fixture()
  const one = { id: 'dup', cutFile: 'old-cut.json', beats: [1], expectRule: 'r' }
  fs.writeFileSync(path.join(f.snap, 'replays.json'), JSON.stringify([one, one]))
  assert.throws(() => readReplays(f.snap), /duplicate replay id "dup"/)
  const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', full: true, buildStepsFn: () => allSteps, exec: () => ({ ok: true, output: '' }) })
  assert.equal(r.exit, 1)
  assert.equal(r.lines.length, 1)
  assert.match(r.lines[0], /^yt eval: .*duplicate replay id "dup"/)
})

test('a refusal after the run folder was made removes it and still writes its history row', () => {
  for (const buildStepsFn of [() => allSteps.filter((s) => s.name !== 'story'), () => { throw new Error('boom') }]) {
    const f = fixture()
    const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', buildStepsFn, exec: () => ({ ok: true, output: '' }) })
    assert.equal(r.exit, 1)
    assert.ok(!fs.existsSync(path.join(f.snap, 'runs')) || fs.readdirSync(path.join(f.snap, 'runs')).length === 0, 'no orphan run folder')
    assert.equal(readHistory(path.join(f.evalDir, 'history.jsonl')).length, 1)
  }
})

test('the CLI refuses a run while two other heavy jobs run, naming them: exit 1, one yt eval line', () => {
  const f = fixture()
  fs.writeFileSync(path.join(f.dir, 'video.json'), JSON.stringify({ slug: 'x', title: 'x', pitch: { id: 'x' }, paths: { outputBase: f.dir } }))
  const bin = path.join(f.dir, 'bin')
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, 'ps'), '#!/bin/sh\necho " 4242 1 310.0 /usr/local/bin/ffmpeg"\necho " 5151 1 250.0 /usr/local/bin/ffmpeg"\n', { mode: 0o755 })
  const r = spawnSync(process.execPath, [entry, 'pipeline'], { cwd: f.dir, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } })
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stderr, /^yt eval: two heavy jobs are already running \(ffmpeg 4242, ffmpeg 5151\)/)
  assert.equal(r.stderr.trim().split('\n').length, 1)
  assert.equal(r.stdout, '')
})

test('a light run does not run replays', () => {
  const f = fixture()
  fs.writeFileSync(path.join(f.snap, 'replays.json'), JSON.stringify([{ id: 'x', cutFile: 'old-cut.json', beats: [1], expectRule: 'r' }]))
  const names = []
  const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', buildStepsFn: () => allSteps, exec: (s) => { names.push(s.name); return { ok: true, output: '{}' } } })
  assert.ok(!names.some((n) => n.startsWith('replay-')))
  assert.deepEqual(r.result.replays, [])
})

// ---- replays ----
test('a replay passes when its rule fires on its beats and fails naming the rule when it does not', () => {
  const rep = { id: 'flicker-a', cutFile: 'x.json', beats: [8, 13], expectRule: 'flicker' }
  const flags = (...fs_) => ({ flags: fs_ })
  assert.deepEqual(replayVerdict(rep, flags({ rule: 'flicker', beat: 8, severity: 'error' })), { id: 'flicker-a', pass: true, why: 'flicker fired on beat 8' })
  const none = replayVerdict(rep, flags({ rule: 'leak', beat: 8, severity: 'error' }))
  assert.equal(none.pass, false)
  assert.match(none.why, /flicker did not fire on beat 8 or 13/)
  const wrongBeat = replayVerdict(rep, flags({ rule: 'flicker', beat: 2, severity: 'error' }))
  assert.equal(wrongBeat.pass, false)
  const missing = replayVerdict(rep, null)
  assert.equal(missing.pass, false)
  assert.match(missing.why, /no QA report/)
})

test('no replays file means no replays, not an error; an empty file too', () => {
  const f = fixture()
  assert.deepEqual(readReplays(f.snap), [])
  fs.writeFileSync(path.join(f.snap, 'replays.json'), '')
  assert.deepEqual(readReplays(f.snap), [])
  fs.writeFileSync(path.join(f.snap, 'replays.json'), '[]')
  assert.deepEqual(readReplays(f.snap), [])
  fs.writeFileSync(path.join(f.snap, 'replays.json'), JSON.stringify({ replays: [{ id: 'a', cutFile: 'c.json', beats: [1], expectRule: 'r' }] }))
  assert.equal(readReplays(f.snap).length, 1)
})

test('a replay that passed in the baseline and fails now is a difference, with its beats timeline times', () => {
  const base = runResult({ replays: [{ id: 'flicker-a', pass: true, why: 'ok', at: ['1:23.0', '2:01.5'] }] })
  const cur = runResult({ replays: [{ id: 'flicker-a', pass: false, why: 'flicker did not fire on beat 8 or 13', at: ['1:23.0', '2:01.5'] }] })
  const d = compareRuns(base, cur)
  assert.equal(d.length, 1)
  assert.equal(d[0].kind, 'replay')
  assert.equal(d[0].at, '1:23.0')
  assert.match(d[0].what, /flicker-a/)
  assert.match(d[0].what, /1:23\.0, 2:01\.5/)
  assert.match(formatDiff(d), /^1:23\.0 {2}\[replay\]/)
  assert.deepEqual(compareRuns(cur, base), [])
  assert.deepEqual(compareRuns(base, base), [])
  assert.deepEqual(compareRuns(runResult({}), runResult({})), [])
})

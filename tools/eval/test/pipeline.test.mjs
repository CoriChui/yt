import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { FULL_STEPS, LIGHT_STEPS, compareRuns, evalSteps, formatDiff, normalize, qaFindings, runResult, storyFindings } from '../lib/pipeline.mjs'
import { runPipeline } from '../lib/run-pipeline.mjs'
import { parseTimeline } from '../lib/timeline-clips.mjs'
import { loadConfig } from '../../core/lib/project.mjs'
import { readHistory } from '../lib/history.mjs'

const clip = (name, offset, duration, start = 0) => ({ name, offset, start, duration })
const result = (over = {}) => runResult({ steps: [{ name: 'lint', ok: true, lines: ['clean'] }], findings: [], clips: [clip('a', 0, 2)], gate: null, fps: 60, ...over })

test('two runs with the same output and different times and temp paths compare equal', () => {
  const out = (run, time) => [
    `yt cut lint: ${run}/cut.json is clean`,
    `  timeline "Fixture 2026-11-18 ${time}", 0:12.0 long`,
    `yt cut timeline: ${run}/out/cut.fcpxml`,
    `written at 2026-11-18T${time}:07.123Z`,
    'verify done in 3.4 s',
    '',
  ].join('\n')
  const a = normalize(out('/var/folders/x/_eval/ep1/runs/20261118-101500', '10:15'), { roots: ['/var/folders/x/_eval/ep1/runs/20261118-101500'] })
  const b = normalize(out('/private/tmp/other/_eval/ep1/runs/20261119-221000', '22:10'))
  assert.deepEqual(a, b)
  assert.ok(a.length >= 3 && a.every((l) => l.trim()))
  assert.deepEqual(compareRuns(result({ steps: [{ name: 'lint', ok: true, lines: a }] }), result({ steps: [{ name: 'lint', ok: true, lines: b }] })), [])
})

test('normalize keeps real changes: a different number stays a difference', () => {
  assert.notDeepEqual(normalize('3 beats over 12 s'), normalize('4 beats over 12 s'))
})

test('a finding that appears is reported with its rule and timeline time', () => {
  const story = { findings: [{ rule: 'win-streak', level: 'warn', detail: 'x', beats: [{ n: 4, start: 83.04, label: 'the demo' }] }] }
  const f = storyFindings(story)
  assert.deepEqual(f, [{ rule: 'win-streak', beat: 'the demo', level: 'warn', at: '1:23.0' }])
  const diffs = compareRuns(result(), result({ findings: f }))
  assert.equal(diffs.length, 1)
  assert.equal(diffs[0].kind, 'finding')
  assert.equal(diffs[0].at, '1:23.0')
  assert.match(diffs[0].what, /win-streak/)
  assert.match(formatDiff(diffs), /^1:23\.0 {2}\[finding\] new warn finding: win-streak at beat "the demo"/)
})

test('a finding is keyed by its beat label, so moving the beat does not make a new one', () => {
  const a = result({ findings: [{ rule: 'r', beat: 'x', level: 'warn', at: '0:10.0' }] })
  const b = result({ findings: [{ rule: 'r', beat: 'x', level: 'warn', at: '0:12.0' }] })
  assert.deepEqual(compareRuns(a, b), [])
})

test('qa flags become findings keyed by their beat label', () => {
  const f = qaFindings({ flags: [{ rule: 'leak', severity: 'error', beat: 3, at: '0:07.0', where: 'beat 3 "intro" at 0:07.0' }] })
  assert.deepEqual(f, [{ rule: 'qa:leak', beat: 'intro', level: 'error', at: '0:07.0' }])
})

test('a clip one frame longer is a difference; half a frame is not (fps 60)', () => {
  const base = result()
  assert.deepEqual(compareRuns(base, result({ clips: [clip('a', 0, 2 + 0.5 / 60)] })), [])
  const d = compareRuns(base, result({ clips: [clip('a', 0, 2 + 1 / 60)] }))
  assert.equal(d.length, 1)
  assert.equal(d[0].kind, 'clip')
  assert.equal(d[0].at, '0:00.0')
  assert.match(d[0].what, /duration/)
})

test('a clip that is added or gone is reported at its timeline time', () => {
  const d = compareRuns(result(), result({ clips: [clip('a', 0, 2), clip('b', 2, 3)] }))
  assert.deepEqual(d.map((x) => [x.kind, x.at]), [['clip', '0:02.0']])
})

test('a step that went from ok to failed is reported first', () => {
  const a = result({ steps: [{ name: 'lint', ok: true, lines: ['clean'] }, { name: 'story', ok: true, lines: ['s'] }], findings: [] })
  const b = result({ steps: [{ name: 'lint', ok: true, lines: ['clean', 'new line'] }, { name: 'story', ok: false, lines: ['s'] }], findings: [{ rule: 'r', beat: null, level: 'error' }] })
  const d = compareRuns(a, b)
  assert.equal(d[0].kind, 'step')
  assert.match(d[0].what, /story passed in the baseline and failed now/)
  assert.ok(d.length >= 3)
})

test('the gate going from pass to fail is a gate difference', () => {
  assert.deepEqual(compareRuns(result({ gate: 'pass' }), result({ gate: 'fail' })).map((d) => d.kind), ['gate'])
})

const allSteps = [
  { name: 'lint', argv: ['/yt.mjs', 'cut', 'lint', '/c/cut.json'] },
  { name: 'story', argv: ['/yt.mjs', 'cut', 'story', '/c/cut.json'] },
  { name: 'coverage', argv: ['/yt.mjs', 'cut', 'coverage', '/c/cut.json'] },
  { name: 'verify', argv: ['/yt.mjs', 'cut', 'verify', '/c/cut.json'] },
  { name: 'honesty', argv: ['/yt.mjs', 'cut', 'honesty', '/c/cut.json'] },
  { name: 'focus', argv: ['/yt.mjs', 'cut', 'focus', '/c/cut.json'] },
  { name: 'captions', argv: ['/yt.mjs', 'audio', 'captions', '/c/cut.json'] },
  { name: 'picture', argv: ['/yt.mjs', 'audio', 'picture', '/c/cut.json'] },
  { name: 'times', argv: ['/yt.mjs', 'audio', 'times', '/c/cut.json'] },
  { name: 'timeline', argv: ['/yt.mjs', 'cut', 'timeline', '/c/cut.json', '--focus'] },
  { name: 'preview', argv: ['/yt.mjs', 'cut', 'preview', '/c/cut.json', '--focus'] },
  { name: 'qa', argv: ['/yt.mjs', 'cut', 'qa', '/c/cut.json', '--gate'] },
]

test('evalSteps light drops focus, captions, times, preview and qa', () => {
  const names = evalSteps(allSteps, {}).map((s) => s.name)
  assert.deepEqual(names, LIGHT_STEPS)
  for (const n of ['focus', 'captions', 'times', 'preview', 'qa']) assert.ok(!names.includes(n), n)
  assert.deepEqual(evalSteps(allSteps, { full: true }).map((s) => s.name), FULL_STEPS)
})

test('evalSteps adds the packaging check only when the snapshot has packaging/upload.json', () => {
  assert.ok(!evalSteps(allSteps, { packaging: false }).some((s) => s.name === 'packaging'))
  const last = evalSteps(allSteps, { packaging: true }).at(-1)
  assert.equal(last.name, 'packaging')
  assert.deepEqual(last.argv.slice(1), ['packaging', 'check', '/c/cut.json'])
})

test('the packaging check runs after the cut is built and gated (cut, qa gate, then packaging), in light and full runs', () => {
  for (const full of [false, true]) {
    const names = evalSteps(allSteps, { full, packaging: true }).map((s) => s.name)
    assert.equal(names.at(-1), 'packaging')
    assert.deepEqual(names.slice(0, -1), full ? FULL_STEPS : LIGHT_STEPS)
    assert.ok(names.indexOf('timeline') < names.indexOf('packaging'))
    if (full) assert.ok(names.indexOf('qa') < names.indexOf('packaging'))
  }
})

test('the timeline reader takes the spine clips only, in frames of the cut', () => {
  const xml = `<fcpxml><resources><format id="r1" name="T" frameDuration="1/60s" width="1" height="1"/></resources>
  <library><event><project><sequence><spine>
          <asset-clip ref="a" name="S1 one &amp; two" offset="0s" start="30/60s" duration="120/60s" tcFormat="NDF">
            <adjust-volume amount="-96dB"/>
            <asset-clip ref="v" lane="-2" name="Voice beat 1" offset="0s" start="0s" duration="60/60s"/>
            <marker start="0s" duration="1/60s" value="x"/>
          </asset-clip>
          <gap name="PLACEHOLDER hole" offset="120/60s" start="0s" duration="61/60s"></gap>
  </spine></sequence></project></event></library></fcpxml>`
  const { fps, clips } = parseTimeline(xml)
  assert.equal(fps, 60)
  assert.deepEqual(clips, [{ name: 'S1 one & two', offset: 0, start: 0.5, duration: 2 }, { name: 'PLACEHOLDER hole', offset: 2, start: 0, duration: Number((61 / 60).toFixed(4)) }])
})

// ---- the run itself, with a fake executor ----
function snapshotFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-run-'))
  const evalDir = path.join(dir, '_eval')
  const snap = path.join(evalDir, 'ep1')
  fs.mkdirSync(snap, { recursive: true })
  fs.writeFileSync(path.join(snap, 'cut.json'), JSON.stringify({ name: 'Fx', media: {}, beats: [] }))
  fs.writeFileSync(path.join(snap, 'video.json'), JSON.stringify({ slug: 'fx', title: 'Fx', pitch: { id: 'fx' }, paths: { output: path.join(snap, 'out') } }))
  fs.writeFileSync(path.join(snap, 'manifest.json'), JSON.stringify({ files: [] }))
  return { dir, evalDir, snap }
}
const fcpxml = (dur) => `<fcpxml><resources><format id="r1" frameDuration="1/60s"/></resources><sequence><spine><asset-clip name="A" offset="0s" start="0s" duration="${dur}/60s"/></spine></sequence></fcpxml>`
const fakeExec = (state) => (step, { cwd }) => {
  if (step.name === 'timeline') {
    fs.mkdirSync(path.join(cwd, 'out'), { recursive: true })
    fs.writeFileSync(path.join(cwd, 'out', 'cut.fcpxml'), fcpxml(state.dur))
  }
  if (step.name === 'story-json') return { ok: true, output: JSON.stringify({ findings: state.findings ?? [] }) }
  return { ok: step.name !== state.failStep, output: `${step.name} ran in ${Math.random().toFixed(2)} s at ${cwd}\n` }
}

test('a run with no baseline exits 2 and says to accept; accept saves it; the next run matches; a change differs', () => {
  const f = snapshotFixture()
  const state = { dur: 120 }
  const base = { snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', exec: fakeExec(state), buildStepsFn: () => allSteps }
  const first = runPipeline({ ...base, now: new Date(2026, 10, 18, 10, 0, 0) })
  assert.equal(first.exit, 2)
  assert.match(first.lines[0], /no baseline yet: run with --accept/)
  assert.ok(!fs.existsSync(path.join(f.snap, 'baseline')))
  const acc = runPipeline({ ...base, accept: 'first good run', now: new Date(2026, 10, 18, 10, 1, 0) })
  assert.equal(acc.exit, 0)
  assert.ok(fs.existsSync(path.join(f.snap, 'baseline', 'result.json')))
  const same = runPipeline({ ...base, now: new Date(2026, 10, 18, 10, 2, 0) })
  assert.equal(same.exit, 0, same.lines.join('\n'))
  state.dur = 121
  const changed = runPipeline({ ...base, now: new Date(2026, 10, 18, 10, 3, 0) })
  assert.equal(changed.exit, 1)
  assert.match(changed.lines[0], /\[clip\] clip "A"/)
  state.failStep = 'coverage'
  state.dur = 120
  const failed = runPipeline({ ...base, now: new Date(2026, 10, 18, 10, 4, 0) })
  assert.equal(failed.exit, 1)
  assert.ok(failed.result.steps.some((s) => s.name === 'honesty'), 'a failing step does not stop the run')
  assert.match(failed.lines[0], /coverage passed in the baseline and failed now/)
  const rows = readHistory(path.join(f.evalDir, 'history.jsonl'))
  assert.deepEqual(rows.map((r) => [r.type, r.exit]), [['pipeline', 2], ['accept', undefined], ['pipeline', 0], ['pipeline', 0], ['pipeline', 1], ['pipeline', 1]])
  assert.equal(rows[1].why, 'first good run')
})

test('a run never writes outside its own folder, the Resolve hand-off included', () => {
  const f = snapshotFixture()
  fs.writeFileSync(path.join(f.snap, 'scratchpad.md'), '## Decisions\n')
  const before = new Set(fs.readdirSync(f.dir, { recursive: true }))
  let sawScratchpad = false
  runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', buildStepsFn: () => allSteps, exec: (step, { cwd }) => {
    // what the timeline step does: it writes next-import.lua under the config's outputBase
    const { config } = loadConfig(cwd)
    fs.mkdirSync(config.paths.outputBase, { recursive: true })
    fs.writeFileSync(path.join(config.paths.outputBase, 'next-import.lua'), 'x')
    sawScratchpad ||= fs.existsSync(path.join(cwd, 'scratchpad.md'))
    return { ok: true, output: '' }
  } })
  assert.ok(sawScratchpad, 'the run folder has the scratchpad for coverage')
  const added = fs.readdirSync(f.dir, { recursive: true }).filter((p) => !before.has(p) && fs.statSync(path.join(f.dir, p)).isFile())
  const outside = added.filter((p) => !p.startsWith(path.join('_eval', 'ep1', 'runs')) && p !== path.join('_eval', 'history.jsonl'))
  assert.deepEqual(outside, [])
  assert.ok(added.some((p) => p.endsWith('next-import.lua') && p.includes('runs')))
  assert.ok(!fs.existsSync(path.join(f.dir, 'next-import.lua')) && !fs.existsSync(path.join(f.evalDir, 'next-import.lua')))
})

test('a snapshot whose media changed exits 2 with the file, runs nothing and writes nothing', () => {
  const f = snapshotFixture()
  const media = path.join(f.dir, 'a.mp4')
  fs.writeFileSync(media, 'one')
  fs.writeFileSync(path.join(f.snap, 'manifest.json'), JSON.stringify({ files: [{ path: media, size: 99, mtimeMs: 1, hash: 'x', full: true }] }))
  let ran = false
  const r = runPipeline({ snapshotDir: f.snap, evalDir: f.evalDir, name: 'ep1', buildStepsFn: () => allSteps, exec: () => { ran = true; return { ok: true, output: '' } } })
  assert.equal(r.exit, 2)
  assert.ok(r.lines.some((l) => l.includes(media)))
  assert.equal(ran, false)
  assert.ok(!fs.existsSync(path.join(f.snap, 'runs')))
  assert.ok(!fs.existsSync(path.join(f.evalDir, 'history.jsonl')))
})

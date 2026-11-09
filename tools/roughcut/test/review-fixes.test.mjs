// Fixes from the Phase 3 review, each pinned by a test that failed first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beatKey } from '../qa.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'yt-review-'))

test('a footage beat counts as changed when its recording is replaced under the same name', () => {
  const dir = tmp()
  const media = join(dir, 'session.mp4')
  writeFileSync(media, 'first take')
  const b = { kind: 'clip', type: 'footage', src: 'A', speed: 1, b: { inSec: 2, durSec: 3 } }
  const cut = { media: { A: media } }
  const before = beatKey(b, cut, null)
  writeFileSync(media, 'a second, longer take')
  assert.notEqual(beatKey(b, cut, null), before, 'new size')
  const again = beatKey(b, cut, null)
  utimesSync(media, new Date(2020, 0, 1), new Date(2020, 0, 1))
  assert.notEqual(beatKey(b, cut, null), again, 'same size, new mtime')
})

import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from '../../core/lib/project.mjs'
import { validate } from '../../core/lib/validate.mjs'
import { isRecording } from '../../../hooks/lib/context.mjs'
import { clipStamp } from '../focus.mjs'
import { applyMoves } from '../verify.mjs'
import { readCut } from '../lib/cut.mjs'
import { lint, rawPlacer } from '../lib/lint.mjs'
import { timelineStarts } from '../lib/timeline.mjs'
import { judgeReport, parseReport } from '../lib/resolve-click.mjs'
import { checkHandoff } from '../build.mjs'
import { hookEndProblem } from '../build-timeline.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { config } = loadConfig(null)

test('the focus clip stamp changes when the recording is replaced under the same name', () => {
  const media = join(tmp(), 'session.mp4')
  writeFileSync(media, 'first')
  const a = clipStamp(media, 1, 2)
  writeFileSync(media, 'second, longer')
  assert.notEqual(clipStamp(media, 1, 2), a)
})

test('the Resolve script writes its report to a part file and renames it when done', () => {
  const lua = readFileSync(join(here, '..', 'resolve', 'yt_import.lua'), 'utf8')
  assert.match(lua, /io\.open\(spec\.report \.\. "\.part", "w"\)/)
  assert.match(lua, /os\.rename\(spec\.report \.\. "\.part", spec\.report\)/)
  const has = ['-v'].some(f => spawnSync('luajit', [f]).status === 0)
  if (has) assert.equal(spawnSync('luajit', ['-b', join(here, '..', 'resolve', 'yt_import.lua'), join(tmp(), 'x.bc')]).status, 0)
})

test('a report for another timeline than the one this build made is a failure', () => {
  const r = parseReport('timeline=Other video 2026-11-09 14:00\nitems=2\noffline=0\nmarkers=2 of 2\n')
  assert.deepEqual(judgeReport(r), [])
  assert.match(judgeReport(r, { expected: 'Sample rough cut 2026-11-09 14:02' }).join(), /Other video.*not.*Sample rough cut/)
})

test('the build only clicks for a hand-off that belongs to this video', () => {
  const out = '/m/yt/sample'
  assert.equal(checkHandoff({ fcpxml: '/m/yt/sample/cut.fcpxml', timelineName: 'T' }, { output: out, expected: 'T' }), null)
  assert.match(checkHandoff({ fcpxml: '/m/yt/other/cut.fcpxml', timelineName: 'T' }, { output: out, expected: 'T' }), /another video/)
  assert.match(checkHandoff({ fcpxml: '/m/yt/sample/cut.fcpxml', timelineName: 'U' }, { output: out, expected: 'T' }), /another timeline/)
  assert.match(checkHandoff(null, { output: out, expected: 'T' }), /no hand-off/)
})

test('a recording in any video counts, not only this one', () => {
  const base = tmp()
  mkdirSync(join(base, 'other', 'state'), { recursive: true })
  writeFileSync(join(base, 'other', 'state', 'recording.json'), '{}')
  assert.equal(isRecording({ paths: { outputBase: base, output: join(base, 'this') } }, '/v'), true)
  assert.equal(isRecording({ paths: { outputBase: tmp(), output: join(base, 'this') } }, '/v'), false)
})

const cutOf = beats => ({ media: { A: '/m/a.mp4' }, fps: 60, beats })

test('lint and readCut place beats on one clock: pad counts, a broken beat still takes its time', () => {
  const padded = cutOf([{ label: 'One', src: 'A', in: 10, dur: 6, pad: 3 }, { label: 'Two', src: 'A', in: 30, dur: 2 }])
  assert.equal(rawPlacer(padded, config)(1), 'beat 2 "Two" at 0:09.0 (source A 0:30)')
  assert.equal(timelineStarts(readCut(padded)).at(1).start, 9)
  const broken = cutOf([{ label: 'One', src: 'A', in: 0, dur: 3 }, { label: 'Bad', src: 'Q', in: 0, dur: 3 }, { label: 'Three', src: 'A', in: 0, dur: 4 }, { label: 'Four', src: 'Q', in: 0, dur: 1 }])
  const all = lint(broken, { config }).problems.join('\n')
  assert.match(all, /beat 2 "Bad" at 0:03\.0/)
  assert.match(all, /beat 4 "Four" at 0:10\.0/)
})

test('dur and out together are named, in lint and in readCut', () => {
  const both = cutOf([{ label: 'Both', src: 'A', in: 0, dur: 2, out: '0:05' }])
  assert.match(lint(both, { config }).problems.join('\n'), /beat 1 "Both" at 0:00\.0: dur and out are both set; keep one/)
  assert.throws(() => readCut(both), /dur and out are both set/)
})

test('the hook audio check needs a beat marked hookEnd, which the schema accepts', () => {
  const cut = cutOf([{ label: 'Hook', src: 'A', in: 0, dur: 2, hookEnd: true }])
  assert.deepEqual(validate('cut', cut), [])
  assert.equal(hookEndProblem(cut, true), null)
  assert.match(hookEndProblem(cutOf([{ label: 'Hook', src: 'A', in: 0, dur: 2 }]), true), /hookEnd/)
  assert.equal(hookEndProblem(cutOf([{ label: 'Hook', src: 'A', in: 0, dur: 2 }]), false), null)
})

test('verify --write moves out with in, and works on a fresh read of the file', () => {
  const raw = { beats: [{ label: 'a', src: 'A', in: '1:00', out: '1:05', note: 'edited meanwhile' }, { label: 'b', src: 'A', in: 10, dur: 2 }] }
  const moved = applyMoves(raw, [{ beat: 1, status: 'moved', suggestInSec: 62 }, { beat: 2, status: 'moved', suggestInSec: 15 }])
  assert.deepEqual([moved.beats[0].in, moved.beats[0].out, moved.beats[0].note], ['1:02', '1:07', 'edited meanwhile'])
  assert.deepEqual([moved.beats[1].in, moved.beats[1].dur], ['0:15', 2])
})

test('a scene name cannot hold a path separator', () => {
  assert.notDeepEqual(validate('cut', cutOf([{ scene: '../x', label: 'a', src: 'A', in: 0, dur: 1 }])), [])
  assert.deepEqual(validate('cut', cutOf([{ scene: 'S02 intro', label: 'a', src: 'A', in: 0, dur: 1 }])), [])
})

test('the build refuses to click when the installed script reads another hand-off file', () => {
  const h = { fcpxml: '/m/yt/sample/cut.fcpxml', timelineName: 'T' }
  assert.equal(checkHandoff(h, { output: '/m/yt/sample', expected: 'T', installed: '/m/yt/next-import.lua', handoffFile: '/m/yt/next-import.lua' }), null)
  assert.match(checkHandoff(h, { output: '/m/yt/sample', expected: 'T', installed: '/x/next-import.lua', handoffFile: '/m/yt/next-import.lua' }), /yt cut install-resolve/)
  assert.equal(checkHandoff(h, { output: '/m/yt/sample', expected: 'T', installed: null, handoffFile: '/m/yt/next-import.lua' }), null, 'unknown install: no refusal')
})

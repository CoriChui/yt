import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from '../../core/lib/project.mjs'
import { buildSteps, detailLines, finalLine, readHandoff, runBuild, summaryLine, summaryText, tail } from '../build.mjs'
import { verifyDir } from '../verify.mjs'
import { judgeReport, manualSteps, parseReport, runResolve } from '../lib/resolve-click.mjs'

const { config } = loadConfig(null)
const yt = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
const names = steps => steps.map(s => s.name)
const args = (steps, n) => steps.find(s => s.name === n).argv.slice(1)
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-build-'))

test('a round runs every check in the spec order, honesty after verify so it has the OCR text', () => {
  const steps = buildSteps('/v/cut.json', { config, root: '/v' })
  assert.deepEqual(names(steps), ['lint', 'focus', 'story', 'coverage', 'verify', 'honesty', 'retime-check', 'captions', 'picture', 'times', 'timeline', 'preview', 'wordframes', 'qa'])
  assert.deepEqual(args(steps, 'timeline'), ['cut', 'timeline', '/v/cut.json', '--focus', '--no-captions'])
  assert.deepEqual(args(steps, 'preview'), ['cut', 'preview', '/v/cut.json', '--focus', '--for-review'])
  assert.deepEqual(args(steps, 'qa'), ['cut', 'qa', '/v/cut.json', '--changed', '--gate'])
})

test('with no verify report yet, verify runs before story, which reads the text it found on screen', () => {
  const root = tmp()
  const c = { ...config, paths: { ...config.paths, output: path.join(root, 'out') } }
  const cutFile = path.join(root, 'cut.json')
  fs.writeFileSync(cutFile, '{}')
  const first = () => names(buildSteps(cutFile, { config: c, root })).slice(0, 5)
  assert.deepEqual(first(), ['lint', 'focus', 'verify', 'story', 'coverage'])
  const dir = verifyDir(c, cutFile)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'report.json'), '[]')
  assert.deepEqual(first(), ['lint', 'focus', 'story', 'coverage', 'verify'])
})

test('options: finals, a full gate, no verify, and the Resolve import last', () => {
  const steps = buildSteps('/v/cut.json', { config, root: '/v', final: true, all: true, verify: false, resolve: true })
  assert.deepEqual(names(steps), ['lint', 'focus', 'story', 'coverage', 'honesty', 'retime-check', 'captions', 'picture', 'times', 'timeline', 'preview', 'wordframes', 'qa', 'resolve'])
  assert.ok(args(steps, 'focus').includes('--final'))
  assert.ok(!args(steps, 'qa').includes('--changed'))
  assert.ok(args(steps, 'qa').includes('--final'), 'the final scan runs in a final build')
  assert.ok(args(steps, 'qa').includes('--full-scan'), 'a full gate reads every beat')
  assert.ok(!args(buildSteps('/v/cut.json', { config, root: '/v', final: true }), 'qa').includes('--full-scan'))
  assert.ok(!args(buildSteps('/v/cut.json', { config, root: '/v', all: true }), 'qa').includes('--full-scan'))
  assert.ok(!args(buildSteps('/v/cut.json', { config, root: '/v' }), 'qa').includes('--final'))
  assert.equal(steps.at(-1).resolve, true)
})

test('a video with a captions script rebuilds its captions right before the timeline', () => {
  const steps = buildSteps('/v/cut.json', { config: { ...config, captions: { ...config.captions, script: 'subs.mjs' } }, root: '/v' })
  assert.deepEqual(names(steps).slice(5, 9), ['honesty', 'retime-check', 'captions', 'picture'])
  assert.deepEqual(steps.find(s => s.name === 'captions').argv, ['/v/subs.mjs', '/v/cut.json'])
})

test('by default the captions step is yt audio captions, run on the cut list', () => {
  assert.equal(config.captions.script, 'yt audio captions')
  assert.deepEqual(args(buildSteps('/v/cut.json', { config, root: '/v' }), 'captions'), ['audio', 'captions', '/v/cut.json'])
  const none = buildSteps('/v/cut.json', { config: { ...config, captions: { ...config.captions, script: null } }, root: '/v' })
  assert.ok(!names(none).includes('captions'))
})

// owner 2026-11-23 (gta6): "remove them from the timeline"; the srt is still made, for the YouTube upload
test('captions.overlay false keeps the captions step but builds the timeline with no caption track', () => {
  const off = buildSteps('/v/cut.json', { config: { ...config, captions: { ...config.captions, overlay: false } }, root: '/v' })
  assert.ok(names(off).includes('captions'))
  assert.ok(args(off, 'timeline').includes('--no-captions'))
  // owner, 2026-12-16: captions go up separately in YouTube Studio, so a long video burns none in by default
  assert.ok(args(buildSteps('/v/cut.json', { config: { ...config, captions: { ...config.captions, overlay: undefined } }, root: '/v' }), 'timeline').includes('--no-captions'))
  assert.ok(!args(buildSteps('/v/cut.json', { config: { ...config, captions: { ...config.captions, overlay: true } }, root: '/v' }), 'timeline').includes('--no-captions'))
  assert.ok(!args(buildSteps('/v/cut.json', { config: { ...config, short: { name: 's' }, captions: { ...config.captions, overlay: undefined } }, root: '/v' }), 'timeline').includes('--no-captions'))
})

// a draft burns no caption overlay (15 min on a final timeline); the final and a Short still draw it
test('a draft builds the timeline with no caption overlay, unless captions.draft asks or it is a Short or a final', () => {
  const draft = (cfg, o = {}) => args(buildSteps('/v/cut.json', { config: cfg, root: '/v', draft: true, ...o }), 'timeline')
  const on = { ...config, captions: { ...config.captions, overlay: true } }
  assert.ok(draft(on).includes('--no-captions'))
  assert.ok(!draft({ ...on, captions: { ...on.captions, draft: true } }).includes('--no-captions'))
  assert.ok(!draft({ ...config, short: true }).includes('--no-captions'))
  assert.ok(!args(buildSteps('/v/cut.json', { config: on, root: '/v', final: true }), 'timeline').includes('--no-captions'))
})

test('the voice-to-picture check runs after the captions and before the timeline, whatever the voice (it decides itself)', () => {
  const steps = buildSteps('/v/cut.json', { config, root: '/v' })
  assert.deepEqual(names(steps).slice(5, 11), ['honesty', 'retime-check', 'captions', 'picture', 'times', 'timeline'])
  assert.deepEqual(args(steps, 'picture'), ['audio', 'picture', '/v/cut.json'])
})

test('the word hand-off for the scenes (yt audio times) runs right after the picture check, on the same voice', () => {
  const steps = buildSteps('/v/cut.json', { config, root: '/v' })
  assert.equal(names(steps)[names(steps).indexOf('picture') + 1], 'times')
  assert.deepEqual(args(steps, 'times'), ['audio', 'times', '/v/cut.json'])
})

test('stops at the first failing step, shows its last lines, and logs the times', async () => {
  const dir = tmp()
  const printed = []
  let clock = 0
  const ran = []
  const run = async step => {
    ran.push(step.name)
    clock += 1500
    return step.name === 'coverage' ? { ok: false, output: 'line 1\nD2 maps to no beat\n' } : { ok: true, output: `${step.name} done\n` }
  }
  const res = await runBuild(buildSteps('/v/cut.json', { config, root: '/v' }), { run, logDir: dir, label: 'cut', now: () => clock, print: l => printed.push(l) })
  assert.equal(res.ok, false)
  assert.deepEqual(ran, ['lint', 'focus', 'story', 'coverage'])
  assert.ok(printed.some(l => l.includes('FAILED') && l.startsWith('  coverage')))
  assert.ok(printed.some(l => l.includes('D2 maps to no beat')))
  const log = fs.readFileSync(path.join(dir, 'timings.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.deepEqual(log[0].steps.map(s => [s.name, s.ok, s.sec]), [['lint', true, 1.5], ['focus', true, 1.5], ['story', true, 1.5], ['coverage', false, 1.5]])
})

test('summary lines read in seconds under a minute and minutes above', () => {
  assert.match(summaryLine({ name: 'qa', ok: true, sec: 125 }), /qa +ok +2 min 05 s/)
  assert.deepEqual(tail('a\n\nb\nc\n', 2), ['b', 'c'])
})

const report = 'project=sample\ntimeline=Sample rough cut 2026-11-09 13:24\nframes=300\nitems=3\noffline=0\nmarkers=3 of 3\naudio_tracks=2\nhook_check=SKIP\n'

test('the Resolve report is read and judged: offline clips, missing markers and errors fail', () => {
  const r = parseReport(report)
  assert.deepEqual([r.timeline, r.items, r.offline, r.markersAdded, r.markersOf], ['Sample rough cut 2026-11-09 13:24', 3, 0, 3, 3])
  assert.deepEqual(judgeReport(r), [])
  assert.match(judgeReport(parseReport(report.replace('offline=0', 'offline=1'))).join(), /offline/)
  assert.match(judgeReport(parseReport(report.replace('markers=3 of 3', 'markers=2 of 3'))).join(), /markers/)
  assert.match(judgeReport(parseReport('error=Resolve could not import /x.fcpxml\n')).join(), /could not import/)
  assert.match(judgeReport(parseReport(report.replace('hook_check=SKIP', 'hook_check=FAIL'))).join(), /hook/)
})

test('the manual steps name the FCPXML, the project and the marker script, and say Resolve has nothing yet', () => {
  const text = manualSteps({ fcpxml: '/m/cut.fcpxml', project: 'sample', scriptName: 'yt_import', why: 'no Accessibility permission' }).join('\n')
  assert.match(text, /Resolve does not have the new timeline yet/)
  assert.match(text, /no Accessibility permission/)
  assert.match(text, /\/m\/cut\.fcpxml/)
  assert.match(text, /File > Import > Timeline/)
  assert.match(text, /Workspace > Scripts > yt_import/)
})

function fakes(over = {}) {
  let mtime = 1
  const d = {
    running: () => true,
    accessible: () => true,
    click: () => { mtime = 2; return { exitCode: 0 } },
    sleep: async () => {},
    now: (() => { let t = 0; return () => (t += 2000) })(),
    reportMtime: () => mtime,
    readReport: () => report,
    ...over,
  }
  return d
}
const spec = { fcpxml: '/m/cut.fcpxml', project: 'sample', scriptName: 'yt_import', waitSec: 10 }

test('a click that writes a good report brings the timeline back', async () => {
  const r = await runResolve(spec, fakes())
  assert.equal(r.ok, true)
  assert.equal(r.timeline, 'Sample rough cut 2026-11-09 13:24')
})

test('Resolve closed, no Accessibility permission, or no report in time each give the manual steps', async () => {
  for (const [over, why] of [[{ running: () => false }, /not running/], [{ accessible: () => false }, /Accessibility/], [{ click: () => ({ exitCode: null }) }, /playback/]]) {
    const r = await runResolve(spec, fakes(over))
    assert.equal(r.ok, false)
    assert.match(r.output, why)
    assert.match(r.output, /Resolve does not have the new timeline yet/)
  }
})

test('a Scripts menu without the import script says to install it, not that the wait ran out', async () => {
  const r = await runResolve(spec, fakes({ click: () => ({ exitCode: 1 }) }))
  assert.equal(r.ok, false)
  assert.match(r.output, /Workspace > Scripts has no yt_import/)
  assert.match(r.output, /yt cut install-resolve/)
  assert.doesNotMatch(r.output, /within 10 s/)
})

test('a report with an offline clip fails and still gives the manual steps', async () => {
  const r = await runResolve(spec, fakes({ readReport: () => report.replace('offline=0', 'offline=1') }))
  assert.equal(r.ok, false)
  assert.match(r.output, /offline/)
})

test('the last line always names the timeline and says whether Resolve has it', () => {
  assert.match(finalLine({ timelineName: 'Cut 1', project: 'sample' }, { resolve: true, ok: true }), /Timeline "Cut 1" is in Resolve, project "sample"/)
  assert.match(finalLine({ timelineName: 'Cut 1', project: 'sample' }, { resolve: true, ok: false }), /"Cut 1" is built, but Resolve does not have it yet/)
  assert.match(finalLine({ timelineName: 'Cut 1', project: 'sample' }, { resolve: false, ok: true }), /Resolve was not touched/)
  assert.match(finalLine(null, { resolve: false, ok: false }), /No new timeline/)
})

test('the hand-off file gives the timeline name, the FCPXML and the report path', () => {
  const f = path.join(tmp(), 'next-import.lua')
  fs.writeFileSync(f, 'return {\n  fcpxml = "/m/cut.fcpxml",\n  timelineName = "Cut \\"one\\" 2026",\n  project = "sample",\n  report = "/m/resolve-report.txt",\n}\n')
  assert.deepEqual(readHandoff(f), { fcpxml: '/m/cut.fcpxml', timelineName: 'Cut "one" 2026', project: 'sample', report: '/m/resolve-report.txt', cutHash: null })
  assert.equal(readHandoff(path.join(tmp(), 'none.lua')), null)
})

test('yt build refuses while OBS records', () => {
  const dir = tmp()
  const out = path.join(dir, 'Movies', 'b')
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'b', title: 'B', pitch: { id: 'p' }, paths: { outputBase: path.join(dir, 'Movies') } }))
  fs.writeFileSync(path.join(dir, 'cut.json'), JSON.stringify({ media: {}, beats: [{ label: 'a', placeholder: 1 }] }))
  fs.mkdirSync(path.join(out, 'state'), { recursive: true })
  fs.writeFileSync(path.join(out, 'state', 'recording.json'), '{}')
  const r = spawnSync(process.execPath, [yt, 'build'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /recording/)
})

test('yt build --final refuses a cut whose storyboard the owner has not approved', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-build-final-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'b', title: 'B', pitch: { id: 'p' }, paths: { output: path.join(dir, 'out') } }))
  fs.writeFileSync(path.join(dir, 'cut.json'), JSON.stringify({ media: {}, beats: [{ label: 'a', placeholder: 1 }] }))
  const r = spawnSync(process.execPath, [yt, 'build', '--final'], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /storyboard is not approved/)
})

test('a step that writes sub-timings to its side file has them kept in timings.jsonl', async () => {
  const dir = tmp()
  const run = async step => {
    if (step.name === 'focus') fs.writeFileSync(step.stats, JSON.stringify({ motion: { shots: [{ name: 'a', sec: 3, cached: false, why: ['props'] }] } }))
    return { ok: true, output: 'done\n' }
  }
  await runBuild([{ name: 'lint', argv: [] }, { name: 'focus', argv: [] }], { run, logDir: dir, label: 'cut', print: () => {} })
  const row = JSON.parse(fs.readFileSync(path.join(dir, 'timings.jsonl'), 'utf8').trim())
  assert.equal(row.kind, 'build')
  assert.equal(row.steps.find(s => s.name === 'focus').detail.motion.shots[0].name, 'a')
  assert.equal(row.steps.find(s => s.name === 'lint').detail, undefined)
})

test('the build prints where the time went and saves the same text as <cut>-summary.log', async () => {
  const dir = tmp()
  const printed = []
  const run = async step => {
    if (step.name === 'focus') fs.writeFileSync(step.stats, JSON.stringify({ motion: { profile: 'draft', sec: 9, shots: [{ name: 'a', sec: 5, cached: false }, { name: 'b', sec: 0, cached: true }, { name: 'c', sec: 3, cached: false }] } }))
    if (step.name === 'qa') fs.writeFileSync(step.stats, JSON.stringify({ qa: { errors: 0, warnings: 4, mode: 'changed', phases: { pixels: 12.34, ocr: 5 } } }))
    return { ok: true, output: 'done\n' }
  }
  await runBuild([{ name: 'focus', argv: [] }, { name: 'qa', argv: [] }], { run, logDir: dir, label: 'cut', print: l => printed.push(l) })
  const text = printed.join('\n')
  assert.match(text, /total\s+ok[\s\S]*focus: motion renders 9\.0 s \(draft\), 2 rendered, 1 cached; slowest a 5\.0 s, c 3\.0 s/)
  assert.match(text, /qa: pixels 12\.3 s, ocr 5\.0 s/)
  const saved = fs.readFileSync(path.join(dir, 'cut-summary.log'), 'utf8')
  assert.match(saved, /motion renders 9\.0 s/)
  assert.match(saved, /total\s+ok/)
})

test('detailLines: the story step reports its warning count', () => {
  assert.deepEqual(detailLines({ name: 'story', detail: { story: { errors: 0, warnings: 3 } } }), ['story: 0 errors, 3 warnings'])
})

test('detailLines: a step without detail has none, and a qa step without phases shows its counts', () => {
  assert.deepEqual(detailLines({ name: 'story', ok: true, sec: 1 }), [])
  assert.deepEqual(detailLines({ name: 'qa', detail: { qa: { errors: 0, warnings: 4, mode: 'changed' } } }), ['qa: 0 errors, 4 warnings (changed)'])
  assert.deepEqual(detailLines({ name: 'qa', detail: { qa: { errors: 0, warnings: 0, mode: 'gate', waivedErrors: ['waived error: x'] } } }), ['qa: 0 errors, 0 warnings (gate)', 'qa: waived error: x'])
  assert.match(summaryText([{ name: 'story', ok: true, sec: 1 }], 1, true), /story +ok +1\.0 s\n +total +ok +1\.0 s/)
})

test('detailLines: the timeline step shows its clip sound time, rendered and cached', () => {
  assert.deepEqual(detailLines({ name: 'timeline', detail: { clipSound: { beats: 3, rendered: 2, cached: 1, sec: 0.43 } } }), ['timeline: clip sound 0.4 s, 2 rendered, 1 cached'])
  assert.deepEqual(detailLines({ name: 'timeline', detail: { clipSound: { beats: 0, rendered: 0, cached: 0, sec: 0 } } }), [])
})

test('the master preset result: a reminder line only when Resolve did not apply it', async () => {
  const { masterPresetNote } = await import('../lib/resolve-click.mjs')
  assert.equal(parseReport(report + 'master_preset=applied\nmaster_preset_name=yt master\n').masterPreset, 'applied')
  for (const s of ['applied', 'off']) assert.equal(masterPresetNote(parseReport(`${report}master_preset=${s}\nmaster_preset_name=yt master\n`)), null)
  assert.equal(masterPresetNote(parseReport(report)), null, 'an older import script reports nothing')
  for (const s of ['refused', 'missing']) {
    const note = masterPresetNote(parseReport(`${report}master_preset=${s}\nmaster_preset_name=yt master\n`))
    assert.match(note, /"yt master"/)
    assert.match(note, /by hand/)
    assert.match(note, /check-the-final-mix\.md/)
    assert.equal(note.split('\n').length, 1)
  }
  const r = await runResolve(spec, fakes({ readReport: () => `${report}master_preset=missing\nmaster_preset_name=yt master\n` }))
  assert.equal(r.ok, true)
  assert.match(r.output.split('\n').at(-1), /"yt master"/)
})

test('a good step that returns notes has each printed in full under its row (the master preset reminder)', async () => {
  const dir = tmp()
  const printed = []
  const long = `Master preset: "yt master" was not applied to the new timeline (${'x'.repeat(80)}); apply it by hand`
  const run = async step => (step.name === 'resolve' ? { ok: true, output: `timeline=T\n${long}\n`, notes: [long] } : { ok: true, output: 'done\n' })
  await runBuild([{ name: 'lint', argv: [] }, { name: 'resolve', resolve: true }], { run, logDir: dir, label: 'cut', print: l => printed.push(l) })
  assert.ok(printed.includes(`    ${long}`), printed.join('\n'))
  const r = await runResolve(spec, fakes({ readReport: () => `${report}master_preset=refused\nmaster_preset_name=yt master\n` }))
  assert.deepEqual(r.notes, [r.output.split('\n').at(-1)])
  assert.deepEqual((await runResolve(spec, fakes())).notes, [])
})

test('the report size is judged against the build: a wrong size fails, no size line is fine', () => {
  const r = parseReport('timeline=T\nitems=1\noffline=0\nmarkers=2 of 2\nwidth=3840\nheight=2160\n')
  assert.equal(r.width, 3840)
  assert.equal(r.height, 2160)
  assert.match(judgeReport(r, { expected: 'T', size: { width: 1080, height: 1920 } }).join(), /Resolve made the timeline 3840x2160, not 1080x1920/)
  assert.deepEqual(judgeReport(parseReport('timeline=T\nitems=1\noffline=0\nmarkers=2 of 2\nwidth=1080\nheight=1920\n'), { expected: 'T', size: { width: 1080, height: 1920 } }), [])
  assert.deepEqual(judgeReport(parseReport('timeline=T\nitems=1\noffline=0\nmarkers=2 of 2\n'), { expected: 'T', size: { width: 1080, height: 1920 } }), [])
})

test('runResolve passes the build size to the judge', async () => {
  let mtime = 0
  const deps = { running: () => true, accessible: () => true, click: () => { mtime = 1; return { exitCode: null } }, sleep: async () => {}, now: () => 0, reportMtime: () => mtime,
    readReport: () => 'timeline=T\nitems=1\noffline=0\nmarkers=0 of 0\nwidth=3840\nheight=2160\n' }
  const r = await runResolve({ fcpxml: '/x.fcpxml', project: 'p', scriptName: 'yt_import', waitSec: 1, expected: 'T', size: { width: 1080, height: 1920 } }, deps)
  assert.equal(r.ok, false)
  assert.match(r.output, /3840x2160, not 1080x1920/)
})

test('runResolve marks a click that got no report in time as timed out', async () => {
  let t = 0
  const deps = { running: () => true, accessible: () => true, click: () => ({ exitCode: null }), sleep: async () => { t += 2000 }, now: () => t, reportMtime: () => 0, readReport: () => '' }
  const r = await runResolve({ fcpxml: '/x.fcpxml', project: 'p', scriptName: 'yt_import', waitSec: 1, expected: 'T' }, deps)
  assert.equal(r.ok, false)
  assert.equal(r.timedOut, true)
  assert.match(r.output, /the import timed out: no report from the import script within 1 s\. Resolve is probably playing back or has a dialog open: stop playback/)
})

test('focus renders come before every check that only reads the cut, so a check stop leaves them made (portrait or not)', () => {
  const names = (c, o = {}) => buildSteps('/v/cut.json', { config: c, root: '/v', ...o }).map((s) => s.name)
  const tall = { ...config, timeline: { ...config.timeline, width: 1080, height: 1920 } }
  for (const [c, o] of [[config, {}], [config, { draft: true }], [config, { final: true }], [tall, {}]]) {
    const n = names(c, o)
    for (const check of ['story', 'coverage', 'honesty']) assert.ok(n.indexOf('focus') < n.indexOf(check), `focus before ${check}`)
    assert.ok(n.indexOf('focus') < n.indexOf('verify'))
  }
  assert.deepEqual([...names(tall)].sort(), [...names(config)].sort())
})

test('a Short with a Short shot renders that scene once, before the timeline and preview, in the build\'s profile', () => {
  const root = tmp()
  fs.mkdirSync(path.join(root, 'shorts', 'a'), { recursive: true })
  const cutFile = path.join(root, 'shorts', 'a', 'cut.json')
  const list = path.join(root, 'shorts', 'a', 'motion.json')
  fs.writeFileSync(cutFile, '{}')
  fs.writeFileSync(list, JSON.stringify({ cut: 'cut.json', shots: [{ name: 'short', composition: 'Short', props: {} }] }))
  const tall = { ...config, short: { name: 'a' }, timeline: { ...config.timeline, width: 1080, height: 1920 } }
  const steps = buildSteps(cutFile, { config: tall, root })
  const n = names(steps)
  assert.ok(n.indexOf('times') < n.indexOf('short-render') && n.indexOf('short-render') < n.indexOf('timeline'))
  assert.deepEqual(args(steps, 'short-render'), ['motion', 'render', list, '--only', 'short'])
  assert.deepEqual(args(buildSteps(cutFile, { config: tall, root, final: true }), 'short-render'), ['motion', 'render', list, '--only', 'short', '--final'])
  // no Short shot, or a long cut: no step
  fs.writeFileSync(list, JSON.stringify({ cut: 'cut.json', shots: [] }))
  assert.ok(!names(buildSteps(cutFile, { config: tall, root })).includes('short-render'))
  assert.ok(!names(buildSteps('/v/cut.json', { config, root: '/v' })).includes('short-render'))
})

test('Resolve closed: the build launches it, waits for the menu, then clicks', async () => {
  const calls = []
  let up = false
  const r = await runResolve({ ...spec, launchWaitSec: 30 }, fakes({
    running: () => up,
    launch: () => { calls.push('launch'); up = true },
    menuReady: () => { calls.push('menu'); return calls.filter((c) => c === 'menu').length >= 3 },
  }))
  assert.equal(r.ok, true)
  assert.equal(calls[0], 'launch')
  assert.equal(calls.filter((c) => c === 'menu').length, 3)
})

test('Resolve that never gets a menu in the bounded wait gives the manual steps', async () => {
  const r = await runResolve({ ...spec, launchWaitSec: 6 }, fakes({ running: () => false, launch: () => {}, menuReady: () => false }))
  assert.equal(r.ok, false)
  assert.match(r.output, /did not open its menu within 6 s/)
  assert.match(r.output, /Resolve does not have the new timeline yet/)
})

test('Resolve closed and no Accessibility: it is not launched', async () => {
  let launched = false
  const r = await runResolve(spec, fakes({ running: () => false, accessible: () => false, launch: () => { launched = true }, menuReady: () => true }))
  assert.equal(launched, false)
  assert.match(r.output, /Accessibility/)
})

test('playback is stopped before the click', async () => {
  const calls = []
  const r = await runResolve(spec, fakes({ stopPlayback: () => calls.push('stop'), click: () => { calls.push('click'); return { exitCode: 0 } }, reportMtime: () => (calls.includes('click') ? 2 : 1) }))
  assert.equal(r.ok, true)
  assert.deepEqual(calls.slice(0, 2), ['stop', 'click'])
})

test('a draft round passes --draft to honesty, timeline and qa, and runs every other step as usual', () => {
  const steps = buildSteps('/v/cut.json', { config, root: '/v', draft: true, resolve: true, qa: true })
  assert.deepEqual(names(steps), ['lint', 'focus', 'story', 'coverage', 'verify', 'honesty', 'retime-check', 'captions', 'picture', 'times', 'timeline', 'preview', 'qa', 'resolve'])
  assert.ok(!names(steps).includes('wordframes'), 'a draft skips the word-frame judge')
  assert.ok(names(buildSteps('/v/cut.json', { config, root: '/v', draft: true, wordframes: true })).includes('wordframes'), '--wordframes turns it on')
  assert.ok(names(buildSteps('/v/cut.json', { config: { ...config, wordframes: { draft: true } }, root: '/v', draft: true })).includes('wordframes'), 'config wordframes.draft turns it on')
  assert.deepEqual(args(steps, 'honesty'), ['cut', 'honesty', '/v/cut.json', '--draft'])
  assert.deepEqual(args(steps, 'timeline'), ['cut', 'timeline', '/v/cut.json', '--focus', '--no-captions', '--draft'])
  assert.deepEqual(args(steps, 'qa'), ['cut', 'qa', '/v/cut.json', '--changed', '--gate', '--draft'])
  const plain = buildSteps('/v/cut.json', { config, root: '/v' })
  for (const n of ['honesty', 'timeline', 'qa']) assert.ok(!args(plain, n).includes('--draft'))
})

test('a draft and a final in one run are refused', () => {
  assert.throws(() => buildSteps('/v/cut.json', { config, root: '/v', draft: true, final: true }), /use --draft or --final, not both/)
})

test('the last line of a draft round says the timeline is a draft and cannot ship', () => {
  assert.match(finalLine({ timelineName: 'Cut draft 1', project: 'sample' }, { resolve: true, ok: true, draft: true }), /draft timeline "Cut draft 1" is in Resolve.*never counts as final/i)
})

test('a renamed import (Resolve already had the name) is judged against the name it was built with', () => {
  const r = parseReport('project=sample\ntimeline=Cut 2026-11-23 14:05:37\nrenamed_from=Cut 2026-11-23 14:05\nitems=2\noffline=0\nmarkers=2 of 2\n')
  assert.equal(r.renamedFrom, 'Cut 2026-11-23 14:05')
  assert.deepEqual(judgeReport(r, { expected: 'Cut 2026-11-23 14:05' }), [])
  assert.match(judgeReport(r, { expected: 'Other 2026-11-23 14:05' }).join(), /another build took the import/)
})

test('a renamed import says the new name in a note and in the last line', async () => {
  const renamed = report.replace(/timeline=.*/, 'timeline=Sample rough cut 2026-11-09 13:24:05\nrenamed_from=Sample rough cut 2026-11-09 13:24')
  const r = await runResolve({ ...spec, expected: 'Sample rough cut 2026-11-09 13:24' }, fakes({ readReport: () => renamed }))
  assert.equal(r.ok, true, r.output)
  assert.equal(r.timeline, 'Sample rough cut 2026-11-09 13:24:05')
  assert.ok(r.notes.some(n => /already had "Sample rough cut 2026-11-09 13:24", so this import is "Sample rough cut 2026-11-09 13:24:05"/.test(n)), r.notes.join('\n'))
  assert.match(finalLine({ timelineName: 'Sample rough cut 2026-11-09 13:24', project: 'sample' }, { resolve: true, ok: true, imported: r.timeline }), /"Sample rough cut 2026-11-09 13:24:05" is in Resolve/)
})

test('an open dialog in Resolve refuses the import before any click, and says nothing is queued', async () => {
  let clicked = false
  const r = await runResolve(spec, fakes({ dialogOpen: () => true, click: () => { clicked = true; return { exitCode: 0 } } }))
  assert.equal(r.ok, false)
  assert.equal(clicked, false)
  assert.match(r.output, /a dialog is open in Resolve/)
  assert.match(r.output, /nothing was clicked, so no import is queued/)
})

test('a click that got no report in time is stopped, so it cannot fire later', async () => {
  let killed = 0
  const r = await runResolve(spec, fakes({ reportMtime: () => 1, click: () => ({ exitCode: null }), stopClick: () => { killed++ } }))
  assert.equal(r.timedOut, true)
  assert.ok(killed >= 1)
})

test('--skip leaves the named steps out, and refuses the timeline and names it does not know', () => {
  const all = buildSteps('/v/cut.json', { config, root: '/v', final: true }).map(s => s.name)
  const names = buildSteps('/v/cut.json', { config, root: '/v', final: true, skip: 'honesty,qa' }).map(s => s.name)
  assert.deepEqual(all.filter(n => !['honesty', 'qa'].includes(n)), names)
  assert.ok(all.includes('honesty') && all.includes('qa') && !names.includes('qa'))
  assert.deepEqual(buildSteps('/v/cut.json', { config, root: '/v', final: true, skip: ['preview', 'wordframes'] }).map(s => s.name).filter(n => ['preview', 'wordframes'].includes(n)), [])
  assert.throws(() => buildSteps('/v/cut.json', { config, root: '/v', skip: 'timeline' }), /timeline cannot be skipped/)
  assert.throws(() => buildSteps('/v/cut.json', { config, root: '/v', skip: ['nope'] }), /nope cannot be skipped/)
})

test('--skip without --why is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skip-why-'))
  fs.writeFileSync(path.join(dir, 'video.json'), '{}')
  const env = { ...process.env }
  delete env.YT_WHY
  const r = spawnSync(process.execPath, [path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'build.mjs'), '--skip', 'qa'], { cwd: dir, encoding: 'utf8', env })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /--skip needs --why/)
})

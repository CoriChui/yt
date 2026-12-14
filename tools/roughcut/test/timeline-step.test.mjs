import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig, expandHome } from '../../core/lib/project.mjs'
import { readCut } from '../lib/cut.mjs'
import { buildFcpxml } from '../lib/fcpxml.mjs'
import { beatMarkers, importFile } from '../lib/resolve.mjs'
import { timelineStarts } from '../lib/timeline.mjs'
import { ensureDtd, validateFcpxml } from '../lib/fcpxml-validate.mjs'
import { captionArgs, captionKey } from '../lib/captions.mjs'
import { slateArgs } from '../lib/slate.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const yt = join(here, '..', '..', 'yt', 'yt.mjs')
const { config } = loadConfig(null)
const dtd = expandHome(config.fcpxml.dtd.file)
const tmp = () => mkdtempSync(join(tmpdir(), 'yt-tl-'))
const has = bin => ['--version', '-version', '-v'].some(f => spawnSync(bin, [f]).status === 0)
const canValidate = existsSync(dtd) && has('xmllint')

const probe = { width: 3840, height: 2160, fps: 60, durationSec: 10, audioChannels: 2, audioRate: 48000 }
function sampleXml(firstIsGap) {
  const beats = [{ label: 'Clip', src: 'A', in: 1, dur: 2, mute: true }, { label: 'Gap', placeholder: 1 }]
  const cut = readCut({ name: 'Try', media: { A: '/m/a.mp4' }, beats: firstIsGap ? beats.reverse() : beats })
  return buildFcpxml(cut, { A: probe }, { file: '/m/caps.mov', sec: 3, width: 1920, height: 1080, fps: 30 }).xml
}

test('the FCPXML validates against the pinned DTD, with the captions over the first clip or gap', { skip: !canValidate && 'no DTD or xmllint (run ./install)' }, () => {
  for (const gap of [false, true]) {
    const f = join(tmp(), 'a.fcpxml')
    writeFileSync(f, sampleXml(gap))
    const r = validateFcpxml(f, { dtd })
    assert.deepEqual(r.errors, [], gap ? 'gap first' : 'clip first')
  }
})

test('a broken FCPXML fails validation and says where', { skip: !canValidate && 'no DTD or xmllint (run ./install)' }, () => {
  const f = join(tmp(), 'bad.fcpxml')
  writeFileSync(f, sampleXml(false).replace('<sequence', '<sequenze').replace('</sequence>', '</sequenze>'))
  const r = validateFcpxml(f, { dtd })
  assert.equal(r.ok, false)
  assert.match(r.errors.join('\n'), /bad\.fcpxml:\d+/)
})

test('ensureDtd downloads once and checks the checksum', async () => {
  const body = Buffer.from('<!-- dtd -->\n')
  const sha256 = createHash('sha256').update(body).digest('hex')
  const file = join(tmp(), 'x.dtd')
  let calls = 0
  const fetchBytes = async () => { calls++; return body }
  assert.equal((await ensureDtd({ file, url: 'u', sha256 }, { fetchBytes })).fetched, true)
  assert.equal((await ensureDtd({ file, url: 'u', sha256 }, { fetchBytes })).fetched, false)
  assert.equal(calls, 1)
  await assert.rejects(ensureDtd({ file: join(tmp(), 'y.dtd'), url: 'u', sha256: 'f'.repeat(64) }, { fetchBytes }), /checksum/)
})

test('timeline starts match the Resolve markers frame for frame', () => {
  const cut = readCut({ media: { A: '/m/a.mp4' }, beats: [{ label: 'a', placeholder: 1 / 3 }, { label: 'b', src: 'A', in: 0, dur: 0.01 }, { label: 'c', src: 'A', in: 0, dur: 2 }] })
  assert.deepEqual(timelineStarts(cut).map(s => s.startFrame), beatMarkers(cut).map(m => m.frame))
})

test('the Lua hand-off carries the project, the switch for the hook audio check and every marker', { skip: !has('luajit') && 'no luajit' }, () => {
  const f = join(tmp(), 'next-import.lua')
  writeFileSync(f, importFile({ fcpxml: '/m/a "b".fcpxml', timelineName: 'Cut 2026-11-09 12:00', project: 'sample', hookAudioCheck: false, markers: [{ frame: 0, color: 'Blue', name: 'Hook', note: '' }, { frame: 90, color: 'Red', name: 'Gap', note: 'n' }], report: '/m/r.txt' }))
  const r = spawnSync('luajit', ['-e', `local s = dofile(${JSON.stringify(f)}); print(s.project, tostring(s.hookAudioCheck), #s.markers, s.markers[2].frame, s.fcpxml)`], { encoding: 'utf8' })
  assert.equal(r.stdout.trim(), 'sample\tfalse\t2\t90\t/m/a "b".fcpxml')
})

test('the Resolve script compiles, reads the project from the spec and guards the hook audio rule', { skip: !has('luajit') && 'no luajit' }, () => {
  const lua = join(here, '..', 'resolve', 'yt_import.lua')
  const src = readFileSync(lua, 'utf8')
  assert.ok(!/nes.rebuild/i.test(src))
  assert.match(src, /spec\.project/)
  assert.match(src, /spec\.hookAudioCheck/)
  assert.match(src, /__NEXT_IMPORT__/)
  assert.equal(spawnSync('luajit', ['-b', lua, join(tmp(), 'out.bc')]).status, 0, 'compiles')
})

test('captions and slates take their look from config', () => {
  const args = captionArgs('/m/a.srt', '/m/o.mov', 5, { width: 1280, height: 720, fps: 25, style: 'FontName=Menlo,FontSize=10' }).join(' ')
  assert.match(args, /s=1280x720:r=25/)
  assert.match(args, /FontName=Menlo/)
  assert.notEqual(captionKey('x', 5, { width: 1, height: 1, fps: 1, style: 'a' }), captionKey('x', 5, { width: 1, height: 1, fps: 1, style: 'b' }))
  const s = slateArgs({ textFiles: ['/t/1'], out: '/o.mp4', durSec: 1, fps: 30, width: 320, height: 180, font: '/f.ttf', ink: '0x112233', paper: '0x445566' }).join(' ')
  assert.match(s, /fontfile=\/f\.ttf/)
  assert.match(s, /fontcolor=0x112233/)
  assert.match(s, /c=0x445566/)
})

// A tiny video: a 320x180 timeline over a generated clip with sound.
function video({ beats, extra = {} } = {}) {
  const dir = tmp()
  const base = join(dir, 'Movies')
  const clip = join(dir, 'clip.mp4')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip])
  assert.equal(r.status, 0, String(r.stderr))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'tiny', title: 'Tiny', pitch: { id: 'p' }, paths: { outputBase: base }, ...extra }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ name: 'Tiny cut', fps: 30, width: 320, height: 180, media: { A: clip }, beats: beats ?? [
    { label: 'Hook', placeholder: 1 },
    { label: 'Fast', src: 'A', in: 0, dur: 4, speed: 2 },
    { label: 'Quiet', src: 'A', in: 4, dur: 1, mute: true },
  ] }))
  return { dir, base, out: join(base, 'tiny') }
}
const cut = (dir, ...args) => spawnSync(process.execPath, [yt, 'cut', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })

test('an options cut list never overwrites the main import file, and the hand-off carries the cut list stamp', { skip: (!has('ffmpeg') && 'no ffmpeg') || (!canValidate && 'no DTD or xmllint (run ./install)') }, () => {
  const { dir, base } = video()
  assert.equal(cut(dir, 'timeline').status, 0)
  const main = readFileSync(join(base, 'next-import.lua'), 'utf8')
  assert.match(main, /cutHash = "[0-9a-f]{64}"/)
  writeFileSync(join(dir, 'options.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, 'cut.json'), 'utf8')), name: 'Options' }))
  const r = cut(dir, 'timeline', 'options.json')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(readFileSync(join(base, 'next-import.lua'), 'utf8'), main, 'the main import file is untouched')
  assert.ok(existsSync(join(base, 'next-import-options.lua')))
  assert.match(r.stdout, /not the main cut.*next-import-options\.lua/)
})

test('yt cut timeline writes the FCPXML and the hand-off under the video output and names the timeline', { skip: (!has('ffmpeg') && 'no ffmpeg') || (!canValidate && 'no DTD or xmllint (run ./install)') }, () => {
  const { dir, base, out } = video()
  const r = cut(dir, 'timeline')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /timeline "Tiny cut \d{4}-\d\d-\d\d \d\d:\d\d"/)
  assert.ok(existsSync(join(out, 'cut.fcpxml')))
  assert.ok(readdirSync(join(out, 'slates')).length === 1)
  const spec = readFileSync(join(base, 'next-import.lua'), 'utf8')
  assert.match(spec, /project = "tiny"/)
  assert.match(spec, /report = ".*\/tiny\/resolve-report\.txt"/)
  assert.match(spec, /hookAudioCheck = false/)
  assert.ok(!/nes-rebuild/.test(spec + readFileSync(join(out, 'cut.fcpxml'), 'utf8')))
})

test('a sped-up beat is retimed into its own clip, so the timeline length is right', { skip: (!has('ffmpeg') && 'no ffmpeg') || (!canValidate && 'no DTD or xmllint (run ./install)') }, () => {
  const { dir, out } = video()
  cut(dir, 'timeline')
  const xml = readFileSync(join(out, 'cut.fcpxml'), 'utf8')
  assert.match(xml, /name="Fast" offset="30\/30s" start="0s" duration="60\/30s"/)
  assert.match(xml, /speed-[0-9a-f]+\.mp4/)
})

test('yt cut timeline stops when a clip runs past its file, naming the beat on the timeline', { skip: (!has('ffmpeg') && 'no ffmpeg') || (!canValidate && 'no DTD or xmllint (run ./install)') }, () => {
  const { dir } = video({ beats: [{ label: 'Long', src: 'A', in: 4, dur: 5 }] })
  const r = cut(dir, 'timeline')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /beat 1 "Long" at 0:00\.0 \(source A 0:04\): ends at 9\.0 s/)
})

test('yt cut install-resolve writes the next-import path into the installed script', () => {
  const home = tmp()
  const { dir, base } = video()
  const r = spawnSync(process.execPath, [yt, 'cut', 'install-resolve'], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: home, YT_PROJECT: '' } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const installed = join(home, 'Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Utility/yt_import.lua')
  const src = readFileSync(installed, 'utf8')
  assert.ok(src.includes(JSON.stringify(join(base, 'next-import.lua'))), src.slice(0, 400))
  assert.ok(!src.includes('__NEXT_IMPORT__'))
})

test('the installed script is told apart from the foundation copy: current, old or missing', async () => {
  const { installMenuScript, installedScriptState } = await import('../lib/resolve-task.mjs')
  const home = tmp()
  const config = { paths: { outputBase: join(home, 'Movies', 'yt') }, resolve: { scriptName: 'yt_import', lut: { terminals: false } } }
  assert.equal(installedScriptState(config, home).state, 'missing')
  const { dir } = installMenuScript(config, home)
  assert.equal(installedScriptState(config, home).state, 'current')
  writeFileSync(join(dir, 'yt_import.lua'), readFileSync(join(dir, 'yt_import.lua'), 'utf8') + '\n-- an old copy\n')
  const old = installedScriptState(config, home)
  assert.equal(old.state, 'old')
  assert.equal(old.file, join(dir, 'yt_import.lua'))
})

test('yt cut timeline refuses a draft voice.file on every build, before any FCPXML is written', { skip: !has('ffmpeg') && 'no ffmpeg' }, () => {
  const { dir, out, base } = video({ extra: { voice: { file: 'Movies/tiny/audio/draft-sb-voice-ab12.wav' } } })
  const r = cut(dir, 'timeline')
  assert.notEqual(r.status, 0)
  assert.match(r.stdout + r.stderr, /draft-sb-voice-ab12\.wav/)
  assert.match(r.stdout + r.stderr, /storyboard draft only.*real recording/)
  assert.deepEqual(existsSync(out) ? readdirSync(out).filter(f => f.endsWith('.fcpxml')) : [], [])
  assert.ok(!existsSync(join(base, 'next-import.lua')))
})

test('a build stops at the timeline step on a draft voice: no preview, qa or Resolve import runs', async () => {
  const { buildSteps, runBuild } = await import('../build.mjs')
  const steps = buildSteps('/v/cut.json', { config, root: '/v', resolve: true })
  const ran = []
  const r = await runBuild(steps, { logDir: tmp(), label: 'x', print: () => {}, run: async s => { ran.push(s.name); return { ok: s.name !== 'timeline', output: 'draft voice' } } })
  assert.equal(r.ok, false)
  assert.equal(ran.at(-1), 'timeline')
  assert.ok(!ran.includes('resolve') && !ran.includes('qa'))
})

test('a warn-only step that fails warns and the build goes on', async () => {
  const { buildSteps, runBuild } = await import('../build.mjs')
  assert.equal(buildSteps('/v/cut.json', { config, root: '/v' }).find(s => s.name === 'picture').warnOnly, true)
  assert.equal(buildSteps('/v/cut.json', { config, root: '/v', final: true }).find(s => s.name === 'picture').warnOnly, undefined)
  assert.equal(buildSteps('/v/cut.json', { config, root: '/v' }).find(s => s.name === 'qa').warnOnly, true)
  assert.equal(buildSteps('/v/cut.json', { config, root: '/v', final: true }).find(s => s.name === 'qa').warnOnly, undefined)
  const ran = []
  const lines = []
  const steps = [{ name: 'picture', warnOnly: true }, { name: 'timeline' }]
  const r = await runBuild(steps, { logDir: tmp(), label: 'x', print: l => lines.push(l), run: async s => { ran.push(s.name); return { ok: s.name !== 'picture', output: '28 problems' } } })
  assert.deepEqual(ran, ['picture', 'timeline'])
  assert.equal(r.ok, true)
  assert.ok(lines.some(l => /warning, the draft goes on: 28 problems/.test(l)))
})

test('a draft build skips the QA gate unless --qa; the final always runs it', async () => {
  const { buildSteps } = await import('../build.mjs')
  const names = o => buildSteps('/v/cut.json', { config, root: '/v', ...o }).map(s => s.name)
  assert.ok(!names({ draft: true }).includes('qa'))
  assert.ok(names({ draft: true, qa: true }).includes('qa'))
  assert.ok(names({ final: true }).includes('qa'))
})

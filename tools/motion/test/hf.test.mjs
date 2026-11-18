// The HyperFrames runner: the env it sets, the CLI call it makes, what a failed render leaves behind, the engine check.
// The CLI is never started here except in the one smoke test, which skips without Chrome.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { FFMPEG_CAPPED, HF_ENV, HF_PINS, MotionError, checkEngine, chromePath, hfBin, hfConfigFile, hfVersions, renderProject, writeProject } from '../lib/hf.mjs'

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-')))
// the unit tests never wait on a real render lock
process.env.YT_RENDER_LOCK = path.join(tmp(), 'render-lock')

// A stand-in for spawnSync: records every call; render and ffmpeg write the file named by -o / the last argument.
function fakeRun({ failRender = false, stderr = '' } = {}) {
  const calls = []
  const run = (cmd, args, opts) => {
    calls.push({ cmd, args, opts })
    if (cmd === 'ffmpeg') { fs.copyFileSync(args[args.indexOf('-i') + 1], args.at(-1)); return { status: 0, stdout: '', stderr: '' } }
    if (failRender) return { status: 1, stdout: '', stderr }
    const o = args.indexOf('-o')
    if (args[0] === 'render') fs.writeFileSync(args[o + 1], 'video')
    else { fs.mkdirSync(args[o + 1], { recursive: true }); fs.writeFileSync(path.join(args[o + 1], 'at-0.5s.png'), 'png') }
    return { status: 0, stdout: '', stderr: '' }
  }
  return { run, calls }
}

test('HF_ENV has the four switches that keep the engine offline and quiet', () => {
  assert.deepEqual(Object.keys(HF_ENV).sort(), ['DO_NOT_TRACK', 'HYPERFRAMES_NO_TELEMETRY', 'HYPERFRAMES_NO_UPDATE_CHECK', 'HYPERFRAMES_SKIP_SKILLS'])
  assert.ok(Object.values(HF_ENV).every(v => v === '1'))
})

test('HF_PINS are the pins from package.json, esbuild included', () => {
  assert.deepEqual(Object.keys(HF_PINS).sort(), ['esbuild', 'gsap', 'hyperframes', 'n8ao', 'postprocessing', 'three'])
  assert.equal(HF_PINS.hyperframes, '0.9.40')
})

// a fake tools/motion: node_modules/<pkg>/package.json with the given versions (null leaves the package out)
function fakeInstall(versions) {
  const dir = tmp()
  for (const [k, v] of Object.entries(versions)) {
    if (v === null) continue
    fs.mkdirSync(path.join(dir, 'node_modules', k), { recursive: true })
    fs.writeFileSync(path.join(dir, 'node_modules', k, 'package.json'), JSON.stringify({ name: k, version: v }))
  }
  return dir
}

test('hfVersions reads the installed versions, not the pins', () => {
  const pins = { hyperframes: '1.0.0', esbuild: '0.1.0' }
  assert.deepEqual(hfVersions({ dir: fakeInstall(pins), pins }), pins)
  // the real install matches its pins and names esbuild
  const real = hfVersions()
  assert.deepEqual(Object.keys(real).sort(), Object.keys(HF_PINS).sort())
  assert.equal(real.esbuild, JSON.parse(fs.readFileSync(new URL('../node_modules/esbuild/package.json', import.meta.url), 'utf8')).version)
})

test('hfVersions stops with "run npm ci in tools/motion" when an installed version differs from its pin or is missing', () => {
  const pins = { hyperframes: '1.0.0', three: '0.2.0' }
  assert.throws(() => hfVersions({ dir: fakeInstall({ hyperframes: '1.0.1', three: '0.2.0' }), pins }), e => e instanceof MotionError && /hyperframes 1\.0\.1 is installed, 1\.0\.0 is pinned/.test(e.message) && /run npm ci in tools\/motion/.test(e.message))
  assert.throws(() => hfVersions({ dir: fakeInstall({ hyperframes: '1.0.0', three: null }), pins }), /three is not installed.*run npm ci in tools\/motion/)
})

test('chromePath honours HYPERFRAMES_BROWSER_PATH when it names a file that exists', () => {
  const home = tmp()
  const bin = path.join(tmp(), 'chrome-headless-shell')
  fs.writeFileSync(bin, '')
  assert.equal(chromePath({ home, env: { HYPERFRAMES_BROWSER_PATH: bin } }), bin)
  assert.equal(chromePath({ home, env: { HYPERFRAMES_BROWSER_PATH: path.dirname(bin) } }), null, 'a folder is not a browser')
  assert.equal(chromePath({ home, env: { HYPERFRAMES_BROWSER_PATH: path.join(home, 'nope') } }), null)
  assert.equal(chromePath({ home, env: {} }), null)
})

test('hfConfigFile is ~/.hyperframes/config.json, or the folder HYPERFRAMES_CONFIG_DIR names', () => {
  assert.equal(hfConfigFile({ home: '/h', env: {} }), '/h/.hyperframes/config.json')
  assert.equal(hfConfigFile({ home: '/h', env: { HYPERFRAMES_CONFIG_DIR: '/c' } }), '/c/config.json')
})

test('writeProject writes nested files under the folder and refuses paths that leave it', () => {
  const dir = tmp()
  writeProject(dir, { 'index.html': '<p>a</p>', 'vendor/gsap.min.js': 'x' })
  assert.equal(fs.readFileSync(path.join(dir, 'vendor/gsap.min.js'), 'utf8'), 'x')
  assert.throws(() => writeProject(dir, { '../escape.txt': 'x' }), MotionError)
})

test('writeProject copies a { file } value from disk (a copy, not a link) and refuses a missing one', () => {
  const dir = tmp()
  const src = path.join(tmp(), 'f00000.png')
  fs.writeFileSync(src, 'frame')
  writeProject(dir, { 'frames/f00000.png': { file: src } })
  const dest = path.join(dir, 'frames/f00000.png')
  assert.equal(fs.readFileSync(dest, 'utf8'), 'frame')
  assert.notEqual(fs.statSync(dest).ino, fs.statSync(src).ino)
  assert.throws(() => writeProject(dir, { 'x.png': { file: path.join(dir, 'nope.png') } }), MotionError)
  assert.throws(() => writeProject(dir, { 'x.png': { nope: true } }), MotionError)
})

test('renderProject calls the CLI with render, the frame args and HF_ENV merged into the env', () => {
  const dir = tmp()
  const out = path.join(tmp(), 'shot.draft.mp4')
  const { run, calls } = fakeRun()
  renderProject({ dir, out, width: 1920, height: 1080, fps: 30, seconds: 1, quality: 'draft', run })
  const r = calls[0]
  assert.equal(r.cmd, hfBin())
  assert.equal(r.args[0], 'render')
  assert.ok(r.args.includes(dir))
  assert.equal(r.args[r.args.indexOf('-f') + 1], '30')
  assert.equal(r.args[r.args.indexOf('-q') + 1], 'draft')
  assert.equal(r.args[r.args.indexOf('--resolution') + 1], '1080p')
  assert.ok(r.args.includes('--quiet'))
  for (const [k, v] of Object.entries(HF_ENV)) assert.equal(r.opts.env[k], v)
  assert.ok(r.opts.env.PATH, 'the rest of the environment is kept')
  // never a subcommand other than render
  assert.ok(calls.every(c => c.cmd !== hfBin() || c.args[0] === 'render'))
  assert.equal(fs.readFileSync(out, 'utf8'), 'video')
})

test('renderProject runs the renderer with its own ffmpeg capped, and takes the render lock for a video, not a still', () => {
  const out = path.join(tmp(), 'shot.mp4')
  const { run, calls } = fakeRun()
  const taken = []
  const lock = (what, fn) => { taken.push(what); return fn() }
  renderProject({ dir: tmp(), out, width: 1080, height: 1920, fps: 30, seconds: 1, run, lock })
  const r = calls.find(c => c.args[0] === 'render')
  assert.equal(r.opts.env.HYPERFRAMES_FFMPEG_PATH, FFMPEG_CAPPED)
  assert.ok(r.opts.env.YT_REAL_FFMPEG)
  assert.deepEqual(taken, [`a render of ${out}`])
  renderProject({ dir: tmp(), out: path.join(tmp(), 'still.png'), width: 1080, height: 1920, fps: 30, seconds: 1, still: 0.5, run, lock })
  assert.equal(taken.length, 1, 'a still takes no lock')
})

test('renderProject passes --workers only when it is asked for', () => {
  const asked = fakeRun()
  renderProject({ dir: tmp(), out: path.join(tmp(), 'a.mp4'), width: 1920, height: 1080, fps: 30, seconds: 1, workers: 3, run: asked.run })
  assert.equal(asked.calls[0].args[asked.calls[0].args.indexOf('--workers') + 1], '3')
  const auto = fakeRun()
  renderProject({ dir: tmp(), out: path.join(tmp(), 'b.mp4'), width: 1920, height: 1080, fps: 30, seconds: 1, run: auto.run })
  assert.equal(auto.calls[0].args.includes('--workers'), false, 'the engine sizes its own workers')
})

test('renderProject mutes the result and cuts it to the length, writing a .part file that is renamed', () => {
  const out = path.join(tmp(), 'shot.mp4')
  const { run, calls } = fakeRun()
  renderProject({ dir: tmp(), out, width: 3840, height: 2160, fps: 60, seconds: 2.5, run })
  const m = calls.find(c => c.cmd === 'ffmpeg')
  assert.ok(m.args.includes('-an'))
  assert.equal(m.args[m.args.indexOf('-t') + 1], '2.5')
  assert.equal(m.args.at(-1), `${out.replace(/\.mp4$/, '')}.part.mp4`)
  assert.equal(calls[0].args[calls[0].args.indexOf('--resolution') + 1], '4k')
  assert.equal(fs.existsSync(m.args.at(-1)), false, 'the part file was renamed away')
  assert.equal(fs.existsSync(out), true)
})

test('renderProject leaves no out file and names stderr when the CLI fails', () => {
  const out = path.join(tmp(), 'shot.mp4')
  const { run } = fakeRun({ failRender: true, stderr: 'line1\nline2\nline3\nline4\nline5\nline6\nline7' })
  assert.throws(() => renderProject({ dir: tmp(), out, width: 1920, height: 1080, fps: 30, seconds: 1, run }), e => {
    assert.ok(e instanceof MotionError)
    assert.match(e.message, /line1[\s\S]*line5/)
    assert.doesNotMatch(e.message, /line6/)
    return true
  })
  assert.deepEqual(fs.readdirSync(path.dirname(out)), [])
})

test('a failed snapshot leaves no PNG, names the step and shows stdout when stderr is empty', () => {
  const out = path.join(tmp(), 'shot.png')
  const run = () => ({ status: 1, stdout: 'bad composition', stderr: '' })
  assert.throws(() => renderProject({ dir: tmp(), out, width: 1920, height: 1080, fps: 30, seconds: 1, still: 0.5, run }), e => {
    assert.ok(e instanceof MotionError)
    assert.match(e.message, /HyperFrames snapshot failed/)
    assert.match(e.message, /bad composition/)
    return true
  })
  assert.deepEqual(fs.readdirSync(path.dirname(out)), [])
})

test('a failed mute and cut step leaves no mp4, names the step not an ffmpeg flag, and shows stderr then stdout', () => {
  const out = path.join(tmp(), 'shot.mp4')
  const run = (cmd, args) => {
    if (cmd === 'ffmpeg') return { status: 1, stdout: 'from stdout', stderr: 'from stderr' }
    fs.writeFileSync(args[args.indexOf('-o') + 1], 'video')
    return { status: 0, stdout: '', stderr: '' }
  }
  assert.throws(() => renderProject({ dir: tmp(), out, width: 1920, height: 1080, fps: 30, seconds: 1, run }), e => {
    assert.ok(e instanceof MotionError)
    assert.match(e.message, /HyperFrames mute and cut failed/)
    assert.doesNotMatch(e.message, /ffmpeg -v/)
    assert.match(e.message, /from stderr\nfrom stdout/)
    return true
  })
  assert.deepEqual(fs.readdirSync(path.dirname(out)), [])
})

test('MotionError is one class for both engines', async () => {
  const { MotionError: shared } = await import('../lib/errors.mjs')
  assert.equal(shared, MotionError)
})

test('renderProject still: a snapshot at one second, saved as the out PNG', () => {
  const out = path.join(tmp(), 'shot.png')
  const { run, calls } = fakeRun()
  renderProject({ dir: tmp(), out, width: 1920, height: 1080, fps: 30, seconds: 1, still: 0.5, run })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].args[0], 'snapshot')
  assert.equal(calls[0].args[calls[0].args.indexOf('--at') + 1], '0.5')
  assert.ok(calls[0].args.includes('--no-end'))
  assert.equal(fs.readFileSync(out, 'utf8'), 'png')
  assert.deepEqual(fs.readdirSync(path.dirname(out)), ['shot.png'])
})

test('checkEngine reports a missing CLI', () => {
  const r = checkEngine({ run: () => ({ status: null, error: new Error('ENOENT'), stdout: '', stderr: '' }), exists: () => false })
  assert.equal(r.ok, false)
  assert.equal(r.version, null)
  assert.match(r.problems.join('\n'), /CLI/)
})

test('checkEngine reports a wrong version and a missing Chrome', () => {
  const r = checkEngine({ run: () => ({ status: 0, stdout: '0.9.1\n', stderr: '' }), exists: () => true, chrome: null })
  assert.equal(r.ok, false)
  assert.equal(r.version, '0.9.1')
  assert.match(r.problems.join('\n'), /0\.9\.40/)
  assert.match(r.problems.join('\n'), /Chrome/)
})

test('checkEngine is ok with the pinned CLI and a Chrome', () => {
  const r = checkEngine({ run: () => ({ status: 0, stdout: '0.9.40\n', stderr: '' }), exists: () => true, chrome: '/x/chrome-headless-shell' })
  assert.deepEqual(r, { ok: true, version: '0.9.40', chrome: '/x/chrome-headless-shell', problems: [] })
})

// the one real render; skipped without Chrome
const real = checkEngine()
test('smoke: a one second two-colour composition renders to an mp4 of the right size and frame count', { skip: real.ok ? false : `HyperFrames engine not ready: ${real.problems.join('; ')}` }, () => {
  const dir = tmp()
  writeProject(dir, {
    'index.html': `<!doctype html><html><head><meta charset="utf-8"><script src="./gsap.min.js"></script><style>html,body{margin:0}#root{position:relative;width:1280px;height:720px;background:#ff0000}</style></head>
<body><div id="root" data-composition-id="root" data-width="1280" data-height="720" data-start="0" data-duration="1" data-fps="30"></div>
<script>window.__timelines=window.__timelines||{};const tl=gsap.timeline({paused:true});tl.to('#root',{backgroundColor:'#0000ff',duration:1,ease:'none'},0);window.__timelines['root']=tl</script></body></html>`,
    'gsap.min.js': fs.readFileSync(new URL('../node_modules/gsap/dist/gsap.min.js', import.meta.url), 'utf8'),
  })
  const out = path.join(dir, 'smoke.mp4')
  renderProject({ dir, out, width: 1280, height: 720, fps: 30, seconds: 1, quality: 'draft' })
  const p = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,nb_read_frames', '-of', 'csv=p=0', out], { encoding: 'utf8' })
  assert.equal(p.stdout.trim(), '1280,720,30')
  const a = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', out], { encoding: 'utf8' })
  assert.equal(a.stdout.trim(), '', 'muted')
})

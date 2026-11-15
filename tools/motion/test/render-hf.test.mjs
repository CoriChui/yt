// yt motion render with "engine": "hyperframes": keys, the scene hash, scene checks, and real renders.
// A Remotion shot next to a HyperFrames shot keeps its key and its render path. Tests that need a real
// HyperFrames render skip with the reason when the engine or its headless Chrome is missing.
// Scenes made up for a test live in a temp scenes folder that YT_MOTION_HF_DIR points at.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { changedParts, hfSceneHash, keyParts, renderKey } from '../lib/cache.mjs'
import { HF_PINS, checkEngine } from '../lib/hf.mjs'
import { copyInto } from '../lib/hf-shot.mjs'
import { sceneProblems } from '../lib/props.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const RENDER = path.join(here, '..', 'render.mjs')
const SRC = path.join(here, '..', 'src')
const GSAP = path.join(here, '..', 'node_modules', 'gsap', 'dist', 'gsap.min.js')

// every temp folder a test makes is removed when the file ends
const made = []
const tmp = prefix => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))); made.push(d); return d }
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }

/** A video folder with a motion list of `shots`; renders go to <dir>/out. */
function video(shots) {
  const dir = tmp('yt-render-hf-')
  const out = path.join(dir, 'out')
  write(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') } }))
  const list = path.join(dir, 'motion.json')
  write(list, JSON.stringify({ out, shots }))
  return { dir, out, list }
}
const run = (list, args = [], env = {}) => spawnSync(process.execPath, [RENDER, list, ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
const keysOf = (list, env = {}) => {
  const r = run(list, ['--keys'], env)
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout.trim().split('\n').pop())
}

// A scene that draws one flat colour. `imports` are lines at the top of the module, `color` a JS expression,
// `size` the composition size as JS expressions (the frame by default), `body` replaces the build body.
function scene({ imports = '', color = "'#ff0000'", w = 'ctx.width', h = 'ctx.height', root = true, body = null } = {}) {
  const div = root
    ? `'<div id="root" data-composition-id="root" data-width="' + w + '" data-height="' + h + '" data-start="0" data-duration="' + ctx.seconds + '" data-fps="' + ctx.fps + '"></div>'`
    : `'<div id="root"></div>'`
  return `import fs from 'node:fs'
${imports}
export function build(props, ctx) {
${body ?? `  const w = ${w}, h = ${h}, color = ${color}
  const html = '<!doctype html><html><head><meta charset="utf-8"><script src="./gsap.min.js"></script><style>html,body{margin:0}#root{position:relative;width:' + w + 'px;height:' + h + 'px;background:' + color + '}</style></head><body>' + ${div} + '<script>window.__timelines=window.__timelines||{};const tl=gsap.timeline({paused:true});tl.to("#root",{opacity:1,duration:' + ctx.seconds + '},0);window.__timelines["root"]=tl</script></body></html>'
  return { files: { 'index.html': html, 'gsap.min.js': fs.readFileSync(${JSON.stringify(GSAP)}) } }`}
}
`
}

/** A temp scenes folder: { Scene: scene.mjs text } plus { 'x.mjs': text } under _shared. */
function scenes(byName, shared = {}) {
  const d = tmp('yt-hf-scenes-')
  for (const [n, text] of Object.entries(shared)) write(path.join(d, '_shared', n), text)
  for (const [n, text] of Object.entries(byName)) write(path.join(d, n, 'scene.mjs'), text)
  return d
}

// the asked fields of the first video stream, comma separated (a side-data field ffprobe adds at the end is dropped)
const probe = (file, entries) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', `stream=${entries}`, '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim().split(',').slice(0, entries.split(',').length).join(',')
/** The RGB of one pixel of a picture, x and y as fractions. */
function pixel(file, fx, fy) {
  const [w, h] = probe(file, 'width,height').split(',').map(Number)
  const x = Math.round(w * fx)
  const y = Math.round(h * fy)
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 20 }).stdout
  return [...raw.subarray(0, 3)]
}

// hfSceneHash keeps its answer for a folder for the rest of the process, so an edited folder is hashed as a fresh copy
const fresh = d => { const c = tmp('yt-hf-copy-'); fs.cpSync(d, c, { recursive: true }); return c }
const rehash = (d, s) => hfSceneHash(fresh(d), s)

const ls = d => (fs.existsSync(d) ? fs.readdirSync(d).sort() : [])

// ---------- no engine needed ----------

test('--keys: a Remotion Card and a HyperFrames TestCard in one list both get keys, and the HyperFrames shot does not change the Card key', () => {
  const card = { name: 'c', composition: 'Card', engine: 'remotion', props: { seconds: 2, title: 'Hi' } }
  const both = video([card, { name: 't', composition: 'TestCard', engine: 'hyperframes', props: { seconds: 1, heading: 'Hello' } }])
  const k = keysOf(both.list)
  for (const n of ['c', 't']) {
    for (const v of [k[n].draft, k[n].final, k[n].still.draft, k[n].still.final]) assert.match(v, /^[0-9a-f]{40}$/)
  }
  assert.notEqual(k.c.draft, k.t.draft)
  const alone = keysOf(video([card]).list)
  assert.deepEqual(alone.c, k.c, 'a Remotion key is the same with or without a HyperFrames shot in the list')
  // a shot with no engine is a HyperFrames shot now: it keys as the same shot with "hyperframes" written out
  const { engine, ...bare } = card
  const none = keysOf(video([{ ...bare, props: { seconds: 2, lines: [{ text: 'Hi' }] } }]).list)
  const said = keysOf(video([{ ...bare, engine: 'hyperframes', props: { seconds: 2, lines: [{ text: 'Hi' }] } }]).list)
  assert.deepEqual(none.c, said.c, 'no engine is the same as "hyperframes" written out')
  assert.notEqual(none.c.final, k.c.final)
})

test('--keys: the same scene name and props on the other engine gives a different key', () => {
  const hf = scenes({ Card: scene() })
  const props = { seconds: 2, lines: [{ text: 'Hi' }] } // good Card props on both engines
  const { list } = video([{ name: 'r', composition: 'Card', engine: 'remotion', props }, { name: 'h', composition: 'Card', engine: 'hyperframes', props }])
  const k = keysOf(list, { YT_MOTION_HF_DIR: hf })
  assert.notEqual(k.r.draft, k.h.draft)
  assert.notEqual(k.r.final, k.h.final)
})

test('keyParts: a HyperFrames key names its engine and pinned versions; a Remotion key has the parts it always had', () => {
  const hf = scenes({ Card: scene() })
  const base = { comp: 'Card', props: { seconds: 2 }, srcDir: SRC, profile: 'draft' }
  const r = keyParts({ ...base, remotion: '4.0.0' })
  assert.deepEqual(Object.keys(r).sort(), ['code', 'media', 'profile', 'props', 'remotion'])
  const h = keyParts({ ...base, engine: 'hyperframes', hfDir: hf, versions: HF_PINS })
  assert.equal(h.engine, 'hyperframes')
  assert.match(h.versions, /hyperframes@0\.9\.40/)
  assert.ok(changedParts(r, h).includes('engine'))
  assert.equal(renderKey({ ...base, remotion: '4.0.0' }), renderKey({ ...base, remotion: '4.0.0', engine: 'remotion' }))
  assert.notEqual(renderKey({ ...base, engine: 'hyperframes', hfDir: hf, versions: HF_PINS }), renderKey({ ...base, engine: 'hyperframes', hfDir: hf, versions: { ...HF_PINS, three: '0.1.0' } }), 'a version bump re-renders')
})

test('a HyperFrames key takes the installed versions (esbuild too); a mismatch with the pins stops the run with "run npm ci"', async () => {
  const { main } = await import('../render.mjs')
  const { MotionError } = await import('../lib/errors.mjs')
  const { list } = video([{ name: 't', composition: 'TestCard', engine: 'hyperframes', props: { seconds: 1, heading: 'Hello' } }])
  const quiet = async (fn) => { const log = console.log; const out = []; console.log = (...a) => out.push(a.join(' ')); try { await fn() } finally { console.log = log } return out }
  const keys = async (versions) => JSON.parse((await quiet(() => main([list, '--keys'], { hfVersions: () => versions }))).pop())
  const a = await keys({ ...HF_PINS })
  assert.deepEqual(a, keysOf(list), 'the real run keys with the installed versions, which match the pins here')
  assert.notEqual((await keys({ ...HF_PINS, esbuild: '0.0.1' })).t.draft, a.t.draft, 'an esbuild change re-keys a HyperFrames shot')
  await assert.rejects(quiet(() => main([list, '--keys'], { hfVersions: () => { throw new MotionError('three 9 is installed, 0.186.0 is pinned: run npm ci in tools/motion') } })), /run npm ci in tools\/motion/)
  // a Remotion-only list never asks
  const r = video([{ name: 'c', composition: 'Card', engine: 'remotion', props: { seconds: 2, title: 'Hi' } }])
  await quiet(() => main([r.list, '--keys'], { hfVersions: () => { throw new Error('asked') } }))
})

test('hfSceneHash: all of _shared counts for a scene that imports anything from it, and none of it for one that does not', () => {
  const hf = scenes(
    { A: scene({ imports: "import { tint } from '../_shared/tint.mjs'" }), B: scene() },
    { 'tint.mjs': "export const tint = '#00ff00'\n", 'other.css': 'p{color:red}' },
  )
  const a = rehash(hf, 'A')
  const b = rehash(hf, 'B')
  write(path.join(hf, '_shared', 'tint.mjs'), "// a comment does not count\nexport const tint = '#00ff00'\n")
  assert.equal(rehash(hf, 'A'), a, 'a comment edit keeps the key')
  write(path.join(hf, '_shared', 'tint.mjs'), "export const tint = '#0000ff'\n")
  const a2 = rehash(hf, 'A')
  assert.notEqual(a2, a)
  write(path.join(hf, '_shared', 'other.css'), 'p{color:blue}')
  const a3 = rehash(hf, 'A')
  assert.notEqual(a3, a2, 'a shared file the scene never names counts too: the folder is hashed whole')
  write(path.join(hf, '_shared', 'more', 'deep.mjs'), 'export const x = 1\n')
  assert.notEqual(rehash(hf, 'A'), a3)
  assert.equal(rehash(hf, 'B'), b)
})

test('hfSceneHash is kept for the run: the same folder hashes once', () => {
  const hf = scenes({ A: scene() })
  const a = hfSceneHash(hf, 'A')
  write(path.join(hf, 'A', 'extra.txt'), 'x')
  assert.equal(hfSceneHash(hf, 'A'), a, 'memoised like sceneHash')
  assert.notEqual(rehash(hf, 'A'), a)
})

test('hfSceneHash: every file in the scene folder counts, and a file the scene reads through new URL counts', () => {
  const hf = scenes(
    { A: scene({ imports: "const css = new URL('../_shared/look.css', import.meta.url)" }) },
    { 'look.css': 'p{color:red}' },
  )
  write(path.join(hf, 'A', 'logo.svg'), '<svg/>')
  const a = rehash(hf, 'A')
  write(path.join(hf, 'A', '.DS_Store'), 'finder')
  assert.equal(rehash(hf, 'A'), a, 'a hidden file does not count')
  write(path.join(hf, 'A', 'logo.svg'), '<svg width="2"/>')
  const b = rehash(hf, 'A')
  assert.notEqual(b, a)
  write(path.join(hf, '_shared', 'look.css'), 'p{color:blue}')
  assert.notEqual(rehash(hf, 'A'), b)
})

test('--keys: editing a _shared file changes the key of the scene that imports it, not of the other', () => {
  const hf = scenes(
    { A: scene({ imports: "import { tint } from '../_shared/tint.mjs'" }), B: scene() },
    { 'tint.mjs': "export const tint = '#00ff00'\n" },
  )
  const { list } = video(['A', 'B'].map(n => ({ name: n.toLowerCase(), composition: n, engine: 'hyperframes', props: { seconds: 1 } })))
  const before = keysOf(list, { YT_MOTION_HF_DIR: hf })
  write(path.join(hf, '_shared', 'tint.mjs'), "export const tint = '#0000ff'\n")
  const after = keysOf(list, { YT_MOTION_HF_DIR: hf })
  assert.notEqual(after.a.draft, before.a.draft)
  assert.deepEqual(after.b, before.b)
})

test('an unknown engine, a scene that does not exist, and a missing prop each stop with a sentence naming the shot', () => {
  const bad = run(video([{ name: 'x', composition: 'Card', engine: 'blender', props: { seconds: 1 } }]).list, ['--still'])
  assert.notEqual(bad.status, 0)
  assert.match(bad.stderr, /x: engine is "remotion" or "hyperframes", not "blender"/)
  const none = run(video([{ name: 'y', composition: 'NoSuchScene', engine: 'hyperframes', props: { seconds: 1 } }]).list, ['--still'])
  assert.notEqual(none.status, 0)
  assert.match(none.stderr, /y: no HyperFrames scene NoSuchScene/)
  const odd = run(video([{ name: 'z', composition: '../TestCard', engine: 'hyperframes', props: { seconds: 1 } }]).list, ['--still'])
  assert.notEqual(odd.status, 0)
  assert.match(odd.stderr, /z: no HyperFrames scene \.\.\/TestCard/)
  const missing = run(video([{ name: 't', composition: 'TestCard', engine: 'hyperframes', props: { seconds: 1 } }]).list, ['--still'])
  assert.notEqual(missing.status, 0)
  assert.match(missing.stderr, /t: TestCard: needs heading/)
  assert.deepEqual(sceneProblems('TestCard', { heading: 'Hi' }, { engine: 'hyperframes' }), [])
  assert.deepEqual(sceneProblems('TestCard', {}), [], 'a HyperFrames check never applies to a Remotion shot of the same name')
})

test('a scene whose build throws stops, names the shot and the error, and leaves no mp4 or key', () => {
  const hf = scenes({ Boom: scene({ body: "  throw new Error('the scene broke')" }) })
  const { list, out } = video([{ name: 'boom', composition: 'Boom', engine: 'hyperframes', props: { seconds: 1 } }])
  const r = run(list, [], { YT_MOTION_HF_DIR: hf })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /boom: .*the scene broke/)
  assert.deepEqual(ls(out).filter(f => /\.(mp4|key)$/.test(f)), [])
})

test('a scene whose build gives no index.html stops and names the shot', () => {
  const hf = scenes({ Empty: scene({ body: '  return { files: {} }' }) })
  const { list, out } = video([{ name: 'empty', composition: 'Empty', engine: 'hyperframes', props: { seconds: 1 } }])
  const r = run(list, [], { YT_MOTION_HF_DIR: hf })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /empty: .*index\.html/)
  assert.deepEqual(ls(out).filter(f => /\.(mp4|key)$/.test(f)), [])
})

test('a scene that writes a file at a media path is refused, and the media source is never written through', () => {
  const media = tmp('yt-hf-media-')
  const img = path.join(media, 'raw shot.png')
  fs.writeFileSync(img, "the owner's raw bytes")
  const hf = scenes({ Clobber: scene({ body: "  return { files: { 'index.html': '<p>x</p>', [props.image]: 'overwritten' } }" }) })
  const { list, out } = video([{ name: 'clobber', composition: 'Clobber', engine: 'hyperframes', props: { seconds: 1, image: `file:${img}` } }])
  const r = run(list, [], { YT_MOTION_HF_DIR: hf })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /clobber: scene Clobber wrote _assets\/[0-9a-f]+\.png, which is a media path/)
  assert.equal(fs.readFileSync(img, 'utf8'), "the owner's raw bytes")
  assert.deepEqual(ls(out).filter(f => /\.(mp4|key)$/.test(f)), [])
})

test('a media path written another way (./_assets/...) is refused too', () => {
  const media = tmp('yt-hf-media-')
  const img = path.join(media, 'raw.png')
  fs.writeFileSync(img, 'raw')
  const hf = scenes({ Sneak: scene({ body: "  return { files: { 'index.html': '<p>x</p>', ['./' + props.image]: 'overwritten' } }" }) })
  const { list } = video([{ name: 'sneak', composition: 'Sneak', engine: 'hyperframes', props: { seconds: 1, image: `file:${img}` } }])
  const r = run(list, [], { YT_MOTION_HF_DIR: hf })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /sneak: scene Sneak wrote \.\/_assets\/[0-9a-f]+\.png, which is a media path/)
  assert.equal(fs.readFileSync(img, 'utf8'), 'raw')
})

test('a scene can read its media in build(), and a write to the media copy never reaches the source', () => {
  const media = tmp('yt-hf-media-')
  const img = path.join(media, 'raw shot.png')
  fs.writeFileSync(img, "the owner's raw bytes")
  // the build reads the file, scribbles on its copy, then stops so the test needs no engine
  const body = `  const f = ctx.media[props.image]
  const said = 'read ' + fs.statSync(f).size + ' bytes: ' + fs.readFileSync(f, 'utf8')
  fs.writeFileSync(f, 'scribbled')
  throw new Error(said)`
  const hf = scenes({ Reader: scene({ body }) })
  const { list } = video([{ name: 'reader', composition: 'Reader', engine: 'hyperframes', props: { seconds: 1, image: `file:${img}` } }])
  const r = run(list, [], { YT_MOTION_HF_DIR: hf })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /reader: scene Reader could not build: read 21 bytes: the owner's raw bytes/)
  assert.equal(fs.readFileSync(img, 'utf8'), "the owner's raw bytes")
})

test('a scene gets ctx.scratch, a folder outside the project that is removed after the shot', () => {
  const body = `  fs.writeFileSync(ctx.scratch + '/frame.png', 'x')
  throw new Error('scratch at ' + ctx.scratch)`
  const hf = scenes({ Scratchy: scene({ body }) })
  const { list } = video([{ name: 's', composition: 'Scratchy', engine: 'hyperframes', props: { seconds: 1 } }])
  const r = run(list, [], { YT_MOTION_HF_DIR: hf })
  assert.notEqual(r.status, 0)
  const dir = r.stderr.match(/scratch at (\S+)/)?.[1]
  assert.ok(dir, r.stderr)
  assert.equal(fs.existsSync(dir), false, 'the scratch folder is gone')
})

test('Ctrl-C during a shot removes its scratch folder too', { timeout: 60000 }, async () => {
  const marker = path.join(tmp('yt-hf-marker-'), 'scratch.txt')
  // the build says where its scratch folder is, then waits (a long build) until it is stopped
  const body = `  fs.writeFileSync(ctx.scratch + '/frame.png', 'x')
  fs.writeFileSync(props.marker, ctx.scratch)
  return new Promise(() => setInterval(() => {}, 1000))`
  const hf = scenes({ Slow: scene({ body }) })
  const { list } = video([{ name: 'slow', composition: 'Slow', engine: 'hyperframes', props: { seconds: 1, marker } }])
  const child = spawn(process.execPath, [RENDER, list], { env: { ...process.env, YT_MOTION_HF_DIR: hf }, stdio: 'ignore' })
  const closed = new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal })))
  for (let i = 0; i < 200 && !fs.existsSync(marker); i++) await new Promise(r => setTimeout(r, 100))
  const dir = fs.readFileSync(marker, 'utf8')
  assert.ok(fs.existsSync(dir), 'the scratch folder is there while the build runs')
  child.kill('SIGINT')
  const end = await closed
  assert.equal(end.code, 130, JSON.stringify(end))
  assert.equal(fs.existsSync(dir), false, 'the scratch folder is gone after Ctrl-C')
})

test('SIGTERM during a blocking render stops the run (exit 143) and leaves no temp folder', { timeout: 60000 }, async () => {
  const tmpdir = tmp('yt-hf-tmpdir-')
  const work = tmp('yt-hf-sig-')
  const marker = path.join(work, 'rendering')
  const hf = scenes({ Quick: scene({ body: "  return { files: { 'index.html': '<p>x</p>' } }" }) })
  const hfShot = new URL('../lib/hf-shot.mjs', import.meta.url).href
  const versions = new URL('../lib/hf.mjs', import.meta.url).href
  // a run whose engine call blocks for 3 s (like a real render in spawnSync); after the shot fails it would go on to the next one
  const child = path.join(work, 'child.mjs')
  write(child, `import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { renderHfShot } from ${JSON.stringify(hfShot)}
import { HF_PINS } from ${JSON.stringify(versions)}
const run = (cmd, args, opts) => {
  if (args.includes('--version')) return { status: 0, stdout: HF_PINS.hyperframes, stderr: '' }
  fs.writeFileSync(${JSON.stringify(marker)}, 'x')
  spawnSync('sleep', ['3'])
  return { status: 1, stdout: '', stderr: 'stopped' }
}
const t = { shot: { name: 'quick' }, comp: 'Quick', props: { format: { width: 320, height: 180, fps: 30 }, seconds: 1, theme: {} }, file: ${JSON.stringify(path.join(work, 'quick.draft.mp4'))}, frame: 0 }
const job = () => renderHfShot({ t, still: false, profile: { name: 'draft', scale: 1, hfQuality: 'draft' }, hfDir: ${JSON.stringify(hf)}, publicDir: ${JSON.stringify(work)}, run })
await job().catch(() => {})
// the next shot of the run
await new Promise(r => setTimeout(r, 300))
await job().catch(() => {})
process.exit(0)
`)
  const proc = spawn(process.execPath, [child], { env: { ...process.env, TMPDIR: tmpdir }, stdio: 'ignore' })
  const closed = new Promise(resolve => proc.on('close', (code, signal) => resolve({ code, signal })))
  for (let i = 0; i < 200 && !fs.existsSync(marker); i++) await new Promise(r => setTimeout(r, 50))
  assert.ok(fs.existsSync(marker), 'the render started')
  proc.kill('SIGTERM')
  const end = await closed
  assert.equal(end.code, 143, `the run stops on SIGTERM: ${JSON.stringify(end)}`)
  assert.deepEqual(fs.readdirSync(tmpdir).filter(f => f.startsWith('yt-motion-hf-')), [], 'no temp folder is left')
})

test('media go into the project as copies (a clone where the disk can), never as links to the source', () => {
  const src = path.join(tmp('yt-hf-media-'), 'clip.bin')
  fs.writeFileSync(src, 'source')
  const dest = path.join(tmp('yt-hf-project-'), '_assets', 'clip.bin')
  copyInto(src, dest)
  assert.notEqual(fs.statSync(dest).ino, fs.statSync(src).ino)
  fs.writeFileSync(dest, 'changed')
  assert.equal(fs.readFileSync(src, 'utf8'), 'source')
})

// ---------- real renders ----------

const engine = checkEngine()
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`
const LONG = 300000

test('a HyperFrames shot renders to <name>.draft.mp4 with its key, parts and props, muted, at the draft size, and a second run keeps it', { skip, timeout: LONG }, () => {
  const { list, out } = video([{ name: 't', composition: 'TestCard', engine: 'hyperframes', props: { seconds: 1, heading: 'Hello' } }])
  const r = run(list)
  assert.equal(r.status, 0, r.stderr)
  const mp4 = path.join(out, 't.draft.mp4')
  // the timeline's fps (60 in the default config), one second of it
  const [size, rate, frames] = [probe(mp4, 'width,height'), probe(mp4, 'r_frame_rate'), Number(probe(mp4, 'nb_frames'))]
  assert.equal(size, '1280,720')
  const [n, d] = rate.split('/').map(Number)
  assert.equal(frames, n / d)
  assert.equal(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', mp4], { encoding: 'utf8' }).stdout.trim(), '', 'muted')
  assert.equal(fs.readFileSync(`${mp4}.key`, 'utf8').trim(), keysOf(list).t.draft)
  assert.equal(JSON.parse(fs.readFileSync(`${mp4}.parts.json`, 'utf8')).engine, 'hyperframes')
  assert.equal(JSON.parse(fs.readFileSync(`${mp4}.props.json`, 'utf8')).heading, 'Hello')
  assert.deepEqual(ls(out), ['t.draft.mp4', 't.draft.mp4.key', 't.draft.mp4.parts.json', 't.draft.mp4.props.json'])
  const t0 = fs.statSync(mp4).mtimeMs
  const again = run(list)
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout, /t: current, kept/)
  assert.equal(fs.statSync(mp4).mtimeMs, t0)
})

test('--still --at 0.5 writes <name>@0.5.draft.png, and a plain --still writes <name>.draft.png with its still key', { skip, timeout: LONG }, () => {
  const { list, out } = video([{ name: 't', composition: 'TestCard', engine: 'hyperframes', props: { seconds: 1, heading: 'Hello' } }])
  const at = run(list, ['--still', '--at', '0.5'])
  assert.equal(at.status, 0, at.stderr)
  assert.equal(probe(path.join(out, 't@0.5.draft.png'), 'width,height'), '1280,720')
  const plain = run(list, ['--still'])
  assert.equal(plain.status, 0, plain.stderr)
  assert.equal(probe(path.join(out, 't.draft.png'), 'width,height'), '1280,720')
  assert.equal(fs.readFileSync(path.join(out, 't.draft.png.key'), 'utf8').trim(), keysOf(list).t.still.draft)
  assert.deepEqual(ls(out), ['t.draft.png', 't.draft.png.key', 't@0.5.draft.png'])
})

test('a file: prop whose path has spaces and Cyrillic letters is linked into the project and drawn', { skip, timeout: LONG }, () => {
  const media = tmp('yt-hf-media-')
  const img = path.join(media, 'мой кадр 1.png')
  const made = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x00ff00:s=320x180', '-frames:v', '1', '-y', img])
  assert.equal(made.status, 0)
  const { list, out } = video([{ name: 'pic', composition: 'TestCard', engine: 'hyperframes', props: { seconds: 1, heading: 'Hello', image: `file:${img}` } }])
  const r = run(list, ['--still', '--at', '0.5'])
  assert.equal(r.status, 0, r.stderr)
  const [red, green, blue] = pixel(path.join(out, 'pic@0.5.draft.png'), 0.5, 0.6)
  assert.ok(green > 200 && red < 60 && blue < 60, `the picture is drawn in the middle of the frame (got ${red},${green},${blue})`)
})

test('editing a _shared file re-renders the scene that imports it and keeps the one that does not', { skip, timeout: LONG }, () => {
  const hf = scenes(
    { A: scene({ imports: "import { tint } from '../_shared/tint.mjs'", color: 'tint' }), B: scene({ color: "'#ff0000'" }) },
    { 'tint.mjs': "export const tint = '#00ff00'\n" },
  )
  const env = { YT_MOTION_HF_DIR: hf }
  const { list } = video(['A', 'B'].map(n => ({ name: n.toLowerCase(), composition: n, engine: 'hyperframes', props: { seconds: 0.5 } })))
  const first = run(list, [], env)
  assert.equal(first.status, 0, first.stderr)
  write(path.join(hf, '_shared', 'tint.mjs'), "export const tint = '#0000ff'\n")
  const second = run(list, [], env)
  assert.equal(second.status, 0, second.stderr)
  assert.match(second.stdout, /a: .*changed: code/)
  assert.match(second.stdout, /b: current, kept/)
})

test('a scene that writes the wrong size fails the size check, names the shot, and leaves no mp4 or key', { skip, timeout: LONG }, () => {
  const hf = scenes({ Small: scene({ w: '640', h: '360' }) })
  const { list, out } = video([{ name: 'small', composition: 'Small', engine: 'hyperframes', props: { seconds: 0.5 } }])
  const r = run(list, [], { YT_MOTION_HF_DIR: hf })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /small: the HyperFrames render is 640x360/)
  assert.match(r.stderr, /1280x720/)
  assert.deepEqual(ls(out).filter(f => /\.(mp4|key)$/.test(f)), [])
})

test('a broken composition fails, names the shot, and leaves no mp4 or key', { skip, timeout: LONG }, () => {
  const hf = scenes({ Broken: scene({ root: false }) })
  const { list, out } = video([{ name: 'broken', composition: 'Broken', engine: 'hyperframes', props: { seconds: 0.5 } }])
  const r = run(list, [], { YT_MOTION_HF_DIR: hf })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /broken: /)
  assert.deepEqual(ls(out).filter(f => /\.(mp4|key)$/.test(f)), [])
})

test('a Remotion shot and a HyperFrames shot in one list: --only renders just the named one, then both render and are kept', { skip, timeout: LONG }, () => {
  const { list, out } = video([
    { name: 'c', composition: 'Card', engine: 'remotion', props: { seconds: 0.5, title: 'Hi' } },
    { name: 't', composition: 'TestCard', engine: 'hyperframes', props: { seconds: 0.5, heading: 'Hello' } },
  ])
  const only = run(list, ['--only', 't'])
  assert.equal(only.status, 0, only.stderr)
  assert.deepEqual(ls(out).filter(f => f.endsWith('.mp4')), ['t.draft.mp4'])
  const all = run(list)
  assert.equal(all.status, 0, all.stderr)
  assert.match(all.stdout, /t: current, kept/)
  assert.deepEqual(ls(out).filter(f => f.endsWith('.mp4')), ['c.draft.mp4', 't.draft.mp4'])
  const k = keysOf(list)
  assert.equal(fs.readFileSync(path.join(out, 'c.draft.mp4.key'), 'utf8').trim(), k.c.draft)
  assert.equal(fs.readFileSync(path.join(out, 't.draft.mp4.key'), 'utf8').trim(), k.t.draft)
  assert.equal(probe(path.join(out, 'c.draft.mp4'), 'width,height'), '1280,720')
})

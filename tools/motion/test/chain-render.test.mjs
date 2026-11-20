// yt motion render --chain through the real CLI: refusals need no engine; the render tests use two flat-colour scenes and skip
// with the reason when the HyperFrames engine or its headless Chrome is missing. One tiny shot each, 0.7 s.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkEngine } from '../lib/hf.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const RENDER = path.join(here, '..', 'render.mjs')
const GSAP = path.join(here, '..', 'node_modules', 'gsap', 'dist', 'gsap.min.js')
const LONG = 240000

const made = []
const tmp = prefix => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))); made.push(d); return d }
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }

const flat = color => `import fs from 'node:fs'
export function build(props, ctx) {
  const html = '<!doctype html><html><head><meta charset="utf-8"><script src="./gsap.min.js"></script><style>html,body{margin:0}#root{position:relative;width:' + ctx.width + 'px;height:' + ctx.height + 'px;background:${color}}</style></head><body><div id="root" data-composition-id="root" data-width="' + ctx.width + '" data-height="' + ctx.height + '" data-start="0" data-duration="' + ctx.seconds + '" data-fps="' + ctx.fps + '"></div><script>window.__timelines=window.__timelines||{};const tl=gsap.timeline({paused:true});tl.to("#root",{opacity:1,duration:' + ctx.seconds + '},0);window.__timelines["root"]=tl</script></body></html>'
  return { files: { 'index.html': html, 'gsap.min.js': fs.readFileSync(${JSON.stringify(GSAP)}) } }
}
`

function video(shots) {
  const dir = tmp('yt-chain-render-')
  const out = path.join(dir, 'out')
  write(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') } }))
  const list = path.join(dir, 'motion.json')
  write(list, JSON.stringify({ out, shots }))
  const hf = tmp('yt-chain-scenes-')
  write(path.join(hf, 'Dark', 'scene.mjs'), flat('#101010'))
  write(path.join(hf, 'Light', 'scene.mjs'), flat('#f0f0f0'))
  return { dir, out, list, env: { YT_MOTION_HF_DIR: hf } }
}
const run = (list, args, env = {}) => spawnSync(process.execPath, [RENDER, list, ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
const probe = (file, entries) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', `stream=${entries}`, '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim()

const SHOTS = [
  { name: 'a', composition: 'Dark', engine: 'hyperframes', part: 'intro', props: { seconds: 0.7 } },
  { name: 'b', composition: 'Light', engine: 'hyperframes', part: 'intro', props: { seconds: 0.7 } },
  { name: 'c', composition: 'Dark', engine: 'hyperframes', part: 'later', props: { seconds: 0.7 } },
]

// ---------- no engine needed ----------

test('an unknown part stops and lists the known ones', () => {
  const v = video(SHOTS)
  const r = run(v.list, ['--part', 'nope', '--chain'], v.env)
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /no shot has part "nope"; known parts: intro, later/)
})

test('--chain needs a part or --only, and does not go with --final or --still', () => {
  const v = video(SHOTS)
  assert.match(run(v.list, ['--chain'], v.env).stderr, /needs --part <name> or --only/)
  assert.match(run(v.list, ['--chain', '--only', 'a', '--final'], v.env).stderr, /does not go with --final or --still/)
  assert.match(run(v.list, ['--chain', '--only', 'a', '--still'], v.env).stderr, /does not go with --final or --still/)
  assert.match(run(v.list, ['--only', 'a', '--full'], v.env).stderr, /--full only goes with --chain/)
})

test('a part that is not a word is refused before any render', () => {
  const v = video([{ ...SHOTS[0], part: '' }])
  assert.match(run(v.list, ['--only', 'a'], v.env).stderr, /a: part must be a non-empty word/)
})

test('a part field on shots leaves --keys as it was', () => {
  const v = video(SHOTS)
  const keys = run(v.list, ['--keys'], v.env)
  assert.equal(keys.status, 0, keys.stderr)
  assert.deepEqual(Object.keys(JSON.parse(keys.stdout)), ['a', 'b', 'c'])
})

// ---------- real renders ----------

const engine = checkEngine()
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`

test('--part intro --chain renders a quick 640x360 30 fps chain, keeps the shots on a second run, and writes nothing a build looks at', { skip, timeout: LONG }, () => {
  const v = video(SHOTS)
  const r = run(v.list, ['--part', 'intro', '--chain'], v.env)
  assert.equal(r.status, 0, r.stderr)
  const mp4 = path.join(v.out, 'chain', 'intro.quick.mp4')
  const sheet = path.join(v.out, 'chain', 'intro.quick-joins.png')
  assert.ok(r.stdout.includes(mp4) && r.stdout.includes(sheet), r.stdout)
  assert.equal(probe(mp4, 'width,height,r_frame_rate'), '640,360,30/1')
  assert.ok(fs.existsSync(sheet))
  // each shot is its own quick render, under quick/, 0.7 s = 21 frames of 30
  const one = path.join(v.out, 'quick', 'a.quick.mp4')
  assert.equal(probe(one, 'width,height,nb_frames'), '640,360,21')
  // nothing at the names a build looks for
  assert.deepEqual(fs.readdirSync(v.out).sort(), ['chain', 'quick'])
  // the dark to light join is a brightness jump, said as a warning, and the run still passes
  assert.match(r.stdout, /warning: a -> b: brightness jumps/)
  // a second run keeps both shots
  const again = run(v.list, ['--part', 'intro', '--chain'], v.env)
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout, /a: current, kept/)
  assert.match(again.stdout, /b: current, kept/)
})

test('a length that lands on a half frame at 30 fps is rounded to a whole frame', { skip, timeout: LONG }, () => {
  // 0.7167 s x 30 = 21.5 frames
  const v = video([{ ...SHOTS[0], props: { seconds: 0.7167 } }])
  const r = run(v.list, ['--only', 'a', '--chain'], v.env)
  assert.equal(r.status, 0, r.stderr)
  const frames = Number(probe(path.join(v.out, 'quick', 'a.quick.mp4'), 'nb_frames'))
  assert.ok(Number.isInteger(frames) && (frames === 21 || frames === 22), `frames ${frames}`)
  assert.equal(probe(path.join(v.out, 'chain', 'only.quick.mp4'), 'nb_frames'), String(frames))
})

test('a chain never touches cut.json or the preview', { skip, timeout: LONG }, () => {
  const v = video(SHOTS)
  write(path.join(v.dir, 'cut.json'), JSON.stringify({ name: 'C', beats: [] }))
  const before = fs.readFileSync(path.join(v.dir, 'cut.json'), 'utf8')
  const r = run(v.list, ['--only', 'a,b', '--chain'], v.env)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(fs.readFileSync(path.join(v.dir, 'cut.json'), 'utf8'), before)
  assert.equal(fs.existsSync(path.join(v.dir, 'video-out')) ? fs.readdirSync(path.join(v.dir, 'video-out')).filter(f => /preview|\.drp|resolve/i.test(f)).length : 0, 0)
})

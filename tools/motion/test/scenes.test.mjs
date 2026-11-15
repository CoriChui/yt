import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from '../../core/lib/project.mjs'
import { lengthOf, shotProps } from '../lib/shots.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const motion = join(here, '..')
const src = join(motion, 'src')
const read = f => readFileSync(join(src, f), 'utf8')
const files = dir => readdirSync(dir).flatMap(f => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]))
const { config } = loadConfig(null)

test('Root registers exactly the kept scenes, each sized from its props', () => {
  const root = read('Root.tsx')
  const ids = [...root.matchAll(/\['(\w+)', \w+,/g)].map(m => m[1])
  // KitPreview, the kit's look-at-it composition, was retired at stage 6: it is not ported to HyperFrames
  assert.deepEqual(ids.sort(), ['Card', 'Deck', 'Doodle', 'Focus', 'Lines', 'Notes', 'Picture', 'Quote', 'StandIn'])
  assert.equal(existsSync(join(src, 'kit', 'Preview.tsx')), false)
  assert.match(root, /calculateMetadata/)
  assert.match(root, /props\.format/)
})

test('no scene imports anything outside tools/motion, except the one reading-time rule the kit reads', () => {
  const shared = resolve(motion, '..', 'core', 'lib', 'reading.mjs')
  for (const f of files(src)) {
    for (const m of readFileSync(f, 'utf8').matchAll(/from '(\.[^']+)'/g)) {
      const target = resolve(dirname(f), m[1])
      assert.ok(target.startsWith(motion + '/') || target === shared, `${f} imports ${m[1]}`)
    }
  }
})

test('Focus has no label chips and no fixed frame size', () => {
  const f = read('Focus.tsx')
  assert.ok(!/chips|Pill|ChipKind/.test(f), 'no chips')
  assert.ok(!/\b(3840|2160)\b/.test(f), 'size comes from the composition')
})

test('scenes take their colours and fonts from the theme prop', () => {
  for (const f of ['Focus.tsx', 'Card.tsx']) assert.match(read(f), /useTheme\(theme\)/, f)
  assert.ok(!/#[0-9a-f]{6}/i.test(read('Card.tsx')), 'no colour literals in Card')
})

const GENERIC = ['Picture', 'Doodle', 'Lines', 'Quote', 'Deck', 'Notes']

test('the generic scenes take look and frame from props: the theme, no colour literals, no fixed frame size, no chips', () => {
  for (const c of GENERIC) {
    const f = read(`${c}.tsx`)
    assert.match(f, new RegExp(`export const ${c}\\b`), `${c} is exported under its composition name (the render key finds the scene by it)`)
    assert.match(f, /useTheme\(theme\)/, c)
    assert.ok(!/#[0-9a-f]{6}\b/i.test(f), `no colour literal in ${c}`)
    assert.ok(!/\b(3840|2160)\b/.test(f), `${c}: size comes from the composition`)
    assert.ok(!/chips|Pill|ChipKind|GapTag/.test(f), `${c}: no label chips`)
  }
  assert.ok(!/#[0-9a-f]{6}\b/i.test(read('parts.tsx')), 'no colour literal in the shared parts')
})

test('no scene or part names an episode: no console-game or vendor words', () => {
  const bad = new RegExp(['\\bROM\\b', 'cl' + 'aude'].join('|'), 'i')
  for (const f of files(src)) assert.ok(!bad.test(readFileSync(f, 'utf8')), f)
})

test('the look from config carries the hand face and the paper colours the Notes scene uses', () => {
  assert.equal(typeof config.look.motion.hand, 'string')
  for (const k of ['sheet', 'ink', 'graphite', 'rule']) assert.match(config.look.motion.paper[k], /^#[0-9a-f]{6}$/i, k)
  // the colour names that look.sketch and look.motion share mean the same thing in both
  for (const k of ['accent', 'match', 'fail', 'ink']) assert.ok(k in config.look.motion.colors && (k in config.look.sketch.colors || k in config.look.sketch), k)
})

test('a shot of a generic scene gets the theme, the frame and its props from the list, media kept as written', () => {
  const l = { shots: [{ name: 'q', composition: 'Quote', engine: 'remotion', props: { text: 'Words', who: 'Agent', source: 'a log', seconds: 4 } }] }
  const p = shotProps(l, l.shots[0], { config, cut })
  assert.equal(p.who, 'Agent')
  // a Remotion shot gets look.motion without the HyperFrames-only blue stage overlay (look.motion.hf)
  const { hf, ...remotionLook } = config.look.motion
  assert.deepEqual(p.theme, remotionLook)
  assert.equal(p.format.width, 1920)
})

const list = { defaults: { Card: { step: 0.6 } }, shots: [{ name: 'title', composition: 'Card', engine: 'remotion', beat: 3, props: { lines: [{ text: 'One page, one timer' }] } }] }
const cut = { fps: 30, width: 1920, height: 1080, beats: [{ label: 'Hook', placeholder: 3 }, { label: 'Clip', src: 'A', in: 0, dur: 4 }, { label: 'Title card', src: 'C', in: 0, dur: 3, speed: 1.5 }] }

test('shot props get the defaults, the theme from config and the frame from the cut list, without touching a scene\'s own video prop', () => {
  const p = shotProps(list, list.shots[0], { config, cut })
  assert.equal(p.step, 0.6)
  assert.deepEqual(p.format, { width: 1920, height: 1080, fps: 30 })
  assert.equal(shotProps(list, { ...list.shots[0], composition: 'Focus', props: { video: 'file:/m/clip.mp4' } }, { config, cut }).video, 'file:/m/clip.mp4')
  const { hf, ...remotionLook } = config.look.motion
  assert.deepEqual(p.theme, remotionLook)
  assert.equal(shotProps(list, list.shots[0], { config, cut: null }).format.fps, config.timeline.fps)
})

test('a shot takes its length from props.seconds, or its beat by number or label', () => {
  assert.equal(lengthOf(list.shots[0], {}, cut), 2)
  assert.equal(lengthOf({ name: 'x', beat: 'Hook' }, {}, cut), 3)
  assert.equal(lengthOf({ name: 'x', beat: 2 }, { seconds: 7 }, cut), 7)
  assert.throws(() => lengthOf({ name: 'x', beat: 9 }, {}, cut), /x: no beat 9/)
})

test('a shot length is the beat\'s timeline length: out, timecode strings, pad and frame rounding', () => {
  const c = { fps: 30, beats: [
    { label: 'Out', src: 'A', in: '1:00', out: '1:04' },
    { label: 'Timecode', src: 'A', in: '0:10', dur: '0:02.5' },
    { label: 'Padded', src: 'A', in: 10, dur: 2, pad: 0.5 },
    { label: 'Odd', src: 'A', in: 0, dur: 1, speed: 3 },
    { label: 'Broken', src: 'A', in: 'soon', dur: 2 },
  ] }
  assert.equal(lengthOf({ name: 'x', beat: 'Out' }, {}, c), 4)
  assert.equal(lengthOf({ name: 'x', beat: 'Timecode' }, {}, c), 2.5)
  assert.equal(lengthOf({ name: 'x', beat: 'Padded' }, {}, c), 2.5)
  assert.equal(lengthOf({ name: 'x', beat: 'Odd' }, {}, c), 10 / 30)
  assert.throws(() => lengthOf({ name: 'x', beat: 'Broken' }, {}, c), /x: beat Broken has no length/)
})

test('a shot keeps its own theme prop; the config look is only the default', () => {
  const own = { name: 'x', composition: 'Card', engine: 'remotion', props: { theme: { ink: 'red' } } }
  assert.deepEqual(shotProps(list, own, { config, cut }).theme, { ink: 'red' })
})

test('a HyperFrames theme key set to undefined keeps the config value', () => {
  const hf = { name: 'x', composition: 'Foo', engine: 'hyperframes', props: { theme: { font: undefined, ink: 'red' } } }
  const t = shotProps(list, hf, { config, cut }).theme
  assert.equal(t.font, config.look.motion.hf.font)
  assert.equal(t.ink, 'red')
})

test('importing check.mjs or render.mjs runs nothing', () => {
  for (const f of ['check.mjs', 'render.mjs']) {
    const r = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(join(motion, f))}).then(() => console.log('imported'))`], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stdout.trim(), 'imported', f)
  }
})

test('yt motion with no subcommand prints usage and exits 2', () => {
  const r = spawnSync(process.execPath, [join(motion, '..', 'yt', 'yt.mjs'), 'motion'], { encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: yt motion render/)
})

test('the phone check reads non-Latin card text: it is not readable unless OCR read it back', async () => {
  const { notRead } = await import('../check.mjs')
  assert.deepEqual(notRead(['ひみつの画面'], ['まったく別の文字列']), ['ひみつの画面'])
  assert.deepEqual(notRead(['ひみつの画面'], ['タイトル ひみつの画面']), [])
  assert.deepEqual(notRead(['Привет мир'], ['привет, мир']), [])
  assert.deepEqual(notRead(["It's done."], ['Its done']), [])
  assert.deepEqual(notRead(['One page, one timer'], ['nothing']), ['One page, one timer'])
})

test('src/ holds only Remotion code: no .mjs helper is left in src/ or src/kit/', () => {
  assert.deepEqual(files(src).filter(f => f.endsWith('.mjs')), [])
})

test('nothing in tools/motion/lib imports remotion, react or a .tsx file', () => {
  const lib = join(motion, 'lib')
  const bad = []
  for (const f of files(lib).filter(f => f.endsWith('.mjs'))) {
    const text = readFileSync(f, 'utf8')
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      if (/^(remotion|react)(\/|$)|^@remotion\/|\.tsx$/.test(m[1])) bad.push(`${f}: ${m[1]}`)
    }
  }
  assert.deepEqual(bad, [])
})

// The checks on a Short read the Short's own things: its stack plans (yt cut qa), its own claim file (yt cut honesty)
// and the per-beat type of its one Short shot (story, honesty, picture). Fixture shaped like a real two-Short video.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { loadConfig } from '../../core/lib/project.mjs'
import { beatShotItems } from '../../core/lib/beat-shots.mjs'
import { beatReadText } from '../../core/lib/reading.mjs'
import { listConfig } from '../../core/lib/short.mjs'
import { focusDir, focusFile } from '../focus.mjs'
import { layout, qa } from '../qa.mjs'
import { runClaims } from '../lib/claims-run.mjs'
import { honesty, shotText } from '../lib/honesty.mjs'
import { linePicture } from '../lib/picture.mjs'
import { analyzeCut } from '../lib/story-inputs.mjs'

const crop = (x) => ({ crop: [x, 400, 1920, 1700] })
const stackBeat = (label, voice, extra = {}) => ({
  label, scene: 'Side by side', shows: 'artifact', src: 'A', in: 0, dur: 6, evidence: 'render', mute: true, voice,
  frame: { mode: 'stack', top: crop(0), bottom: { src: 'B', in: 0, ...crop(1920) } }, ...extra,
})

// a video folder with a long cut (and its claim file) and one stack Short at shorts/side/
function video() {
  const dir = mkdtempSync(join(tmpdir(), 'yt-short-checks-'))
  const clip = join(dir, 'a.mp4')
  writeFileSync(clip, 'x')
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'sc', title: 'SC', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: join(dir, 'out') } }))
  writeFileSync(join(dir, 'cut.json'), JSON.stringify({ name: 'Long', fps: 30, width: 1920, height: 1080, media: { A: clip, B: clip }, beats: [
    { label: 'Long opener', src: 'A', in: 0, dur: 4, evidence: 'footage', voice: 'The long video opens here.' },
    { label: 'Long ending', src: 'A', in: 4, dur: 4, evidence: 'footage', voice: 'And it ends here.' },
  ] }))
  writeFileSync(join(dir, 'voice-claims.json'), JSON.stringify({
    'Long opener': [{ says: 'opens here', basis: 'observed', source: { file: 'cut.json', quote: 'Long opener' } }],
    'Long ending': [{ says: 'ends here', basis: 'observed', source: { file: 'cut.json', quote: 'Long ending' } }],
  }))
  const sdir = join(dir, 'shorts', 'side')
  mkdirSync(sdir, { recursive: true })
  const raw = { name: 'Side', fps: 30, width: 1080, height: 1920, media: { A: clip, B: clip }, short: { from: '../../cut.json', fromStamp: 'x' }, beats: [
    stackBeat('Real and ours', 'Now look from above. 2 totally different cities.'),
    stackBeat('Labelled maps', 'Its own Rome, in the Rome style.', { evidence: 'illustration', in: 6 }),
  ] }
  const file = join(sdir, 'cut.json')
  writeFileSync(file, JSON.stringify(raw))
  writeFileSync(join(sdir, 'motion.json'), JSON.stringify({ cut: 'cut.json', shots: [{ name: 'short', composition: 'Short', idea: 'Real above, ours below.', props: { beats: {
    1: { type: [{ text: 'FROM ABOVE', at: 0 }, { text: '2 CITIES', at: 1.4, role: 'accent' }] },
    2: { type: [{ text: 'ITS OWN ROME', at: 0.2 }, { text: 'ILLUSTRATION', at: 1.9 }] },
  } } }] }))
  const config = listConfig(loadConfig(dir).config, { root: dir, file })
  return { dir, file, raw, config, shots: [{ name: 'short', composition: 'Short', props: { beats: {
    1: { type: [{ text: 'FROM ABOVE', at: 0 }, { text: '2 CITIES', at: 1.4, role: 'accent' }] },
    2: { type: [{ text: 'ITS OWN ROME', at: 0.2 }, { text: 'ILLUSTRATION', at: 1.9 }] },
  } } }] }
}

// a panel plan as yt cut focus writes it for a stack (Stack props top and bottom)
const sample = (t, cam = { s: 1, tx: 0, ty: 0 }) => ({ t, target: null, seen: false, blur: [], hide: [], cam })
const panel = (samples) => ({ fit: { x: 0, y: 0, w: 2160, h: 1215 }, rate: 1, seconds: 6, samples, mute: true, reframe: { mode: 'crop', windows: [{ t: 0, x: 0, y: 400, w: 1920, h: 1700, move: false }], upscale: 0.56, found: true, sharp: false } })

test('yt cut qa reads a stack beat plan by panel: no crash, and a bottom panel glitch is named on its panel', async () => {
  const { dir, file, raw, config } = video()
  try {
    const lay = layout({ raw, config })
    const focus = focusDir(config)
    mkdirSync(focus, { recursive: true })
    const shots = lay.beats.map((b, i) => ({
      name: basename(focusFile(focus, b.b), '.mp4'),
      props: { top: panel([sample(0), sample(0.5), sample(1)]), bottom: panel(i === 0 ? [sample(0), sample(0.5, null), sample(1)] : [sample(0), sample(0.5)]), rule: { y: 958, h: 4 } },
    }))
    writeFileSync(join(focus, 'shots.json'), JSON.stringify({ shots }))
    const r = await qa({ root: dir, config, file, raw }, { beats: [1, 2], layoutOnly: true })
    const scale = r.flags.filter((f) => f.rule === 'camera-scale')
    assert.ok(scale.length >= 1, JSON.stringify(r.flags))
    assert.ok(scale.every((f) => f.beat === 1 && /bottom panel/.test(f.evidence)), JSON.stringify(scale))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a Short reads its own claim file, never the long video\'s; with none it is checked like a long cut with none', () => {
  const { dir, raw, config } = video()
  try {
    assert.equal(config.voice.claims, 'shorts/side/voice-claims.json')
    const none = runClaims(dir, config, raw)
    assert.deepEqual(none.errors.filter((e) => /no voice line/.test(e)), [], none.errors.join('\n'))
    assert.deepEqual(none.claims, {})
    writeFileSync(join(dir, 'shorts/side/voice-claims.json'), JSON.stringify({ 'Gone beat': [{ says: 'x', basis: 'observed', source: { file: 'cut.json', quote: 'Long' } }] }))
    const own = runClaims(dir, config, raw)
    assert.deepEqual(own.errors, ['Gone beat: no voice line for this beat, but the claim file has claims for it'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a Short shot\'s per-beat type is that beat\'s shot text, and only that beat\'s', () => {
  const { shots } = video()
  assert.match(shotText(shots, 1), /2 CITIES/)
  assert.doesNotMatch(shotText(shots, 1), /ROME/)
  assert.match(shotText(shots, 2), /ITS OWN ROME/)
  assert.equal(shotText(shots, 3), '')
  // the long cut's way still holds: a shot that names its beat by number or by the start of its label
  const long = [{ name: 'card', beat: 2, props: { heading: 'BY NUMBER' } }, { name: 'end', beat: 'Long end', props: { heading: 'BY LABEL' } }]
  const beats = [{ label: 'Long opener' }, { label: 'Middle' }, { label: 'Long ending' }]
  assert.equal(shotText(long, 2, { beats }), 'BY NUMBER')
  assert.equal(shotText(long, 3, { beats }), 'BY LABEL')
  // a graphic beat of a Short reads its type for reading time
  assert.equal(beatReadText({ type: 'graphic' }, 1, shots), 'FROM ABOVE 2 CITIES')
})

test('story, honesty and picture count a Short\'s type as on screen', () => {
  const { dir, file, raw, config, shots } = video()
  try {
    const story = analyzeCut(raw, { config, file, root: dir }).result.findings.filter((f) => f.rule === 'number-without-picture')
    assert.deepEqual(story, [], JSON.stringify(story))
    assert.deepEqual(honesty(raw, { config, shots }), [])
    const ocrByBeat = { 1: '', 2: '' }
    assert.deepEqual(linePicture(raw, { config, shots, ocrByBeat, portrait: true }), [])
    // without the type, the same lines are not on screen (the check still bites)
    const bare = linePicture(raw, { config, shots: [], ocrByBeat, portrait: true })
    assert.ok(bare.some((p) => /said but not on screen: 2/.test(p)) && bare.some((p) => /named but not on screen: Rome/.test(p)), bare.join('\n'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('yt cut qa word rules read a Short\'s type beat by beat', async () => {
  const { dir, file, raw, config } = video()
  try {
    const cfg = { ...config, story: { ...config.story, bannedWords: ['cities'] } }
    const r = await qa({ root: dir, config: cfg, file, raw }, { beats: [1, 2], layoutOnly: true })
    const words = r.flags.filter((f) => ['illustration-label', 'banned-design-word'].includes(f.rule))
    // beat 2's type says ILLUSTRATION; the banned word is in beat 1's type only
    assert.deepEqual(words.map((f) => [f.rule, f.beat]), [['banned-design-word', 1]], JSON.stringify(words))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const items = beatShotItems([{ name: 'short', composition: 'Short', props: { beats: { 2: { type: [{ text: 'TWO' }] }, 9: { type: [] } } } }, { name: 'card', beat: 1, props: {} }], [{ label: 'a' }, { label: 'b' }])
  assert.deepEqual(items.map((x) => [x.beat, x.shot.name, x.shot.props]), [[2, 'short', { type: [{ text: 'TWO' }] }], [1, 'card', {}]])
})

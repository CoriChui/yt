import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { createHash } from 'node:crypto'

import { beatHashes, cutHash, musicHash } from '../lib/cut-hash.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const sample = JSON.parse(readFileSync(join(here, '..', '..', '..', 'sample', 'cut.json'), 'utf8'))
const edit = (fn) => {
  const c = structuredClone(sample)
  fn(c)
  return c
}

test('the fingerprint reads times the way the cut list does: 4 and "0:04" are the same', () => {
  const h = cutHash(sample)
  assert.equal(cutHash(edit((c) => { c.beats[1].in = '0:01'; c.beats[1].dur = '0:04' })), h)
  assert.equal(cutHash(edit((c) => { c.beats[1].out = 5; delete c.beats[1].dur })), h, 'out 5 is dur 4 from 1')
  assert.equal(cutHash(edit((c) => { c.beats[1].speed = 1; c.beats[1].mute = false; c.beats[1].pad = 0 })), h, 'defaults written out')
  assert.equal(cutHash(edit((c) => { c.beats[1].voice = '  It counts down,\n one second at a time. ' })), h, 'spacing in the voice line')
  assert.notEqual(cutHash(edit((c) => { c.beats[1].pad = 0.5 })), h, 'a pad moves the source start')
  assert.notEqual(cutHash(edit((c) => { c.beats[1].mute = true })), h)
})

test('the fingerprint sees the media file, a placeholder slate, the music and the linked motion shot', () => {
  const h = cutHash(sample)
  assert.notEqual(cutHash(edit((c) => { c.media.A = '~/Movies/yt/sample/fixtures/other.mp4' })), h, 'another recording under the same key')
  const ph = edit((c) => { c.beats.push({ scene: 'S04', label: 'Later', placeholder: 2, note: 'the bell' }) })
  const hp = cutHash(ph)
  assert.notEqual(cutHash(edit((c) => { c.beats.push({ scene: 'S04', label: 'Later', placeholder: 2, note: 'the bells' }) })), hp, 'the slate draws the note')
  assert.notEqual(cutHash(edit((c) => { c.beats.push({ scene: 'S05', label: 'Later', placeholder: 2, note: 'the bell' }) })), hp, 'the slate draws the scene')
  assert.notEqual(cutHash(edit((c) => { c.beats.push({ scene: 'S04', label: 'Sooner', placeholder: 2, note: 'the bell' }) })), hp, 'the slate draws the label')
  assert.notEqual(cutHash(edit((c) => { c.music = [{ src: 'A', from: 1, gain: -8 }] })), h, 'a music bed')
  const motion = { defaults: { Card: { size: 1 } }, shots: [{ name: 'title', composition: 'Card', beat: 'Title', props: { lines: [{ text: 'One' }] } }] }
  const withShot = cutHash(sample, { motion })
  assert.notEqual(withShot, h)
  const changed = structuredClone(motion)
  changed.shots[0].props.lines[0].text = 'Two'
  const before = beatHashes(sample, { motion })
  const after = beatHashes(sample, { motion: changed })
  assert.deepEqual(after.map((x, i) => x === before[i]), [true, true, false], 'the shot is matched to beat 3 by its label')
  const defaults = structuredClone(motion)
  defaults.defaults.Card.size = 2
  assert.notEqual(cutHash(sample, { motion: defaults }), withShot, 'the composition defaults are drawn too')
})

test('labels, notes, at and shot on a footage beat do not count', () => {
  const h = cutHash(sample)
  assert.equal(cutHash(edit((c) => { c.beats[0].at = 0.5; c.beats[0].shot = 'x'; c.beats[0].label = 'Renamed'; c.beats[0].note = 'moved' })), h)
  assert.equal(beatHashes(sample).length, sample.beats.length)
})

test('the music hash of a cue without underVoice is the shape it had before underVoice existed', () => {
  // beat 1 carries no tag here: a dynamic cue (the default) also hashes the tags of the beats under it
  const cut = edit((c) => { delete c.beats[0].shows; c.music = [{ src: 'A', from: 1, gain: -8 }] })
  const old = [{ fadeIn: 0.5, fadeOut: 1, from: 1, gain: -8, inSec: 0, src: cut.media.A.replace(/^~/, process.env.HOME), to: null }]
  const want = createHash('sha256').update(JSON.stringify(old)).digest('hex').slice(0, 16)
  assert.equal(musicHash(cut), want)
  assert.equal(musicHash(edit((c) => { delete c.beats[0].shows; c.music = [{ src: 'A', from: 1, gain: -8, underVoice: false }] })), want)
})

test('underVoice true changes the music hash', () => {
  const plain = musicHash(edit((c) => { c.music = [{ src: 'A', from: 1, gain: -8 }] }))
  assert.notEqual(musicHash(edit((c) => { c.music = [{ src: 'A', from: 1, gain: -8, underVoice: true }] })), plain)
})

test('a broken cut still has a fingerprint, and never throws', () => {
  const broken = edit((c) => { c.beats[0].src = 'nope'; c.beats[1].in = 'x:y'; c.music = 'loud' })
  assert.equal(typeof cutHash(broken), 'string')
  assert.equal(beatHashes(broken).length, 3)
})

test('voiceAt counts once it is set: where the voice starts is something the viewer hears', () => {
  const h = cutHash(edit((c) => { delete c.beats[1].voiceAt }))
  assert.notEqual(cutHash(edit((c) => { c.beats[1].voiceAt = 0.25 })), h)
  assert.notEqual(cutHash(edit((c) => { c.beats[1].voiceAt = 0.25 })), cutHash(edit((c) => { c.beats[1].voiceAt = 0.5 })))
})

test('a motion shot with no engine, "hyperframes" or the retired "remotion" has one fingerprint, and it is not the one a Remotion render had', (t) => {
  const motion = { defaults: { Card: { size: 1 } }, shots: [{ name: 'title', composition: 'Card', beat: 'Title', props: { lines: [{ text: 'One' }] } }] }
  // a media path is hashed with ~ expanded, so the pinned values below need one fixed home folder
  const home = process.env.HOME
  process.env.HOME = '/Users/someone'
  t.after(() => { process.env.HOME = home })
  // the hashes this cut and list had when the shot was drawn by Remotion: an approval made then must read as stale now.
  // Beat 2 is a footage beat with fx: it carries its Focus engine since Focus moved to HyperFrames (was 736d5cb60c3d6846).
  const REMOTION_BEFORE = ['4692c7adeff44e83', '565d5b437a4efdac', 'ff81a0f8f2a57a92']
  const none = beatHashes(sample, { motion })
  assert.deepEqual(none.map((x, i) => x === REMOTION_BEFORE[i]), [true, true, false], 'only the beat with the shot changed, it no longer matches the old hash')
  const said = structuredClone(motion)
  said.shots[0].engine = 'remotion'
  assert.deepEqual(beatHashes(sample, { motion: said }), none, '"engine": "remotion" is drawn by HyperFrames now, so it is hashed as hyperframes and the old approval is stale')
  const hf = structuredClone(motion)
  hf.shots[0].engine = 'hyperframes'
  assert.deepEqual(beatHashes(sample, { motion: hf }), none, '"hyperframes" written out is the same as no engine')
  assert.equal(none[2], 'fa5199dcdbe70938', 'pinned: the HyperFrames fingerprint of this beat')
  assert.equal(cutHash(sample, { motion }), cutHash(sample, { motion: said }), 'the whole-cut fingerprint is the same too')
})

test('a footage beat with fx carries its Focus engine, so a Focus approval goes stale when the picture moves to HyperFrames; a beat without fx keeps its fingerprint', () => {
  const cut = { media: { a: '/m/rec.mov' }, beats: [{ src: 'a', in: 4, dur: 3, fx: { zoom: true, target: 'npm test' } }, { src: 'a', in: 8, dur: 2 }] }
  // the fingerprints these two beats had before Focus could render on HyperFrames
  const before = ['329de217552f9902', '22a4e7c7b26c8ab0']
  const now = beatHashes(cut)
  assert.notEqual(now[0], before[0], 'the Focus beat changed engine, so its approval is stale')
  assert.equal(now[1], before[1], 'a beat with no fx keeps its fingerprint')
  const said = structuredClone(cut)
  said.beats[0].fx.engine = 'remotion'
  const hf = structuredClone(cut)
  hf.beats[0].fx.engine = 'hyperframes'
  assert.deepEqual(beatHashes(said), beatHashes(hf), 'an fx that says remotion is hashed as hyperframes')
  assert.deepEqual(beatHashes(hf), now, 'and as an fx with no engine, so deleting the engine line as the note says keeps the approval')
  assert.notEqual(beatHashes(said)[0], before[0], 'and so an approval made when Remotion drew it is stale')
  assert.equal(beatHashes(said)[1], now[1])
})

test('a section that makes a shot print the 06 rules changes that beat, and nothing else changes the fingerprint', () => {
  const cut = (sections = {}) => ({ media: { A: '/m/a.mp4' }, beats: ['Hook', 'Title', 'Steps'].map((label, i) => ({ label, src: 'A', in: 0, dur: 2, ...(sections[i] ? { section: sections[i] } : {}) })) })
  const motion = { shots: [{ name: 'title', composition: 'Card', beat: 2, props: { lines: [{ text: 'x' }] } }] }
  const plain = beatHashes(cut(), { motion })
  // a section on a beat no shot prints on: old fingerprints stay
  assert.deepEqual(beatHashes(cut({ 2: 'later' }), { motion }), plain)
  // the shot's beat starts a section: its rules appear, so that beat reads as changed
  const ruled = beatHashes(cut({ 1: 'one' }), { motion })
  assert.notEqual(ruled[1], plain[1])
  assert.deepEqual([ruled[0], ruled[2]], [plain[0], plain[2]])
  // a section starting earlier makes the same shot the first of it: the same rules, the same fingerprint
  assert.deepEqual(beatHashes(cut({ 0: 'one' }), { motion })[1], ruled[1])
})

test('the level of a beat\'s own sound is in the fingerprint once set', () => {
  const h = cutHash(sample)
  for (const key of ['gain', 'fadeIn', 'fadeOut']) assert.notEqual(cutHash(edit((c) => { c.beats[1][key] = key === 'gain' ? -6 : 1 })), h, key)
})

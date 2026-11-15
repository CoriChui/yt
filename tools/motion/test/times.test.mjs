import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startsFor } from '../lib/kit/timing.mjs'
import { shotProps } from '../lib/shots.mjs'
import { tokensFromConfig } from '../lib/kit/tokens.mjs'
import { loadConfig } from '../../core/lib/project.mjs'

const { config } = loadConfig(null)
const T = [{ word: 'Open', at: 0.2 }, { word: 'the', at: 0.5 }, { word: 'file', at: 0.7 }, { word: 'and', at: 1.1 }, { word: 'read', at: 1.3 }, { word: 'it', at: 1.6 }]

test('startsFor: each scene word takes the start of the spoken word it matches, in order, ignoring case and punctuation', () => {
  assert.deepEqual(startsFor('Open the file', T).starts, [0.2, 0.5, 0.7])
  assert.deepEqual(startsFor('read, it.', T).starts, [1.3, 1.6])
  assert.deepEqual(startsFor('FILE', T).starts, [0.7])
})

test('startsFor: a word that was not heard has no start, and a scene never steps back in the voice', () => {
  assert.deepEqual(startsFor('Open the cache file', T).starts, [0.2, 0.5, undefined, 0.7])
  const a = startsFor('Open the', T)
  const b = startsFor('file and', T, a.next)
  assert.deepEqual(b.starts, [0.7, 1.1])
  assert.deepEqual(startsFor('read open', T).starts, [1.3, undefined])
})

test('startsFor: no times at all gives no starts, so the scene keeps its own steps', () => {
  assert.deepEqual(startsFor('Open the file', undefined).starts, [undefined, undefined, undefined])
  assert.deepEqual(startsFor('Open the file', []).starts, [undefined, undefined, undefined])
})

test('shotProps passes the kit tokens from config and the backdrop rides in the theme', () => {
  const l = { shots: [{ name: 'a', composition: 'Lines', engine: 'remotion', props: { lines: [{ text: 'x' }] } }] }
  const p = shotProps(l, l.shots[0], { config, cut: null })
  assert.deepEqual(p.tokens, tokensFromConfig(config.motion))
  assert.equal(p.theme.backdrop.shotHeight, 0.92)
})

test('shotProps reads the word hand-off for the shot, and a shot with its own times keeps them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'times-'))
  mkdirSync(join(dir, 'audio'))
  writeFileSync(join(dir, 'audio', 'word-times.json'), JSON.stringify({ voice: 'draft', shots: { a: { beat: 1, times: T } } }))
  const cfg = { ...config, paths: { ...config.paths, output: dir } }
  const l = { shots: [{ name: 'a', composition: 'Lines', props: {} }, { name: 'b', composition: 'Lines', props: {} }, { name: 'c', composition: 'Lines', props: { times: [{ word: 'x', at: 1 }] } }] }
  assert.deepEqual(shotProps(l, l.shots[0], { config: cfg, cut: null }).times, T)
  assert.equal(shotProps(l, l.shots[1], { config: cfg, cut: null }).times, undefined)
  assert.deepEqual(shotProps(l, l.shots[2], { config: cfg, cut: null }).times, [{ word: 'x', at: 1 }])
})

test('shotProps: a HyperFrames shot with a partial theme gets it merged over look.motion; a Remotion shot keeps its theme as given', () => {
  const theme = { colors: { ink: '#ffffff' } }
  const l = { shots: [{ name: 'a', engine: 'hyperframes', composition: 'Card', props: { theme } }, { name: 'b', composition: 'Card', engine: 'remotion', props: { theme } }, { name: 'c', engine: 'hyperframes', composition: 'Card', props: {} }] }
  const hf = shotProps(l, l.shots[0], { config, cut: null }).theme
  assert.equal(hf.colors.ink, '#ffffff')
  // the rest is look.motion with the 06 stage overlay (look.motion.hf) laid over it
  const { hf: overlay, ...base } = config.look.motion
  assert.equal(hf.colors.accent, overlay.colors.accent)
  assert.deepEqual(hf.backdrop, { ...base.backdrop, ...overlay.backdrop })
  assert.equal(config.look.motion.colors.ink, '#ece6da')
  assert.deepEqual(shotProps(l, l.shots[1], { config, cut: null }).theme, theme)
  const plain = shotProps(l, l.shots[2], { config, cut: null }).theme
  assert.equal(plain.colors.ink, overlay.colors.ink)
  assert.equal(plain.font, overlay.font)
  assert.ok(!('hf' in plain) && !('why' in plain))
})

// the 06 stage overlay (look.motion.hf, owner pick 2026-11-15): HyperFrames kit shots only
const shotOf = (engine, composition = 'Card', theme) => ({ name: 's', composition, ...(engine ? { engine } : {}), props: { lines: [{ text: 'x' }], ...(theme ? { theme } : {}) } })
const propsOf = (shot, cfg = config) => shotProps({ shots: [shot] }, shot, { config: cfg, cut: null })
const withHf = hf => {
  const motion = { ...config.look.motion }
  if (hf === undefined) delete motion.hf
  else motion.hf = hf
  return { ...config, look: { ...config.look, motion } }
}

test('a HyperFrames shot gets look.motion.hf over look.motion, then its own theme on top', () => {
  const p = propsOf(shotOf('hyperframes'))
  assert.equal(p.theme.colors.ink, '#f2f2f2')
  assert.equal(p.theme.colors.bg, '#101010')
  assert.equal(p.theme.backdrop.centre, '#101010')
  assert.equal(p.theme.shadow, null)
  assert.equal(p.theme.backdrop.shotHeight, 0.92)
  assert.equal(p.theme.font, config.look.motion.hf.font)
  assert.ok(!('hf' in p.theme))
  assert.equal(propsOf(shotOf('hyperframes', 'Card', { colors: { ink: '#000000' } })).theme.colors.ink, '#000000')
})

test('a shot with no engine is a HyperFrames shot: it gets the 06 overlay and the overlay grain', () => {
  const p = propsOf(shotOf(null))
  assert.equal(p.theme.colors.ink, '#f2f2f2')
  assert.equal(p.tokens.grain, 0)
  assert.deepEqual(p.theme, propsOf(shotOf('hyperframes')).theme)
})

test('a Remotion shot never sees look.motion.hf, so its props are as before the overlay', () => {
  const p = propsOf(shotOf('remotion'))
  assert.equal(p.theme.colors.ink, '#ece6da')
  assert.ok(!('hf' in p.theme))
  assert.deepEqual(p.theme, propsOf(shotOf('remotion'), withHf(undefined)).theme)
})

test('IntoTheScreen keeps the part A look: the overlay is for the kit shots', () => {
  const p = propsOf(shotOf('hyperframes', 'IntoTheScreen'))
  assert.equal(p.theme.colors.ink, '#ece6da')
  assert.equal(p.theme.backdrop.centre, config.look.motion.backdrop.centre)
  assert.ok(!('hf' in p.theme))
})

test('without look.motion.hf a HyperFrames shot gets the part A look, with no error', () => {
  for (const cfg of [withHf({}), withHf(undefined)]) assert.equal(propsOf(shotOf('hyperframes'), cfg).theme.colors.ink, '#ece6da')
})

test('a HyperFrames kit shot has no grain unless its look says so; a Remotion shot keeps the config grain', () => {
  assert.equal(config.motion.grain, 0.02)
  assert.equal(propsOf(shotOf('hyperframes')).tokens.grain, 0)
  assert.equal(propsOf(shotOf('remotion')).tokens.grain, 0.02)
  assert.equal(propsOf(shotOf('hyperframes', 'IntoTheScreen')).tokens.grain, 0.02)
  assert.equal(propsOf(shotOf('hyperframes'), withHf({})).tokens.grain, 0.02)
  assert.ok(!('grain' in propsOf(shotOf('hyperframes')).theme))
  const own = { ...shotOf('hyperframes'), props: { lines: [{ text: 'x' }], tokens: { grain: 0.03 } } }
  assert.equal(propsOf(own).tokens.grain, 0.03)
})

test('the hf overlay grain wins for a HyperFrames kit shot with its own tokens or with motion.tokens.grain; a shot that names grain itself keeps it', () => {
  const withTokens = { ...shotOf('hyperframes'), props: { lines: [{ text: 'x' }], tokens: { stagger: { voiceLead: 0.1 } } } }
  const p = propsOf(withTokens)
  assert.equal(p.tokens.grain, 0, 'shot tokens without grain')
  assert.equal(p.tokens.stagger.voiceLead, 0.1, 'and its own numbers stay')
  const channel = { ...config, motion: { ...config.motion, tokens: { grain: 0.04 } } }
  assert.equal(propsOf(shotOf('hyperframes'), channel).tokens.grain, 0, 'motion.tokens.grain')
  assert.equal(propsOf(shotOf('remotion'), channel).tokens.grain, 0.04, 'Remotion keeps the channel grain')
  assert.equal(propsOf(shotOf('hyperframes', 'IntoTheScreen'), channel).tokens.grain, 0.04, 'IntoTheScreen too')
  // the video turns grain on in the look itself
  const on = withHf({ ...config.look.motion.hf, grain: 0.03 })
  assert.equal(propsOf(shotOf('hyperframes'), on).tokens.grain, 0.03)
  assert.equal(propsOf(withTokens, on).tokens.grain, 0.03)
  const own = { ...shotOf('hyperframes'), props: { lines: [{ text: 'x' }], tokens: { grain: 0.03 } } }
  assert.equal(propsOf(own).tokens.grain, 0.03)
})

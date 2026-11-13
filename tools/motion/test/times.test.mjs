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
  const l = { shots: [{ name: 'a', composition: 'Lines', props: { lines: [{ text: 'x' }] } }] }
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
  const l = { shots: [{ name: 'a', engine: 'hyperframes', composition: 'Card', props: { theme } }, { name: 'b', composition: 'Card', props: { theme } }, { name: 'c', engine: 'hyperframes', composition: 'Card', props: {} }] }
  const hf = shotProps(l, l.shots[0], { config, cut: null }).theme
  assert.equal(hf.colors.ink, '#ffffff')
  assert.equal(hf.colors.accent, config.look.motion.colors.accent)
  assert.deepEqual(hf.backdrop, config.look.motion.backdrop)
  assert.equal(config.look.motion.colors.ink, '#ece6da')
  assert.deepEqual(shotProps(l, l.shots[1], { config, cut: null }).theme, theme)
  assert.deepEqual(shotProps(l, l.shots[2], { config, cut: null }).theme, config.look.motion)
})

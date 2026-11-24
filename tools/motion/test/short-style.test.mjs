import { test } from 'node:test'
import assert from 'node:assert/strict'

import { loadConfig } from '../../core/lib/project.mjs'
import { NO_STYLE, kitOf, styleCss, styleOf, styleProblems, wordSlot } from '../lib/short-style.mjs'
import { plainStyle, steppedStyle } from './helpers/styles.mjs'

const defaults = loadConfig(null).config
const withStyle = (style) => ({ ...defaults, shorts: { ...defaults.shorts, style } })

test('both fixture styles are valid styles', () => {
  assert.deepEqual(styleProblems(plainStyle()), [])
  assert.deepEqual(styleProblems(steppedStyle()), [])
})

test('a style names its problems: a face that is not embedded, a colour that is not #rrggbb, a weight the face lacks', () => {
  const s = plainStyle()
  s.face.family = 'Comic Sans'
  assert.match(styleProblems(s).join('\n'), /shorts\.style\.face\.family is "Comic Sans": a HyperFrames shot draws only the embedded faces/)
  const c = plainStyle()
  c.palette.ink = 'red'
  assert.match(styleProblems(c).join('\n'), /\/shorts\/style\/palette\/ink must match pattern/)
  const w = steppedStyle()
  w.face.weight = 900
  assert.match(styleProblems(w).join('\n'), /shorts\.style\.face\.weight is 900; JetBrains Mono runs 100 to 800/)
  const e = plainStyle()
  e.entrance = 'bounce'
  assert.match(styleProblems(e).join('\n'), /\/shorts\/style\/entrance must be equal to one of the allowed values/)
  const r = plainStyle()
  r.captions.role = 'gold'
  assert.match(styleProblems(r).join('\n'), /\/shorts\/style\/captions\/role must be equal to one of the allowed values/)
})

test('the defaults hold no style; a Short asks for one in one sentence', () => {
  assert.equal(defaults.shorts.style, undefined)
  assert.throws(() => styleOf(defaults), (e) => e.message === NO_STYLE)
  assert.equal(NO_STYLE, 'this video has no shorts.style; a Short takes its look from the video\'s own style. Run the style bakeoff (skills/shorts/SKILL.md, step 2) and put the owner\'s pick in video.json shorts.style')
  assert.equal(styleOf(withStyle(plainStyle())).name, 'plain (test fixture)')
  const bad = plainStyle()
  bad.palette.ink = 'red'
  assert.throws(() => styleOf(withStyle(bad)), /palette\/ink/)
})

test('the kit geometry sits in config shorts.kit, with a why, and no look in it', () => {
  const kit = kitOf(defaults)
  assert.deepEqual(kit.column, { x0: 68, x1: 886 })
  assert.deepEqual(kit.wordSlot, { y0: 300, y1: 440 })
  assert.equal(kit.panelTop, 470)
  assert.equal(kit.sizeCap, 188)
  assert.equal(kit.minTextPx, 36)
  assert.equal(kit.standInMaxSec, 4)
  assert.deepEqual(kit.spine, { y: 300, h: 26, gap: 8 })
  assert.ok(defaults.shorts.why.kit)
  assert.ok(defaults.shorts.why.qa)
  assert.doesNotMatch(JSON.stringify(kit), /#[0-9a-f]{6}|family|ease/i)
})

test('with a spine the word slot starts under it', () => {
  const kit = kitOf(defaults)
  assert.deepEqual(wordSlot(kit), { y0: 300, y1: 440 })
  assert.deepEqual(wordSlot(kit, { spine: true }), { y0: 342, y1: 440 })
})

test('the QA thresholds sit in config shorts.qa', () => {
  const qa = defaults.shorts.qa
  assert.equal(qa.voiceStartSec, 0.3)
  assert.equal(qa.illustrationWarnSec, 4)
  assert.equal(qa.illustrationErrorSec, 6)
  assert.equal(qa.footageShare, 0.5)
  assert.equal(qa.artifactShare, 0.3)
  assert.equal(qa.heroShare, 0.33)
  assert.equal(qa.holdSec, 0.5)
  assert.equal(qa.minMbps, 8)
  assert.deepEqual(qa.whiteFlash, { luma: 200, share: 0.2 })
})

test('styleCss writes one variable per palette role and the face rule', () => {
  const css = styleCss(plainStyle())
  for (const role of ['stage', 'ink', 'dim', 'accent', 'panel', 'line', 'pass', 'fail']) assert.match(css, new RegExp(`--s-${role}:#`))
  assert.match(css, /--s-face:'Inter'/)
  assert.match(css, /--s-weight:700/)
  assert.match(css, /--s-backdrop-centre:#151b21/)
  assert.doesNotMatch(styleCss(plainStyle()), /stretch/)
  const st = steppedStyle()
  st.face = { family: 'Martian Mono', weight: 700, advance: 0.75, lineBox: 1, capsOffset: 0.1, stretch: 112.5 }
  assert.deepEqual(styleProblems(st), [])
  assert.match(styleCss(st), /--s-stretch:112\.5%/)
})

test('typeShadow is optional and checked by the schema', async () => {
  const { styleProblems } = await import('../lib/short-style.mjs')
  const { plainStyle } = await import('./helpers/styles.mjs')
  const plain = plainStyle()
  assert.deepEqual(styleProblems(plain), [])
  assert.deepEqual(styleProblems({ ...plain, typeShadow: { blur: 28, dy: 4, opacity: 0.4 } }), [])
  assert.ok(styleProblems({ ...plain, typeShadow: { blur: 28, dy: 4 } }).length > 0)
  assert.ok(styleProblems({ ...plain, typeShadow: { blur: 28, dy: 4, opacity: 0.4, spread: 2 } }).length > 0)
})

test('typePlate is optional, needs every key, and is checked by the schema', async () => {
  const { styleProblems } = await import('../lib/short-style.mjs')
  const { plainStyle } = await import('./helpers/styles.mjs')
  const plain = plainStyle()
  const ok = { opacity: 0.85, padX: 24, padY: 10, radius: 8 }
  assert.deepEqual(styleProblems({ ...plain, typePlate: ok }), [])
  for (const k of Object.keys(ok)) assert.ok(styleProblems({ ...plain, typePlate: { ...ok, [k]: undefined } }).length > 0, k)
  assert.ok(styleProblems({ ...plain, typePlate: { ...ok, opacity: 0 } }).length > 0)
  assert.ok(styleProblems({ ...plain, typePlate: { ...ok, opacity: 1.2 } }).length > 0)
  assert.ok(styleProblems({ ...plain, typePlate: { ...ok, padX: 200 } }).length > 0)
  assert.ok(styleProblems({ ...plain, typePlate: { ...ok, glow: 1 } }).length > 0)
})

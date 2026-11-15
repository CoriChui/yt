// The 06 Test run devices in the shared kit (workspace/features/06-devices/spec.md): the section rules on a kit page, the
// section read from the cut list, the dot leader and the F row on Lines, and the owner's block cursor.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { build as buildCard } from '../hf/Card/scene.mjs'
import { RULES } from '../hf/_shared/devices.mjs'
import { hfFrames, parseDom } from './helpers/hf-frames.mjs'
import { sceneProps } from './helpers/reveal-parity.mjs'

const ctxOf = (p, o = {}) => ({ width: 1920, height: 1080, fps: 30, seconds: p.seconds, look: p.theme, ...o })
const cardPage = async (props, o) => {
  const p = sceneProps(props, { seconds: o?.seconds ?? 4 })
  return { p, html: (await buildCard(p, ctxOf(p, o))).files['index.html'] }
}
const tweensOf = el => JSON.parse(el.dataset.tween)

// ---- 1. the section rules ----

test('a kit page with rules draws the pair of dashed rules at the top and bottom, in the dim colour', async () => {
  const { html } = await cardPage({ lines: [{ text: 'All green' }] }, { rules: true })
  const rules = parseDom(html).filter(e => e.cls.includes('tr-rule'))
  assert.equal(rules.length, 2)
  assert.deepEqual(rules.map(r => [r.style.left, r.style.top, r.style.width]), [['50px', '11px', '1820px'], ['50px', '1059px', '1820px']])
  for (const r of rules) {
    assert.ok(r.style.background.includes('var(--c-dim)'), r.style.background)
    assert.ok(!r.style.background.includes('#'), 'no colour literal')
  }
  assert.deepEqual(RULES, { left: 50, width: 1820, top: 11, bottom: 1059, line: 2.5, gap: 5, dash: 11, space: 5, at: 0.05, print: 0.4, retract: 0.35, clear: 0.1 })
})

test('the rules print left to right from 0.05 s in 0.4 s, hold, and are gone 0.1 s before the shot ends', async () => {
  const seconds = 4
  const { p, html } = await cardPage({ lines: [{ text: 'All green' }] }, { rules: true, seconds })
  const [top] = parseDom(html).filter(e => e.cls.includes('tr-rule'))
  assert.deepEqual(tweensOf(top), [
    { at: 0.05, dur: 0.4, ease: 'linear', from: { clipPath: 'inset(0 100% 0 0)' }, to: { clipPath: 'inset(0 0% 0 0)' } },
    { at: 3.55, dur: 0.35, ease: 'wipe', from: { clipPath: 'inset(0 0% 0 0)' }, to: { clipPath: 'inset(0 0% 0 100%)' } },
  ])
  const clips = await hfFrames(html, { tokens: p.tokens, fps: 30, seconds }, els => els.find(e => e.cls.includes('tr-rule')).clipPath)
  assert.equal(clips[0], 'inset(0 100% 0 0)', 'hidden at frame 0')
  assert.equal(clips[30], 'inset(0 0% 0 0)', 'whole at 1 s')
  assert.equal(clips[90], 'inset(0 0% 0 0)', 'still whole at 3 s')
  assert.equal(clips[119], 'inset(0 0% 0 100%)', 'gone on the last frame')
})

test('a kit page without rules has none, and its page is the same as before', async () => {
  const props = { lines: [{ text: 'All green' }] }
  const { html } = await cardPage(props)
  assert.ok(!html.includes('tr-rule'))
  const { html: off } = await cardPage(props, { rules: false })
  assert.equal(off, html)
})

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

// ---- 2. the section, from the cut list ----

const beat = (label, section) => ({ label, src: 'A', in: 0, dur: 2, ...(section ? { section } : {}) })
const CUT = { fps: 30, width: 1920, height: 1080, beats: [beat('Hook'), beat('Plan', 'plan'), beat('Steps'), beat('Run', 'run'), beat('Result')] }
const shot = (name, b, comp = 'Card') => ({ name, composition: comp, beat: b, props: { lines: [{ text: name }] } })

test('only the first kit shot of each section prints the rules, in beat order', async () => {
  const { shotProps, firstOfSection } = await import('../lib/shots.mjs')
  const { loadConfig } = await import('../../core/lib/project.mjs')
  const { config } = loadConfig(null)
  const list = { shots: [shot('hook', 1), shot('steps', 3), shot('plan', 2), shot('result', 5), shot('steps-b', 'Steps'), shot('again', 2)] }
  const got = Object.fromEntries(list.shots.map(s => [s.name, shotProps(list, s, { config, cut: CUT }).rules]))
  assert.deepEqual(got, { hook: undefined, steps: undefined, plan: true, result: true, 'steps-b': undefined, again: undefined })
  assert.equal(firstOfSection(list, list.shots[2], CUT), true)
  // no section anywhere: nobody prints
  const plain = { ...CUT, beats: CUT.beats.map(b => beat(b.label)) }
  for (const s of list.shots) assert.equal(shotProps(list, s, { config, cut: plain }).rules, undefined)
  // a shot with no beat, and no cut list at all
  const free = { name: 'free', composition: 'Card', props: { seconds: 2, lines: [{ text: 'x' }] } }
  assert.equal(shotProps({ shots: [free] }, free, { config, cut: CUT }).rules, undefined)
  assert.equal(shotProps(list, list.shots[2], { config, cut: null }).rules, undefined)
  // IntoTheScreen never prints them, so the section's first kit shot is the next one
  const tv = { shots: [shot('tv', 2, 'IntoTheScreen'), shot('steps', 3)] }
  assert.equal(shotProps(tv, tv.shots[0], { config, cut: CUT }).rules, undefined)
  assert.equal(shotProps(tv, tv.shots[1], { config, cut: CUT }).rules, true)
})

test('a shot that sets rules by hand is refused: the rules come from the cut list', async () => {
  const { rulesPropProblem } = await import('../lib/shots.mjs')
  assert.equal(rulesPropProblem(shot('a', 1)), null)
  assert.equal(rulesPropProblem({ ...shot('a', 1), props: { rules: true } }), "a: rules comes from the cut list (a beat's section), never from a shot's props")
})

test('the cut list schema takes a section name on a beat', async () => {
  const fs = await import('node:fs')
  const schema = JSON.parse(fs.readFileSync(new URL('../../../schema/cut.schema.json', import.meta.url), 'utf8'))
  assert.deepEqual(schema.properties.beats.items.properties.section.type, 'string')
  assert.equal(schema.properties.beats.items.properties.section.minLength, 1)
})

// ---- 3. the dot leader and the F row on Lines ----

const linesPage = async (props, o = {}) => {
  const { build } = await import('../hf/Lines/scene.mjs')
  const p = sceneProps(props, { seconds: o.seconds ?? 4 })
  return { p, html: (await build(p, ctxOf(p, o))).files['index.html'] }
}
const linesOk = async props => (await import('../lib/props.mjs')).sceneProblems('Lines', sceneProps(props, { seconds: 4 }))

test('a line with a value draws as a leader: its words, dots that race in 0.3 s from 0.05 s after the last word, the value at their end', async () => {
  const { html } = await linesPage({ lines: [{ text: 'tries', at: 1 }, { text: 'tests passed', value: '412', at: 2 }, { text: 'checks', value: 'PASS', valueTone: 'match', at: 3 }] })
  const els = parseDom(html)
  const lines = els.filter(e => e.cls.includes('line'))
  assert.ok(!lines[0].style.display, 'a plain line stays as it was')
  assert.equal(lines[1].style.display, 'flex')
  assert.equal(lines[1].style['white-space'], 'nowrap')
  const kids = cls => els.filter(e => e.cls.includes(cls))
  // "tests passed": two words at 2 and 2.06, so the dots start at 2.11 and the value snaps in at 2.41
  assert.deepEqual(tweensOf(kids('tr-d')[0]), [{ at: 2.11, dur: 0.3, ease: 'wipe', from: { clipPath: 'inset(0 100% 0 0)' }, to: { clipPath: 'inset(0 0% 0 0)' } }])
  assert.deepEqual(kids('tr-v').map(v => [v.text, v.dataset.showAt, v.style.color]), [['412', '2.41', 'var(--num)'], ['PASS', '3.35', 'var(--c-match)']])
  assert.ok(kids('tr-d')[0].style.background.includes('var(--c-dim)'))
  // the label words are still kit words on their own times
  assert.deepEqual(kids('tr-l')[0] && els.filter(e => e.cls.includes('w') && e.parent === kids('tr-l')[0]).map(w => w.dataset.at), ['2', '2.06'])
  // one size for the whole row: the parts take the line's size
  for (const k of [...kids('tr-l'), ...kids('tr-v')]) assert.ok(!k.style['font-size'])
})

test('an F row ticks in its marks 0.08 s apart in the fail colour, and takes no voice words', async () => {
  const times = [{ word: 'tries', at: 1.5 }, { word: 'nine', at: 1.8 }]
  const { p, html } = await linesPage({ lines: [{ fails: 9, at: 1 }, { text: 'tries nine' }], times })
  const marks = parseDom(html).filter(e => e.cls.includes('tr-f'))
  assert.equal(marks.length, 9)
  assert.deepEqual(marks.map(m => Number(m.dataset.showAt)), [1, 1.08, 1.16, 1.24, 1.32, 1.4, 1.48, 1.56, 1.64])
  assert.ok(marks.every(m => m.text === 'F' && m.style.color === 'var(--c-fail)'))
  const { revealPlan, itemTimes } = await import('../hf/Lines/scene.mjs')
  assert.deepEqual(revealPlan(p, p.tokens).words.map(w => w.text), ['tries', 'nine'], 'the F row adds no words')
  // the line after it still finds its words on the voice, as it would with no F row before it
  const alone = sceneProps({ lines: [{ text: 'tries nine' }], times }, { seconds: 4 })
  assert.deepEqual(itemTimes(p, p.tokens), [1, itemTimes(alone, alone.tokens)[0]])
  assert.ok(itemTimes(alone, alone.tokens)[0] > 1.2, 'on the voice')
  // without its own at, an F row starts one step on, like any line with no voice
  const { html: h2 } = await linesPage({ lines: [{ text: 'a' }, { fails: 2 }] })
  assert.deepEqual(parseDom(h2).filter(e => e.cls.includes('tr-f')).map(m => Number(m.dataset.showAt)), [1.05, 1.13])
})

test('the Lines checks: value, valueTone and fails are checked, and a leader or F row must fit one row', async () => {
  assert.deepEqual(await linesOk({ lines: [{ text: 'tries', value: '9' }, { fails: 9 }, { text: 'checks', value: 'PASS', valueTone: 'match' }] }), [])
  assert.deepEqual(await linesOk({ lines: [{ text: 'a', value: 9 }] }), ['Lines: lines[0].value is text'])
  assert.deepEqual(await linesOk({ lines: [{ text: 'a', value: '9', valueTone: 'red' }] }), ['Lines: lines[0].valueTone is one of number, match, fail, ink, accent'])
  assert.deepEqual(await linesOk({ lines: [{ text: 'a', valueTone: 'match' }] }), ['Lines: lines[0].valueTone needs a value'])
  for (const fails of [0, 21, 2.5, '9']) assert.deepEqual(await linesOk({ lines: [{ fails }] }), ['Lines: lines[0].fails is a whole number from 1 to 20'], String(fails))
  assert.deepEqual(await linesOk({ lines: [{ fails: 3, text: 'F' }] }), ['Lines: lines[0] is an F row (fails), so it has no text or value'])
  const long = 'the number of tests that passed on the first try of the whole run'
  assert.deepEqual(await linesOk({ lines: [{ text: long, value: '412' }] }), ['Lines: lines[0] has a value, so it is one row, and it does not fit one row at its size: shorten the label or the value'])
  // a value glyph the face lacks is named like any text
  assert.deepEqual(await linesOk({ lines: [{ text: 'a', value: '🚀' }] }), ['Lines: lines[0].value has "🚀", which Inter does not draw: use another character'])
})

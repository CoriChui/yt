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

test('a line with a value draws as a leader: the label snaps in, dots race in 0.3 s from 0.05 s later, the value snaps in at their end', async () => {
  const { html } = await linesPage({ lines: [{ text: 'tries', at: 1 }, { text: 'tests passed', value: '412', at: 2 }, { text: 'checks', value: 'PASS', valueTone: 'match', at: 3 }] })
  const els = parseDom(html)
  const lines = els.filter(e => e.cls.includes('line'))
  assert.ok(!lines[0].style.display, 'a plain line stays as it was')
  assert.equal(lines[1].style.display, 'flex')
  assert.equal(lines[1].style['white-space'], 'nowrap')
  const kids = cls => els.filter(e => e.cls.includes(cls))
  // "tests passed" snaps in whole at 2 (as in ep1), the dots start at 2.05 and the value snaps in at 2.35
  assert.deepEqual(kids('tr-l').map(l => [l.text, l.dataset.showAt]), [['tests passed', '2'], ['checks', '3']])
  assert.equal(els.filter(e => e.cls.includes('w') && e.parent?.cls.includes('tr-l')).length, 0, 'no word-by-word reveal on a label')
  assert.deepEqual(tweensOf(kids('tr-d')[0]), [{ at: 2.05, dur: 0.3, ease: 'wipe', from: { clipPath: 'inset(0 100% 0 0)' }, to: { clipPath: 'inset(0 0% 0 0)' } }])
  assert.deepEqual(kids('tr-v').map(v => [v.text, v.dataset.showAt, v.style.color]), [['412', '2.35', 'var(--num)'], ['PASS', '3.35', 'var(--c-match)']])
  assert.ok(kids('tr-d')[0].style.background.includes('var(--c-dim)'))
  const { revealPlan, voiceWords } = await import('../hf/Lines/scene.mjs')
  const p = sceneProps({ lines: [{ text: 'tries', at: 1 }, { text: 'tests passed', value: '412' }], times: [{ word: 'tests', at: 2 }, { word: 'passed', at: 2.3 }] }, { seconds: 4 })
  assert.deepEqual(revealPlan(p, p.tokens).words.map(w => w.text), ['tries'], 'a label is no word reveal')
  assert.deepEqual(voiceWords(p, p.tokens), [], 'and places no words on the voice')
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
  // and never before the line above it: lines on the voice at 5 and 6 s put the F row one step after the second
  const late = sceneProps({ lines: [{ text: 'first' }, { text: 'second' }, { fails: 3 }], times: [{ word: 'first', at: 5 }, { word: 'second', at: 6 }] }, { seconds: 9 })
  const t = itemTimes(late, late.tokens)
  assert.ok(t[1] > 5, 'the second line is on the voice')
  assert.equal(t[2], t[1] + 0.8)
})

test('the Lines checks: value, valueTone and fails are checked, and a leader or F row must fit one row', async () => {
  assert.deepEqual(await linesOk({ lines: [{ text: 'tries', value: '9' }, { fails: 9 }, { text: 'checks', value: 'PASS', valueTone: 'match' }] }), [])
  assert.deepEqual(await linesOk({ lines: [{ text: 'a', value: 9 }] }), ['Lines: lines[0].value is text'])
  for (const value of ['', '  ']) assert.deepEqual(await linesOk({ lines: [{ text: 'a', value }] }), ['Lines: lines[0].value is text'], JSON.stringify(value))
  assert.deepEqual(await linesOk({ lines: [{ text: 'a', value: '9', valueTone: 'red' }] }), ['Lines: lines[0].valueTone is one of number, match, fail, ink, accent'])
  assert.deepEqual(await linesOk({ lines: [{ text: 'a', valueTone: 'match' }] }), ['Lines: lines[0].valueTone needs a value'])
  for (const fails of [0, 21, 2.5, '9']) assert.deepEqual(await linesOk({ lines: [{ fails }] }), ['Lines: lines[0].fails is a whole number from 1 to 20'], String(fails))
  assert.deepEqual(await linesOk({ lines: [{ fails: 3, text: 'F' }] }), ['Lines: lines[0] is an F row (fails), so it has no text or value'])
  const long = 'the number of tests that passed on the first try of the whole run'
  assert.deepEqual(await linesOk({ lines: [{ text: long, value: '412' }] }), ['Lines: lines[0] has a value, so it is one row, and it does not fit one row at its size: shorten the label or the value'])
  // a value glyph the face lacks is named like any text
  assert.deepEqual(await linesOk({ lines: [{ text: 'a', value: '🚀' }] }), ['Lines: lines[0].value has "🚀", which Inter does not draw: use another character'])
})

// ---- 4. the owner's block cursor ----

const markOf = html => {
  const els = parseDom(html)
  const m = els.filter(e => e.cls.includes('owner-mark'))
  assert.equal(m.length, 1, 'one owner mark')
  return { el: m[0], sets: tweensOf(m[0]).map(s => [s.at, s.set.opacity]), els }
}

test('Card and Lines: the owner mark sits after its line, in the owner colour, on from that line\'s last word', async () => {
  const { html: card } = await cardPage({ lines: [{ text: 'we ship it', at: 1 }, { text: 'today', at: 2 }], ownerMark: { line: 0 } })
  const c = markOf(card)
  assert.deepEqual(c.sets, [[1.12, 1]])
  // glued to the line's last word: a holder that takes no width, so the cursor never wraps to a row of its own
  assert.equal(c.el.parent.cls[0], 'owner-at')
  assert.equal(c.el.parent.style.width, '0')
  assert.equal(c.el.parent.parent.cls[0], 'line', 'inside the first line, after its words')
  assert.equal(c.el.style.background, 'var(--owner)')
  assert.equal(c.el.style.opacity, '0')
  // default: the last line
  const { html: card2 } = await cardPage({ lines: [{ text: 'a', at: 1 }, { text: 'b c', at: 2 }], ownerMark: true })
  assert.deepEqual(markOf(card2).sets, [[2.06, 1]])
  // Lines: after a leader's value, when it snaps in
  const { html: lines } = await linesPage({ lines: [{ text: 'tries', value: '9', at: 2 }], ownerMark: true })
  const l = markOf(lines)
  assert.deepEqual(l.sets, [[2.35, 1]])
  const kids = l.els.filter(e => e.parent === l.el.parent.parent).map(e => e.cls[0])
  assert.deepEqual(kids, ['tr-l', 'tr-d', 'tr-v', 'owner-at'])
})

test('a blinking owner mark goes off and on every 0.3 s and ends on, steady for the last 0.5 s', async () => {
  const { html } = await linesPage({ lines: [{ text: 'yes', at: 1 }], ownerMark: { blink: true } }, { seconds: 3 })
  assert.deepEqual(markOf(html).sets, [[1, 1], [1.3, 0], [1.6, 1], [1.9, 0], [2.2, 1]])
  // a blink that would end off comes back on when the steady part starts
  const { html: short } = await linesPage({ lines: [{ text: 'yes', at: 1 }], ownerMark: { blink: true } }, { seconds: 2.5 })
  assert.deepEqual(markOf(short).sets, [[1, 1], [1.3, 0], [1.6, 1], [1.9, 0], [2, 1]])
})

test('Quote: the owner mark sits after the closing mark, on with the last word', async () => {
  const { build } = await import('../hf/Quote/scene.mjs')
  const p = sceneProps({ who: 'the owner', source: 'chat 15:04', text: 'ship it', ownerMark: true }, { seconds: 4 })
  const html = (await build(p, ctxOf(p))).files['index.html']
  const m = markOf(html)
  const last = m.els.filter(e => e.cls.includes('w')).at(-1)
  assert.deepEqual(m.sets, [[Number(last.dataset.at), 1]])
  const words = m.els.find(e => e.cls.includes('words'))
  const kids = m.els.filter(e => e.parent === words)
  assert.equal(kids.at(-1), m.el.parent, 'the last thing in the words')
  assert.equal(kids.at(-2).cls[0], 'mark', 'after the closing mark')
})

test('the owner mark checks: true or { line, blink }, a line that exists, and a Quote has no line', async () => {
  const { sceneProblems } = await import('../lib/props.mjs')
  const ok = (comp, props) => sceneProblems(comp, sceneProps(props, { seconds: 4 }))
  const two = { lines: [{ text: 'a' }, { text: 'b' }] }
  for (const comp of ['Card', 'Lines']) {
    for (const ownerMark of [true, { line: 1 }, { line: 0, blink: true }, {}]) assert.deepEqual(ok(comp, { ...two, ownerMark }), [], JSON.stringify(ownerMark))
    assert.deepEqual(ok(comp, { ...two, ownerMark: { line: 2 } }), [`${comp}: ownerMark.line is the index of one of the lines (0 to 1)`])
    assert.deepEqual(ok(comp, { ...two, ownerMark: { blink: 'yes' } }), [`${comp}: ownerMark.blink is true or false`])
    assert.deepEqual(ok(comp, { ...two, ownerMark: 'me' }), [`${comp}: ownerMark is true, or { "line": <index>, "blink": true }`])
  }
  const q = { who: 'the owner', source: 'chat', text: 'ship it' }
  assert.deepEqual(ok('Quote', { ...q, ownerMark: { blink: true } }), [])
  assert.deepEqual(ok('Quote', { ...q, ownerMark: { line: 0 } }), ['Quote: ownerMark is true, or { "blink": true } (it sits after the quote)'])
})

test('a line with the owner mark is laid out with room for it, and a line without keeps its size', async () => {
  const { stack } = await import('../lib/layout.mjs')
  const { html } = await cardPage({ lines: [{ text: 'Ship it.' }], ownerMark: true })
  const { html: plain } = await cardPage({ lines: [{ text: 'Ship it.' }] })
  const size = h => Number(parseDom(h).find(e => e.cls.includes('line')).style['font-size'].replace('px', ''))
  assert.ok(size(html) < size(plain), `${size(html)} < ${size(plain)}`)
  assert.ok(stack(['Ship it. ##'], { w: 1440, h: 800, margin: 0, grow: true })[0].rows === 1)
})

// ---- review fixes ----

test('a leader value with a unit: the number keeps the value colour, the unit is muted; text alone keeps the value colour', async () => {
  const { html } = await linesPage({ lines: [{ text: 'time', value: '38 s', at: 1 }, { text: 'share', value: '98%', valueTone: 'match', at: 2 }, { text: 'checks', value: 'PASS', valueTone: 'match', at: 3 }] })
  const els = parseDom(html)
  const vals = els.filter(e => e.cls.includes('tr-v'))
  const unitOf = v => els.filter(e => e.parent === v && e.cls.includes('tr-u')).map(u => [u.text, u.style.color])
  assert.deepEqual(vals.map(v => [v.text, v.style.color]), [['38', 'var(--num)'], ['98', 'var(--c-match)'], ['PASS', 'var(--c-match)']])
  assert.deepEqual(unitOf(vals[0]), [[' s', 'var(--c-muted)']])
  assert.deepEqual(unitOf(vals[1]), [['%', 'var(--c-muted)']])
  assert.deepEqual(unitOf(vals[2]), [])
})

test('Lines, Card and Quote list the device times (value snaps, F marks, cursor) for QA', async () => {
  const lines = await import('../hf/Lines/scene.mjs')
  const p = sceneProps({ lines: [{ fails: 3, at: 1 }, { text: 'tries', value: '3', at: 2 }], ownerMark: true }, { seconds: 4 })
  assert.deepEqual(lines.deviceItems(p, p.tokens), [
    { text: 'F', at: 1, group: 'lines[0].fails' }, { text: 'F', at: 1.08, group: 'lines[0].fails' }, { text: 'F', at: 1.16, group: 'lines[0].fails' },
    { text: '3', at: 2.35 }, { text: 'owner mark', at: 2.35 },
  ])
  const card = await import('../hf/Card/scene.mjs')
  const c = sceneProps({ lines: [{ text: 'a b', at: 1 }], ownerMark: true }, { seconds: 4 })
  assert.deepEqual(card.deviceItems(c, c.tokens), [{ text: 'owner mark', at: 1.06 }])
  const quote = await import('../hf/Quote/scene.mjs')
  const q = sceneProps({ who: 'the owner', source: 'chat', text: 'ship it', ownerMark: true }, { seconds: 4 })
  assert.deepEqual(quote.deviceItems(q, q.tokens), [{ text: 'owner mark', at: quote.revealPlan(q, q.tokens).words.at(-1).at }])
  // the QA schedule carries them, so late-element and one-stagger see them
  const { hfItemTimes } = await import('../lib/hf-times.mjs')
  assert.deepEqual(hfItemTimes('Lines', p, p.tokens).devices, lines.deviceItems(p, p.tokens))
  assert.deepEqual(hfItemTimes('Card', { lines: [{ text: 'a' }] }, c.tokens).devices, [])
})

test('Quote: a quote with the owner mark is fitted with room for it', async () => {
  const { build, quoteTooLong } = await import('../hf/Quote/scene.mjs')
  const { fitSize } = await import('../lib/layout.mjs')
  const { ratioOf } = await import('../hf/_shared/look.mjs')
  const ratio = ratioOf(sceneProps({}, { seconds: 4 }).theme, 'font')
  const fit = t => fitSize(t, { w: 1500, h: 728, max: 132, min: 40, lh: 1.35, ratio })
  // a quote whose last row is full: two more characters of room change its size
  let text = 'ship'
  while (fit(text) === fit(`${text} ##`)) text += ' it'
  const size = async ownerMark => {
    const p = sceneProps({ who: 'the owner', source: 'chat', text, ...(ownerMark ? { ownerMark } : {}) }, { seconds: 4 })
    const html = (await build(p, ctxOf(p))).files['index.html']
    return Number(/class="words[^"]*" style="font-size:(\d+)px/.exec(html)[1])
  }
  assert.equal(await size(false), fit(text))
  assert.equal(await size(true), fit(`${text} ##`))
  assert.ok(await size(true) < await size(false))
  assert.equal(quoteTooLong(text, false, undefined, [], true), null)
})

test('a shot too short to print, hold and retract the rules skips them', async () => {
  const { rulesHtml, RULES_MIN_SHOT } = await import('../hf/_shared/devices.mjs')
  assert.equal(RULES_MIN_SHOT, 1.4)
  assert.equal(rulesHtml(1.39), '')
  assert.ok(rulesHtml(1.4).includes('tr-rule'))
})

test('rules in the list defaults are refused like a shot\'s own', async () => {
  const { rulesPropProblem } = await import('../lib/shots.mjs')
  const s = shot('a', 1)
  assert.equal(rulesPropProblem(s, { defaults: { Card: { step: 1 } } }), null)
  assert.equal(rulesPropProblem(s, { defaults: { Card: { rules: true } } }), "a: rules comes from the cut list (a beat's section), never from the motion list's defaults")
})

test('a shot linked to its beat by its output file counts for its section', async () => {
  const { firstOfSection } = await import('../lib/shots.mjs')
  const cut = { media: { A: '/m/a.mp4', T: '/r/title.mp4', S: '/r/steps.draft.mp4' }, beats: [beat('Hook'), { label: 'Title', src: 'T', in: 0, dur: 2, section: 'one' }, { label: 'Steps', src: 'S', in: 0, dur: 2 }] }
  const title = { name: 'title', composition: 'Card', props: { lines: [{ text: 'x' }] } }
  const steps = { name: 'steps', composition: 'Card', beat: 3, props: { lines: [{ text: 'y' }] } }
  const list = { shots: [steps, title] }
  assert.equal(firstOfSection(list, title, cut), true)
  assert.equal(firstOfSection(list, steps, cut), false)
})

test('the rules take their ease and durations from the video\'s motionStyle', async () => {
  const { rulesHtml } = await import('../hf/_shared/devices.mjs')
  const { tweenStyleWarnings } = await import('../lib/tween-style.mjs')
  const style = { ease: 'out', durations: [0.25, 0.5, 0.9] }
  const plain = rulesHtml(3)
  assert.ok(plain.includes('&quot;ease&quot;:&quot;linear&quot;') && plain.includes('&quot;ease&quot;:&quot;wipe&quot;'), 'no style: the rules keep their own')
  assert.equal(tweenStyleWarnings(plain, style, 's').length > 0, true, 'the own tweens warn against a style')
  const styled = rulesHtml(3, style)
  assert.ok(!styled.includes('wipe') && !styled.includes('&quot;linear'))
  assert.deepEqual(tweenStyleWarnings(styled, style, 's'), [])
  assert.ok(styled.includes('&quot;dur&quot;:0.5'), 'print 0.4 and retract 0.35 go to the nearest of the set')
  assert.equal(rulesHtml(1.4, { ease: 'out', durations: [0.9] }), '', 'a shot too short for the set skips the rules')
})

// The Card shot on HyperFrames: its prop checks (the glyph check too), its words revealing on the same frames as the Remotion
// Card, its layout from the same geometry helpers, and its page at every frame size.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { build, revealPlan } from '../hf/Card/scene.mjs'
import { assertParity, hfReveals, remotionReveals, sceneProps } from './helpers/reveal-parity.mjs'
import { hfSceneFiles } from '../lib/cache.mjs'
import { contentArea } from '../lib/heading.mjs'
import { FONT_RATIO, stack } from '../lib/layout.mjs'
import { glyphProblems, sceneProblems } from '../lib/props.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const MOTION = path.join(here, '..')
const realHfDir = path.join(MOTION, 'hf')
const slow = { timeout: 120000 }

const hf = props => sceneProblems('Card', props, { engine: 'hyperframes' })
// props as the renderer hands them to a HyperFrames shot: the config look as the theme, the tokens and the format
const full = (props, o = { seconds: 3 }) => sceneProps(props, o)
const ctxOf = (props, o = {}) => ({ width: props.format.width, height: props.format.height, fps: props.format.fps, seconds: props.seconds, look: props.theme, ...o })
const html = async (props, o) => (await build(props, ctxOf(props, o))).files['index.html']

test('HF_CHECKS.Card: a good Card has no problems; no lines, a line with no text, a bad at or an unknown tone is named', () => {
  const good = full({ heading: 'A plan', lines: [{ text: 'One' }, { text: 'Two', at: 1.2, tone: 'dim' }, { text: 'Three', tone: 'accent' }], step: 0.5 })
  assert.deepEqual(hf(good), [])
  assert.deepEqual(hf(full({ lines: [{ text: 'just one' }] })), [], 'one line and no heading is fine')
  assert.deepEqual(hf(full({})), ['Card: needs lines (a list of one or more, each with text)'])
  assert.deepEqual(hf(full({ lines: [] })), ['Card: needs lines (a list of one or more, each with text)'])
  assert.deepEqual(hf(full({ lines: 'One' })), ['Card: needs lines (a list of one or more, each with text)'])
  assert.deepEqual(hf(full({ lines: [{ text: 'a' }, { text: 3 }, {}] })), ['Card: lines[1] needs text', 'Card: lines[2] needs text'])
  assert.deepEqual(hf(full({ lines: [{ text: 'a', at: 'soon' }] })), ['Card: lines[0].at must be a number (seconds)'])
  assert.deepEqual(hf(full({ lines: [{ text: 'a', at: Number.NaN }] })), ['Card: lines[0].at must be a number (seconds)'])
  assert.deepEqual(hf(full({ lines: [{ text: 'a', tone: 'red' }] })), ['Card: lines[0].tone is one of ink, dim, match, fail, accent'])
  assert.deepEqual(hf(full({ heading: 7, lines: [{ text: 'a' }] })), ['Card: heading is text (leave it out, or write "", for no heading)'])
  assert.deepEqual(hf(full({ step: 'slow', lines: [{ text: 'a' }] })), ['Card: step is a number of seconds, 0 or more'])
  assert.deepEqual(hf(full({ step: -1, lines: [{ text: 'a' }] })), ['Card: step is a number of seconds, 0 or more'])
  // what the Remotion Card draws today passes, so an old list flips engine with no edits
  for (const ok of [{ heading: '' }, { heading: null }, { heading: ' ' }, { step: 0 }, { step: null }, { lines: [{ text: 'a' }, { text: '' }] }]) assert.deepEqual(hf(full({ lines: [{ text: 'a' }], ...ok })), [], JSON.stringify(ok))
  // the Remotion list has no Card entry, so no old list stops rendering
  assert.deepEqual(sceneProblems('Card', {}), [])
})

test('HF_CHECKS.Card: a character the embedded face does not draw stops the shot with its path', () => {
  const p = full({ heading: '🎮 Start', lines: [{ text: 'Plan' }, { text: 'ship it 🚀' }] })
  assert.deepEqual(hf(p), [
    'Card: heading has "🎮", which Inter does not draw: use another character',
    'Card: lines[1].text has "🚀", which Inter does not draw: use another character',
  ])
  // glyphProblems on its own: every character once, in order; whitespace is never a problem
  assert.deepEqual(glyphProblems(p, [['a', 'x 🚀 🚀 y', 'font'], ['b', 'tab\there', 'font']]), ['a has "🚀", which Inter does not draw: use another character'])
  // the mono stack draws with its own face
  assert.match(glyphProblems(p, [['code', '🚀', 'mono']])[0], /^code has "🚀", which JetBrains Mono does not draw: use another character$/)
  // an invisible character is named by its code point, since quotes around it would show nothing
  assert.deepEqual(glyphProblems(p, [['a', 'x\u200Dy', 'font']]), ['a has U+200D (a character that does not show), which Inter does not draw: use another character'])
  // a stack that is not embedded gives the face sentence once, however many texts use it
  const sys = { ...p, theme: { ...p.theme, font: '-apple-system, Arial' } }
  const out = glyphProblems(sys, [['heading', 'a', 'font'], ['lines[0].text', 'b', 'font']])
  assert.equal(out.length, 1)
  assert.match(out[0], /^look\.motion\.font is "-apple-system, Arial": a HyperFrames shot draws only the embedded faces/)
  assert.equal(hf({ ...sys, lines: [{ text: 'a' }, { text: 'b' }] }).length, 1)
  // non-text values are left to the shape checks
  assert.deepEqual(glyphProblems(p, [['x', undefined, 'font']]), [])
})

// the sample list's Card, read once so the test follows the sample
const sampleCard = () => {
  const list = JSON.parse(fs.readFileSync(path.join(MOTION, '..', '..', 'sample', 'motion.json'), 'utf8'))
  const shot = list.shots.find(s => (s.composition ?? 'Card') === 'Card')
  assert.ok(shot, 'the sample list has a Card shot')
  return shot.props
}

async function parity(props, { fps = 30, seconds }, label) {
  const p = sceneProps(props, { fps, seconds })
  const page = await html(p)
  const hfr = hfReveals(page, { fps, tokens: p.tokens, seconds })
  assertParity(await remotionReveals('Card', p, { fps, seconds }), hfr, label)
  // the page writes exactly the reveal plan
  const plan = revealPlan(p, p.tokens).words
  assert.deepEqual(hfr.words.map(w => w.text), plan.map(w => w.text), `${label}: the page's words are the plan's`)
  assert.deepEqual([...page.matchAll(/<span class="w" data-at="([^"]+)">/g)].map(m => Number(m[1])), plan.map(w => w.at), `${label}: the page's times are the plan's`)
  assert.ok(hfr.words.every(w => w.frame !== null), `${label}: every word shows inside the shot`)
  return hfr
}

test('Card on HyperFrames reveals every word on the frame the Remotion Card does', slow, async () => {
  await parity(sampleCard(), { seconds: 3 }, 'sample Card')
  await parity({ heading: 'Three steps to ship', lines: [{ text: 'Write the test' }, { text: 'Watch it fail', tone: 'fail' }, { text: 'Make it pass', tone: 'match' }], step: 0.5 }, { seconds: 3 }, 'heading and 3 lines, step 0.5')
  await parity({ lines: [{ text: 'early line here' }, { text: 'timed to the voice', at: 1.234 }] }, { fps: 60, seconds: 3 }, 'at 1.234 at 60 fps')
  // a double space makes an empty word on Remotion, and the same empty word here
  const two = await parity({ lines: [{ text: 'a  b', at: 0 }] }, { seconds: 1 }, 'double space')
  assert.deepEqual(two.words.map(w => w.text), ['a', '', 'b'])
})

test('the shapes the Remotion Card takes today reveal the same here: no heading as "" or null, an empty line, step 0 or null', slow, async () => {
  for (const heading of ['', null]) {
    const r = await parity({ heading, lines: [{ text: 'no heading here' }, { text: 'second' }] }, { seconds: 2 }, `heading ${JSON.stringify(heading)}`)
    assert.deepEqual(r.words.map(w => w.text), ['no', 'heading', 'here', 'second'])
    const page = await html(full({ heading, lines: [{ text: 'x' }] }))
    assert.ok(!page.includes('class="heading"'), `heading ${JSON.stringify(heading)}: no heading band`)
    assert.equal(styleOf(page, 'surface')[0].top, '64px', 'the card takes the full height, 64 px off the frame top')
  }
  const empty = await parity({ heading: 'Gap', lines: [{ text: 'before' }, { text: '' }, { text: 'after' }] }, { seconds: 3 }, 'an empty line')
  assert.deepEqual(empty.words.map(w => w.text), ['Gap', 'before', '', 'after'])
  assert.equal((await html(full({ lines: [{ text: 'before' }, { text: '' }, { text: 'after' }] }))).match(/class="line"/g).length, 3, 'the empty line keeps its place')
  const zero = await parity({ lines: [{ text: 'all at once' }, { text: 'together now' }], step: 0 }, { seconds: 2 }, 'step 0')
  assert.deepEqual(zero.words.map(w => w.frame), [8, 10, 12, 8, 10])
  // step null is step 0 on Remotion (null * i is 0), not the default step, and the same here
  const none = await parity({ lines: [{ text: 'all at once' }, { text: 'together now' }], step: null }, { seconds: 2 }, 'step null')
  assert.deepEqual(none.words.map(w => w.frame), [8, 10, 12, 8, 10])
})

const styleOf = (page, cls) => [...page.matchAll(new RegExp(`<div class="${cls}(?: [^"]*)?"[^>]*style="([^"]*)"`, 'g'))].map(m => Object.fromEntries(m[1].split(';').map(d => d.split(':')).filter(d => d.length >= 2).map(([k, ...v]) => [k, v.join(':')])))
const px = v => Number(String(v).replace(/px$/, ''))

test('Card places the card and each line where contentArea and stack put them, with and without a heading', async () => {
  for (const heading of [undefined, 'A heading over the card']) {
    const lines = [{ text: 'One page, one timer' }, { text: 'built by one agent', tone: 'dim' }, { text: 'and a third line that runs long enough to wrap onto a second row', tone: 'accent' }]
    const page = await html(full({ heading, lines }))
    const area = contentArea(heading)
    // the white card keeps 64 px off the frame's top and bottom
    const y0 = Math.max(area.y0, 64)
    const card = { x: 160, y: y0, w: 1600, h: Math.min(area.y1, 1016) - y0 }
    assert.ok(card.y >= 64 && card.y + card.h <= 1016)
    const [s] = styleOf(page, 'surface')
    assert.deepEqual([px(s.left), px(s.top), px(s.width), px(s.height), s['border-radius']], [card.x, card.y, card.w, card.h, '28px'], `${heading ?? 'no heading'}: the card`)
    const boxes = stack(lines.map(l => l.text), { w: card.w - 160, h: card.h - 160, margin: 0, grow: true, ratio: FONT_RATIO.sans })
    const got = styleOf(page, 'line')
    assert.equal(got.length, lines.length)
    got.forEach((l, i) => {
      assert.deepEqual([px(l.left), px(l.width), px(l.top), px(l['font-size'])], [card.x + 80, card.w - 160, boxes[i].y + card.y + 80, boxes[i].size], `${heading ?? 'no heading'}: line ${i}`)
      assert.equal(l['line-height'], '1.25')
      // the test look has no serif, so an accent line keeps its inline colour and weight (as part A)
      assert.equal(l['font-weight'], '500')
      // the dim tone is the muted colour: a secondary line stays readable (muted is dim in a look without one)
      assert.equal(l.color, `var(--c-${{ dim: 'muted' }[lines[i].tone] ?? lines[i].tone ?? 'ink'})`)
    })
    assert.equal(page.includes('class="heading"'), Boolean(heading), 'the heading band only with a heading')
    // the card comes in at 0.05 from 24 px down at 0.97, with the hero glow (the glow strength is the look's)
    assert.match(page, /<div class="surface" data-enter="card" data-at="0.05" data-dx="0" data-dy="24" data-scale="0.97"/)
    assert.match(s['box-shadow'], /var\(--glow\)/)
  }
})

test('Card refuses a tone it does not know even when the checks were skipped', async () => {
  await assert.rejects(build(full({ lines: [{ text: 'a', tone: 'red;background:red' }] }), ctxOf(full({ lines: [{ text: 'a' }] }))), /tone/)
})

test('Card text with <, & and quotes is shown as typed and keeps its reveal frames', slow, async () => {
  const props = { heading: 'Tom & "Jerry"', lines: [{ text: 'if a < b && it\'s "done"' }, { text: '<script>x</script>', tone: 'fail' }] }
  const page = await html(full(props))
  assert.ok(!page.includes('<script>x</script>'), 'no markup from the text')
  assert.ok(page.includes('&lt;script&gt;x&lt;/script&gt;'))
  const r = await parity(props, { seconds: 3 }, 'html characters')
  assert.deepEqual(r.words.map(w => w.text), ['Tom', '&', '"Jerry"', 'if', 'a', '<', 'b', '&&', "it's", '"done"', '<script>x</script>'])
})

test('Card at 1280x720 and 3840x2160 gives the same design box, only the scale differs', async () => {
  const props = full({ heading: 'Same box', lines: [{ text: 'One' }, { text: 'Two', tone: 'dim' }] })
  const box = page => {
    const open = page.indexOf('<div id="design"')
    assert.ok(open > 0)
    return page.slice(page.indexOf('>', open) + 1, page.indexOf('</div>\n<script>'))
  }
  const scale = page => page.match(/#design\{[^}]*transform:scale\(([^)]+)\)/)[1]
  const small = await html(props, { width: 1280, height: 720 })
  const big = await html(props, { width: 3840, height: 2160 })
  const mid = await html(props)
  assert.equal(box(small), box(big))
  assert.equal(box(mid), box(big))
  assert.deepEqual([scale(small), scale(mid), scale(big)], [String(2 / 3), '1', '2'])
})

test('the Card key covers the fonts, the browser kit and the lib helpers it reaches', () => {
  const rel = hfSceneFiles(realHfDir, 'Card').map(f => path.relative(MOTION, f))
  for (const f of ['hf/Card/scene.mjs', 'hf/_shared/fonts/Inter.woff2', 'hf/_shared/kit-browser.mjs', 'hf/_shared/kit.mjs', 'lib/kit/ease.mjs', 'lib/layout.mjs', 'lib/heading.mjs']) assert.ok(rel.includes(f), f)
})

test('the Card build ships the kit files: GSAP, both faces and the kit script', async () => {
  const props = full({ lines: [{ text: 'One' }] })
  const { files } = await build(props, ctxOf(props))
  for (const f of ['index.html', 'vendor/gsap.min.js', 'vendor/yt-kit.js', 'fonts/Inter.woff2']) assert.ok(f in files, f)
})

test('Card: an accent line is in the serif and takes no inline colour or weight', async () => {
  const page = await html(withSerif(full({ lines: [{ text: 'plain' }, { text: 'the point', tone: 'accent' }] })))
  assert.match(page, /<div class="line accent" style="[^"]*"/)
  const [plain, accent] = styleOf(page, 'line')
  assert.equal(plain.color, 'var(--c-ink)')
  assert.equal(accent.color, undefined)
  assert.equal(accent['font-weight'], undefined)
})

test('Card: an accent line is checked against the italic serif when the look has one', () => {
  const theme = { ...full({}).theme, serif: "'Instrument Serif', Georgia, serif" }
  const bad = sceneProblems('Card', { lines: [{ text: 'ship 🚀', tone: 'accent' }], theme }, { engine: 'hyperframes' })
  assert.ok(bad.some(m => m.includes('lines[0].text') && m.includes('Instrument Serif')), bad.join('\n'))
})

// the blue stage's accent needs the look's serif; without one an accent line stays as part A drew it
function withSerif(p) { return { ...p, theme: { ...p.theme, serif: "'Instrument Serif', Georgia, serif" } } }

test('Card: without a serif in the look an accent line stays upright, in the accent colour at 500, with no .accent rule', async () => {
  const page = await html(full({ lines: [{ text: 'the point', tone: 'accent' }] }))
  assert.match(page, /<div class="line" style="[^"]*"/)
  const [accent] = styleOf(page, 'line')
  assert.equal(accent.color, 'var(--c-accent)')
  assert.equal(accent['font-weight'], '500')
  assert.ok(!page.includes('.accent{') && !page.includes('.serif{'))
})

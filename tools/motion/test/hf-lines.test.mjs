// The Lines shot on HyperFrames: its prop checks (the Remotion Lines checks plus the glyph check), its words revealing on the
// same frames as the Remotion Lines (on the voice's word times too, when they only partly match the text), its layout from the
// same geometry helpers, and its page at every frame size.
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { TONES, build, revealPlan } from '../hf/Lines/scene.mjs'
import { assertParity, hfReveals, remotionReveals, sceneProps } from './helpers/reveal-parity.mjs'
import { wordFrames } from './helpers/hf-frames.mjs'
import { hfSceneFiles } from '../lib/cache.mjs'
import { contentArea } from '../lib/heading.mjs'
import { FONT_RATIO, stack } from '../lib/layout.mjs'
import { sceneProblems } from '../lib/props.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const MOTION = path.join(here, '..')
const realHfDir = path.join(MOTION, 'hf')
const slow = { timeout: 180000 }

const hf = props => sceneProblems('Lines', props, { engine: 'hyperframes' })
const remotion = props => sceneProblems('Lines', props)
// props as the renderer hands them to a HyperFrames shot: the config look as the theme, the tokens and the format
const full = (props, o = { seconds: 3 }) => sceneProps(props, o)
const ctxOf = (props, o = {}) => ({ width: props.format.width, height: props.format.height, fps: props.format.fps, seconds: props.seconds, look: props.theme, ...o })
const html = async (props, o) => (await build(props, ctxOf(props, o))).files['index.html']

test('HF_CHECKS.Lines gives the same problems as CHECKS.Lines, plus missing glyphs', () => {
  // the Remotion checks, word for word: the same props pass and fail on both engines
  const shapes = [
    { lines: [{ text: 'One' }, { text: 'Two', at: 1.2, tone: 'dim' }], heading: 'A plan', step: 0.5 },
    { lines: [{ text: 'a' }] },
    {},
    { lines: [] },
    { lines: 'One' },
    { lines: Array.from({ length: 7 }, (_, i) => ({ text: `l${i}` })) },
    { lines: Array.from({ length: 6 }, (_, i) => ({ text: `l${i}` })) },
    { lines: [{ text: 'a' }, { text: 3 }, {}, null, { text: '' }, { text: '  ' }] },
    { lines: [{ text: 'a', at: 'soon' }, { text: 'b', at: Number.NaN }] },
  ]
  for (const s of shapes) assert.deepEqual(hf(full(s)), remotion(full(s)), JSON.stringify(s))
  assert.deepEqual(hf(full({})), ['Lines: needs 1 to 6 lines'])
  assert.deepEqual(hf(full({ lines: [{ text: 'a' }, { text: '' }] })), ['Lines: lines[1] needs text'])
  // what the Remotion Lines draws today passes, so an old list flips engine with no edits
  for (const ok of [{ heading: '' }, { heading: null }, { heading: '   ' }, { step: 0 }, { step: null }, { times: [] }, { times: [{ word: 'a', at: 0 }] }, { lines: [{ text: 'a', at: -1 }] }]) {
    assert.deepEqual(hf(full({ lines: [{ text: 'a' }], ...ok })), [], JSON.stringify(ok))
  }
  // what Remotion cannot draw as the author meant is named: a heading that is not text, a step that is set but is not 0 or more seconds, an unknown tone
  assert.deepEqual(hf(full({ heading: 7, lines: [{ text: 'a' }] })), ['Lines: heading is text (leave it out, or write "", for no heading)'])
  assert.deepEqual(hf(full({ step: 'slow', lines: [{ text: 'a' }] })), ['Lines: step is a number of seconds, 0 or more'])
  assert.deepEqual(hf(full({ step: -1, lines: [{ text: 'a' }] })), ['Lines: step is a number of seconds, 0 or more'])
  assert.deepEqual(hf(full({ lines: [{ text: 'a', tone: 'red' }] })), [`Lines: lines[0].tone is one of ${TONES.join(', ')}`])
  // missing glyphs, each with its path; a blank heading is not checked
  assert.deepEqual(hf(full({ heading: '🎮 Start', lines: [{ text: 'Plan' }, { text: 'ship it 🚀' }] })), [
    'Lines: heading has "🎮", which Inter does not draw: use another character',
    'Lines: lines[1].text has "🚀", which Inter does not draw: use another character',
  ])
  // the Remotion list keeps its own checks: no glyph check there
  assert.deepEqual(remotion(full({ lines: [{ text: 'ship it 🚀' }] })), [])
})

test('HF_CHECKS.Card takes a spaces-only heading and refuses only a heading that is not text', () => {
  const card = props => sceneProblems('Card', full(props), { engine: 'hyperframes' })
  for (const heading of [' ', '   ', '\t', '', null, undefined]) assert.deepEqual(card({ heading, lines: [{ text: 'a' }] }), [], JSON.stringify(heading))
  for (const heading of [7, ['a'], { text: 'a' }, true]) assert.deepEqual(card({ heading, lines: [{ text: 'a' }] }), ['Card: heading is text (leave it out, or write "", for no heading)'], JSON.stringify(heading))
})

async function parity(props, { fps = 30, seconds }, label) {
  const p = sceneProps(props, { fps, seconds })
  const page = await html(p)
  const hfr = hfReveals(page, { fps, tokens: p.tokens, seconds })
  assertParity(await remotionReveals('Lines', p, { fps, seconds }), hfr, label)
  // the page writes exactly the reveal plan
  const plan = revealPlan(p, p.tokens).words
  assert.deepEqual(hfr.words.map(w => w.text), plan.map(w => w.text), `${label}: the page's words are the plan's`)
  assert.deepEqual([...page.matchAll(/<span class="w" data-at="([^"]+)">/g)].map(m => Number(m[1])), plan.map(w => w.at), `${label}: the page's times are the plan's`)
  return hfr
}
const frames = r => r.words.map(w => [w.text, w.frame])

// the probe's voice case: a repeated word, punctuation, a word at 0 and a word not heard ("never")
const VOICE_TEXT = 'the the plan, never works'
const VOICE = [{ word: 'The', at: 0 }, { word: 'the', at: 0.5 }, { word: 'plan,', at: 0.9 }, { word: 'works', at: 1.4 }]

test('Lines on HyperFrames reveals every word on the frame the Remotion Lines does', slow, async () => {
  const three = [{ text: 'Write the test' }, { text: 'Watch it fail', tone: 'fail' }, { text: 'Make it pass', tone: 'match' }]
  await parity({ lines: three }, { seconds: 3 }, 'no times')
  await parity({ lines: three, step: 0.5 }, { seconds: 3 }, 'no times, step 0.5')
  // every word heard: each word lands on its own voice time, less the lead
  const heard = await parity({
    lines: [{ text: 'Write the test' }, { text: 'Watch it fail' }],
    times: [{ word: 'write', at: 0.4 }, { word: 'the', at: 0.7 }, { word: 'test', at: 0.95 }, { word: 'watch', at: 1.5 }, { word: 'it', at: 1.8 }, { word: 'fail', at: 2.2 }],
  }, { seconds: 3 }, 'every word heard')
  assert.deepEqual(heard.words.map(w => w.frame), [8, 17, 25, 41, 50, 62])
  // one word not heard: the line starts on its first heard word, its words step 0.06 from there
  const one = await parity({ lines: [{ text: VOICE_TEXT }], times: VOICE }, { seconds: 3 }, 'the probe voice case')
  assert.deepEqual(frames(one), [['the', 1], ['the', 2], ['plan,', 4], ['never', 6], ['works', 8]])
  // a repeated word with two of three heard
  await parity({ lines: [{ text: 'go go go' }, { text: 'and stop' }], times: [{ word: 'go', at: 0.6 }, { word: 'go', at: 0.9 }, { word: 'stop', at: 1.6 }] }, { seconds: 3 }, 'go go go, two heard')
  // punctuation: "Done." heard as "done"; a word heard at 0
  await parity({ lines: [{ text: 'Done.' }, { text: 'Next one' }], times: [{ word: 'done', at: 0.5 }, { word: 'next', at: 1.1 }, { word: 'one', at: 1.3 }] }, { seconds: 3 }, 'punctuation')
  await parity({ lines: [{ text: 'Zero here' }], times: [{ word: 'zero', at: 0 }, { word: 'here', at: 0.3 }] }, { seconds: 2 }, 'a word at 0')
  // a line with its own at still uses up its voice words, so the next line looks after them
  await parity({ lines: [{ text: 'one two' }, { text: 'two three', at: 0.4 }, { text: 'two four' }], times: [{ word: 'one', at: 0.2 }, { word: 'two', at: 0.5 }, { word: 'two', at: 1.2 }, { word: 'two', at: 1.9 }, { word: 'four', at: 2.1 }] }, { seconds: 3 }, 'a line with its own at')
  // a line with its own at keeps it even when every word was heard: its words step from the at, not from the voice
  const own = await parity({ lines: [{ text: 'Done now', at: 1.5 }], times: [{ word: 'done', at: 0.3 }, { word: 'now', at: 0.5 }] }, { seconds: 3 }, 'own at, every word heard')
  assert.deepEqual(own.words.map(w => w.frame), [46, 47])
  // a line with no heard word falls back to its step place
  await parity({ lines: [{ text: 'heard' }, { text: 'unheard words' }], times: [{ word: 'heard', at: 1 }] }, { seconds: 3 }, 'a line with nothing heard')
  // six lines, at 60 fps
  await parity({ lines: Array.from({ length: 6 }, (_, i) => ({ text: `line ${i + 1} of six` })), step: 0.3 }, { fps: 60, seconds: 3 }, 'six lines at 60 fps')
  // a heading
  await parity({ heading: 'Three steps to ship', lines: three }, { seconds: 3 }, 'a heading')
  await parity({ heading: 'Heard', lines: [{ text: 'Done.' }], times: [{ word: 'heard', at: 0.2 }, { word: 'done', at: 0.8 }] }, { seconds: 2 }, 'a heading with voice times')
})

test('Lines keeps the Remotion word quirks: a double space, a word with no letters, text with HTML characters', slow, async () => {
  // a double space is an empty word on both; the voice times are matched to the words without it, then laid on the split words
  const two = await parity({ lines: [{ text: 'a  b' }], times: [{ word: 'a', at: 0.5 }, { word: 'b', at: 1 }] }, { seconds: 2 }, 'double space, heard')
  assert.deepEqual(two.words.map(w => w.text), ['a', '', 'b'])
  await parity({ lines: [{ text: ' lead and trail ' }] }, { seconds: 2 }, 'leading and trailing space')
  // "..." has no letters, so it is never heard: the line keeps the step from its first heard word
  await parity({ lines: [{ text: 'wait ... done' }], times: [{ word: 'wait', at: 0.3 }, { word: 'done', at: 1 }] }, { seconds: 2 }, 'a word with no letters')
  const page = await html(full({ lines: [{ text: '<script>x</script> & "q"' }] }))
  assert.ok(!page.includes('<script>x</script>'), 'no markup from the text')
  const r = await parity({ heading: 'Tom & "Jerry"', lines: [{ text: 'if a < b && it\'s "done"' }] }, { seconds: 2 }, 'html characters')
  assert.deepEqual(r.words.map(w => w.text), ['Tom', '&', '"Jerry"', 'if', 'a', '<', 'b', '&&', "it's", '"done"'])
})

test('the shapes the Remotion Lines takes today reveal the same here: no heading as "" or null, step 0 or null', slow, async () => {
  for (const heading of ['', null]) {
    const r = await parity({ heading, lines: [{ text: 'no heading here' }, { text: 'second' }] }, { seconds: 2 }, `heading ${JSON.stringify(heading)}`)
    assert.deepEqual(r.words.map(w => w.text), ['no', 'heading', 'here', 'second'])
    assert.ok(!(await html(full({ heading, lines: [{ text: 'x' }] }))).includes('class="heading"'), `heading ${JSON.stringify(heading)}: no heading band`)
  }
  const zero = await parity({ lines: [{ text: 'all at once' }, { text: 'together now' }], step: 0 }, { seconds: 2 }, 'step 0')
  assert.deepEqual(zero.words.map(w => w.frame), [8, 10, 12, 8, 10])
  // step null is step 0 on Remotion (null * i is 0), not the default step, and the same here
  const none = await parity({ lines: [{ text: 'all at once' }, { text: 'together now' }], step: null }, { seconds: 2 }, 'step null')
  assert.deepEqual(none.words.map(w => w.frame), [8, 10, 12, 8, 10])
  // a spaces-only heading draws nothing on either engine: Remotion keeps two empty words in its markup, the page none,
  // and every other word reveals on the same frame
  const p = sceneProps({ heading: '  ', lines: [{ text: 'blank heading' }] }, { seconds: 2 })
  const rem = await remotionReveals('Lines', p, { fps: 30, seconds: 2 })
  assert.deepEqual(rem.words.slice(0, 3).map(w => w.text), ['', '', ''])
  const page = await html(p)
  assert.ok(!page.includes('class="heading"'))
  assert.deepEqual(frames(hfReveals(page, { fps: 30, tokens: p.tokens, seconds: 2 })), frames({ words: rem.words.slice(3) }))
})

const styleOf = (page, cls) => [...page.matchAll(new RegExp(`<div class="${cls}(?: [^"]*)?"[^>]*style="([^"]*)"`, 'g'))].map(m => Object.fromEntries(m[1].split(';').map(d => d.split(':')).filter(d => d.length >= 2).map(([k, ...v]) => [k, v.join(':')])))
const px = v => Number(String(v).replace(/px$/, ''))

test('Lines places each line where contentArea and stack put them', async () => {
  for (const heading of [undefined, 'A heading over the lines']) {
    for (const lines of [
      [{ text: 'One short line' }],
      [{ text: 'One page, one timer' }, { text: 'built by one agent', tone: 'dim' }, { text: 'and a third line that runs long enough to wrap onto a second row', tone: 'accent' }],
      Array.from({ length: 6 }, (_, i) => ({ text: `line ${i + 1}`, tone: TONES[i % TONES.length] })),
    ]) {
      const label = `${heading ?? 'no heading'}, ${lines.length} lines`
      const page = await html(full({ heading, lines }))
      // the blue stage: a white card 64 px off the frame, the lines stacked inside it, 64 px from its edges
      const area = contentArea(heading)
      const y0 = Math.max(area.y0, 64)
      const card = { y: y0, h: Math.min(area.y1, 1016) - y0 }
      const boxes = stack(lines.map(l => l.text), { w: 1520, h: card.h - 128, margin: 0, grow: true, ratio: FONT_RATIO.sans })
      const got = styleOf(page, 'line')
      assert.equal(got.length, lines.length, label)
      got.forEach((l, i) => {
        assert.deepEqual([px(l.left), px(l.width), px(l.top), px(l['font-size'])], [200, 1520, boxes[i].y + card.y + 64, boxes[i].size], `${label}: line ${i}`)
        assert.equal(l['line-height'], '1.25')
        assert.equal(l['font-weight'], '500')
        assert.equal(l.color, `var(--c-${lines[i].tone ?? 'ink'})`)
        assert.equal(l['text-align'], undefined, 'left aligned, as on Remotion')
      })
      assert.equal(page.includes('class="heading"'), Boolean(heading), `${label}: the heading band only with a heading`)
      assert.deepEqual(styleOf(page, 'surface').map(s => [px(s.left), px(s.top), px(s.width), px(s.height)]), [[136, card.y, 1648, card.h]], `${label}: one card behind the lines`)
      // the stack spans the card's inner box: the first line at its top, the last ending at its bottom (or close, rounding)
      const last = boxes[boxes.length - 1]
      assert.ok(boxes[0].y >= 0 && last.y + last.h <= card.h - 128 + 1, `${label}: the stack fits the card`)
    }
  }
})

test('Lines refuses a tone it does not know even when the checks were skipped', async () => {
  const p = full({ lines: [{ text: 'a', tone: 'red;background:red' }] })
  await assert.rejects(build(p, ctxOf(p)), /tone/)
})

test('Lines at 1280x720 and 3840x2160 gives the same design box, only the scale differs', async () => {
  const props = full({ heading: 'Same box', lines: [{ text: 'One' }, { text: 'Two', tone: 'dim' }], times: [{ word: 'two', at: 1 }] })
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

test('the Lines key covers the fonts, the browser kit and the lib helpers it reaches', () => {
  const rel = hfSceneFiles(realHfDir, 'Lines').map(f => path.relative(MOTION, f))
  for (const f of ['hf/Lines/scene.mjs', 'hf/_shared/fonts/Inter.woff2', 'hf/_shared/kit-browser.mjs', 'hf/_shared/kit.mjs', 'lib/kit/timing.mjs', 'lib/kit/tokens.mjs', 'lib/layout.mjs', 'lib/heading.mjs']) assert.ok(rel.includes(f), f)
})

test('the Lines build ships the kit files: GSAP, both faces and the kit script', async () => {
  const props = full({ lines: [{ text: 'One' }] })
  const { files } = await build(props, ctxOf(props))
  for (const f of ['index.html', 'vendor/gsap.min.js', 'vendor/yt-kit.js', 'fonts/Inter.woff2']) assert.ok(f in files, f)
})

// the blue stage: one white card behind all lines, 64 px off the frame (Task 14 of the phase-out plan)
const surfaceOf = page => styleOf(page, 'surface')[0]

test('Lines: one card behind all lines, inside the frame with 64 px to spare, below the heading band', async () => {
  const long = 'and a line that runs on long enough to wrap onto a second row and maybe a third one as well, past 120'
  const cases = [
    [undefined, [{ text: 'One line' }]],
    ['What happened', [{ text: 'Three tries' }, { text: 'Two failed', tone: 'fail' }, { text: 'One worked', tone: 'match' }]],
    ['Five', ['a', 'b', 'c', 'd', 'e'].map(text => ({ text }))],
    ['Long', [{ text: long }]],
  ]
  for (const [heading, lines] of cases) {
    const page = await html(full({ heading, lines }))
    assert.equal(styleOf(page, 'surface').length, 1, `${heading}: one card`)
    const s = surfaceOf(page)
    const card = { x: px(s.left), y: px(s.top), w: px(s.width), h: px(s.height) }
    assert.ok(card.x >= 64 && card.x + card.w <= 1856, `${heading}: card x ${card.x}..${card.x + card.w}`)
    assert.ok(card.y >= Math.max(contentArea(heading).y0, 64) && card.y + card.h <= 1016, `${heading}: card y ${card.y}..${card.y + card.h}`)
    for (const l of styleOf(page, 'line')) {
      const top = px(l.top)
      assert.ok(px(l.left) >= card.x + 64 && px(l.left) + px(l.width) <= card.x + card.w - 64, `${heading}: a line sits inside the card's sides`)
      assert.ok(top >= card.y + 64 && top <= card.y + card.h - 64, `${heading}: a line starts inside the card`)
    }
  }
})

test('Lines: an accent line is in the serif and takes no inline colour', async () => {
  const page = await html(withSerif(full({ lines: [{ text: 'plain' }, { text: 'the point', tone: 'accent' }] })))
  assert.match(page, /<div class="line accent" style="[^"]*"/)
  assert.equal(styleOf(page, 'line')[1].color, undefined)
})

test('Lines: the card is a sibling of the text, never an ancestor', async () => {
  const page = await html(full({ heading: 'H', lines: [{ text: 'a b' }, { text: 'c' }] }))
  // the surface is an empty div that closes at once, so no word sits inside it
  assert.match(page, /<div class="surface"[^>]*><\/div>/)
})

function withSerif(p) { return { ...p, theme: { ...p.theme, serif: "'Instrument Serif', Georgia, serif" } } }

test('Lines: without a serif in the look an accent line stays upright, in the accent colour at 500', async () => {
  const page = await html(full({ lines: [{ text: 'the point', tone: 'accent' }] }))
  assert.match(page, /<div class="line" style="[^"]*"/)
  const [accent] = styleOf(page, 'line')
  assert.equal(accent.color, 'var(--c-accent)')
  assert.equal(accent['font-weight'], '500')
})

test('Lines with a negative at: that line is already in at frame 0 and the other lines keep their times (real GSAP)', slow, async () => {
  const props = { lines: [{ text: 'Early line', at: -0.5 }, { text: 'Second one', at: 1 }, { text: 'Third', at: 2.2 }] }
  const p = sceneProps(props, { seconds: 4 })
  const page = await html(p)
  const want = hfReveals(page, { fps: 30, tokens: p.tokens, seconds: 4 })
  const got = await wordFrames(page, { tokens: p.tokens, fps: 30, seconds: 4 })
  assert.deepEqual(got.map(w => [w.text, w.frame]), want.words.map(w => [w.text, w.frame]))
  assert.equal(got[0].frame, 0)
  assertParity(await remotionReveals('Lines', p, { fps: 30, seconds: 4 }), want, 'negative at')
})

// The Quote shot on HyperFrames: its prop checks (the Remotion Quote checks plus the glyph check), its words revealing and its
// phrases lighting on the same frames as the Remotion Quote (on the voice's word times too, when they only partly match the
// text), its size from the same fitSize, the dim on its own span, and its page at every frame size.
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { FACES } from '../hf/_shared/fonts.mjs'
import { build, revealPlan } from '../hf/Quote/scene.mjs'
import { assertParity, hfReveals, remotionReveals, sceneProps } from './helpers/reveal-parity.mjs'
import { hfSceneFiles } from '../lib/cache.mjs'
import { FONT_RATIO, fitSize } from '../lib/layout.mjs'
import { paceOf } from '../lib/quoteMarks.mjs'
import { sceneProblems } from '../lib/props.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const MOTION = path.join(here, '..')
const realHfDir = path.join(MOTION, 'hf')
const slow = { timeout: 240000 }

const hf = props => sceneProblems('Quote', props, { engine: 'hyperframes' })
const remotion = props => sceneProblems('Quote', props)
// props as the renderer hands them to a HyperFrames shot: the config look as the theme, the tokens and the format
const full = (props, o = { seconds: 3 }) => sceneProps(props, o)
const ctxOf = (props, o = {}) => ({ width: props.format.width, height: props.format.height, fps: props.format.fps, seconds: props.seconds, look: props.theme, ...o })
const html = async (props, o) => (await build(props, ctxOf(props, o))).files['index.html']
const base = { text: 'it never works', who: 'Sam', source: 'chat.log line 4' }

test('HF_CHECKS.Quote gives the same problems as CHECKS.Quote, plus missing glyphs in text, who and time', () => {
  // the Remotion checks, word for word: the same props pass and fail on both engines
  const shapes = [
    base,
    { ...base, time: '15:04', highlight: ['works'], tone: 'match', wps: 4, face: 'mono' },
    {},
    { ...base, text: '' },
    { ...base, text: '   ' },
    { ...base, text: 7 },
    { ...base, who: '' },
    { ...base, who: undefined },
    { ...base, source: '  ' },
    { ...base, highlight: 'works' },
    { ...base, highlight: null },
    { ...base, highlight: ['never works', 'gone'] },
    { ...base, highlight: ['works.'] },
    { ...base, highlight: [] },
    { ...base, text: 'works   twice\n works', highlight: ['works'] },
  ]
  for (const s of shapes) assert.deepEqual(hf(full(s)), remotion(full(s)), JSON.stringify(s))
  assert.deepEqual(hf(full({})), ['Quote: needs text', 'Quote: needs who (who said it, from the record)', 'Quote: needs source (where the words are copied from: a file, a log line, a message id)'])
  assert.deepEqual(hf(full({ ...base, highlight: ['gone'] })), ['Quote: highlight "gone" is not in the text'])
  // what the Remotion Quote draws today passes, so an old list flips engine with no edits: no time or tone or face written as
  // "" or null (no time drawn, the quote colour, the sans face), a time as a number, wps as a number in text, any { word, at } times
  for (const ok of [
    { time: '' }, { time: null }, { time: 1504 }, { tone: '' }, { tone: null }, { face: '' }, { face: null }, { face: 'sans' },
    { wps: '4' }, { wps: 0.5 }, { times: [] }, { times: [{ word: 'it', at: 0 }] }, { tone: 'dim', highlight: ['never'] },
  ]) {
    assert.deepEqual(hf(full({ ...base, ...ok })), [], JSON.stringify(ok))
  }
  // what Remotion cannot draw as the author meant is named: a tone that is not a look colour (no colour at all), a face it does
  // not know (drawn as sans), a wps that gives no word a time (0, null, below 0, not a number), a phrase that is not text (the
  // Remotion Quote stops on it), a time that is not text or a number
  assert.deepEqual(hf(full({ ...base, tone: 'red', highlight: ['works'] })), ['Quote: tone is one of bg, panel, line, ink, dim, match, fail, accent'])
  assert.deepEqual(hf(full({ ...base, tone: 'toString', highlight: ['works'] })), ['Quote: tone is one of bg, panel, line, ink, dim, match, fail, accent'])
  assert.deepEqual(hf(full({ ...base, face: 'serif' })), ['Quote: face is "sans" or "mono"'])
  for (const wps of [0, null, 'fast', Number.NaN, '']) assert.deepEqual(hf(full({ ...base, wps })), ['Quote: wps is words a second, a number above 0'], JSON.stringify(wps))
  // a tone is refused only where the Remotion Quote reads it: a tone with nothing to light colours nothing. A wps below 0 draws
  // every word at once on both engines; a wps of 0 stops the Remotion Quote even when every word was heard (its lit time is
  // never a number), so it is refused then too
  const allHeard = { times: [{ word: 'it', at: 0.2 }, { word: 'never', at: 0.5 }, { word: 'works', at: 0.9 }] }
  for (const ok of [{ tone: 'red' }, { wps: -2 }]) assert.deepEqual(hf(full({ ...base, ...ok })), [], JSON.stringify(ok))
  for (const bad of [{ wps: 0, ...allHeard }, { wps: 0, highlight: ['works'], ...allHeard }, { wps: 0, text: 'it', times: [{ word: 'it', at: 0.2 }] }]) {
    assert.deepEqual(hf(full({ ...base, ...bad })), ['Quote: wps is words a second, a number above 0'], JSON.stringify(bad))
  }
  assert.deepEqual(hf(full({ ...base, text: '24 tests passed', highlight: [24] })), ['Quote: highlight[0] is text'])
  assert.deepEqual(hf(full({ ...base, time: { at: 3 } })), ['Quote: time is text, as it is in the record ("15:04")'])
  assert.deepEqual(hf(full({ ...base, time: true })), ['Quote: time is text, as it is in the record ("15:04")'])
  // a colour the shot's own theme adds is a tone too, on both engines
  const own = full({ ...base, highlight: ['works'], tone: 'gold' })
  own.theme = { ...own.theme, colors: { ...own.theme.colors, gold: '#d4a64a' } }
  assert.deepEqual(hf(own), [])
  // missing glyphs, each with its path: the text in its own face, who in the sans face, time in the mono face
  assert.deepEqual(hf(full({ ...base, text: 'ship it 🚀', who: 'Sam 🎮', time: '15:04 ✅' })), [
    'Quote: text has "🚀", which Inter does not draw: use another character',
    'Quote: who has "🎮", which Inter does not draw: use another character',
    'Quote: time has "✅", which JetBrains Mono does not draw: use another character',
  ])
  assert.deepEqual(hf(full({ ...base, text: 'ship it 🚀', face: 'mono' })), ['Quote: text has "🚀", which JetBrains Mono does not draw: use another character'])
  // the Remotion list keeps its own checks: no glyph check there
  assert.deepEqual(remotion(full({ ...base, text: 'ship it 🚀' })), [])
})

async function parity(props, { fps = 30, seconds }, label) {
  const p = sceneProps(props, { fps, seconds })
  const page = await html(p)
  const hfr = hfReveals(page, { fps, tokens: p.tokens, seconds })
  assertParity(await remotionReveals('Quote', p, { fps, seconds }), hfr, label)
  // the page writes exactly the reveal plan: every word's time and the lit time
  const plan = revealPlan(p, p.tokens)
  assert.deepEqual(hfr.words.map(w => w.text), plan.words.map(w => w.text), `${label}: the page's words are the plan's`)
  assert.deepEqual([...page.matchAll(/<span class="w(?: serif)?" data-at="([^"]+)"/g)].map(m => Number(m[1])), plan.words.map(w => w.at), `${label}: the page's times are the plan's`)
  for (const m of page.matchAll(/data-(?:lit|dim)-at="([^"]+)"/g)) assert.equal(Number(m[1]), plan.litAt, `${label}: every lit and dim time is the plan's litAt`)
  return hfr
}
const frames = r => r.words.map(w => [w.text, w.frame])

// the probe's voice case: a repeated word, punctuation, a word at 0 and a word not heard ("never")
const VOICE_TEXT = 'the the plan, never works'
const VOICE = [{ word: 'The', at: 0 }, { word: 'the', at: 0.5 }, { word: 'plan,', at: 0.9 }, { word: 'works', at: 1.4 }]

test('Quote on HyperFrames reveals every word and lights its phrases on the frames the Remotion Quote does', slow, async () => {
  const text = 'We shipped it on Friday and nothing broke'
  // no times: one word every 1/wps s from 0.4, at the default 6 and at 4
  const six = await parity({ ...base, text, highlight: ['nothing broke'] }, { seconds: 3 }, 'no times, wps 6')
  assert.deepEqual(six.words.map(w => w.frame), [13, 18, 23, 28, 33, 38, 43, 48])
  assert.deepEqual(six.words.map(w => w.lit), [false, false, false, false, false, false, true, true])
  await parity({ ...base, text, highlight: ['Friday'], wps: 4 }, { seconds: 4 }, 'wps 4')
  await parity({ ...base, text, wps: '4' }, { seconds: 4 }, 'wps 4 written as text')
  // a wps below 0 is not a pace, but the Remotion Quote draws it (every word at once), and so does this one
  await parity({ ...base, text, wps: -2, highlight: ['broke'] }, { seconds: 2 }, 'wps below 0')
  // every word heard: each lands on its own voice time less the lead, and the lit time waits for the last one
  const heard = await parity({ ...base, text: 'it never works', highlight: ['works'], times: [{ word: 'it', at: 0.3 }, { word: 'never', at: 0.8 }, { word: 'works', at: 2.1 }] }, { seconds: 4 }, 'every word heard')
  assert.deepEqual(heard.words.map(w => w.frame), [5, 20, 59])
  assert.equal(heard.litFrame, 68)
  // the probe voice case: "never" is not heard, so it keeps its place at 0.4 + 3 / 6
  const probe = await parity({ text: VOICE_TEXT, who: 'A', source: 's', highlight: ['works'], times: VOICE }, { seconds: 4 }, 'the probe voice case')
  assert.deepEqual(probe.words.map(w => w.frame), [1, 11, 23, 28, 38])
  assert.deepEqual(probe.words.map(w => w.lit), [false, false, false, false, true])
  assert.equal(probe.litFrame, 47)
  // a word not heard in the middle, and a voice that says words the text does not have
  await parity({ ...base, text: 'one two three four', highlight: ['two three'], times: [{ word: 'um', at: 0.2 }, { word: 'one', at: 0.5 }, { word: 'three', at: 1.4 }, { word: 'four', at: 1.6 }] }, { seconds: 3 }, 'a word not heard')
  // punctuation: "Done." heard as "done", a highlight written without its comma, a word with no letters never heard
  await parity({ ...base, text: 'Done. Really, done ...', highlight: ['really'], times: [{ word: 'done', at: 0.5 }, { word: 'really', at: 0.9 }, { word: 'done', at: 1.3 }] }, { seconds: 3 }, 'punctuation')
  // a word heard at 0 starts at 0 (the lead never goes below 0)
  await parity({ ...base, text: 'Zero here', times: [{ word: 'zero', at: 0 }, { word: 'here', at: 0.3 }] }, { seconds: 2 }, 'a word at 0')
  // a highlight that occurs twice lights both places, and a tone colours them
  const twice = await parity({ ...base, text: 'it works, and then it works again', highlight: ['it works'], tone: 'match' }, { seconds: 3 }, 'a highlight that occurs twice')
  assert.deepEqual(twice.words.map(w => w.lit), [true, true, false, false, true, true, false])
  await parity({ ...base, text: 'fail then fail', highlight: ['fail', 'then'], tone: 'fail' }, { seconds: 3 }, 'two phrases')
  // the mono face, with a time
  await parity({ ...base, text: 'npm test: 42 passing', face: 'mono', time: '15:04', highlight: ['42 passing'] }, { seconds: 3 }, 'face mono')
  // text and who with <, &, quotes and apostrophes: shown as typed, the same words on the same frames
  const tags = await parity({ text: 'if a < b && it\'s "done" <b>', who: 'Tom & "Jerry" <x>', time: '<1>', source: 'a & b', highlight: ['"done"'] }, { seconds: 3 }, 'HTML characters')
  assert.deepEqual(tags.words.map(w => w.text), ['if', 'a', '<', 'b', '&&', "it's", '"done"', '<b>'])
  // runs of spaces and a newline split like any space, with nothing empty in between
  const spaced = await parity({ ...base, text: '  lead\n\nand   trail  ' }, { seconds: 2 }, 'runs of spaces')
  assert.deepEqual(spaced.words.map(w => w.text), ['lead', 'and', 'trail'])
  // a lit time past the end of the shot: nothing lights on either engine
  const late = await parity({ ...base, text, highlight: ['broke'] }, { seconds: 1.5 }, 'lit after the shot ends')
  assert.equal(late.litFrame, null)
  // 60 fps, and a one-word quote
  await parity({ ...base, text, highlight: ['shipped it'] }, { fps: 60, seconds: 3 }, '60 fps')
  await parity({ ...base, text: 'No.', highlight: ['no'] }, { seconds: 2 }, 'one word')
})

test('Quote shows text, who and time as typed: no markup from them', async () => {
  const page = await html(full({ text: '<script>x</script> & "q"', who: '<b>Tom</b> & it\'s', time: '<i>15:04</i>', source: 'chat-log-77' }))
  assert.ok(!page.includes('<script>x</script>') && !page.includes('<b>Tom</b>') && !page.includes('<i>15:04</i>'), 'no markup from the props')
  assert.ok(page.includes('&lt;b&gt;Tom&lt;/b&gt; &amp; it&#39;s'), 'who escaped')
  assert.ok(page.includes('&lt;i&gt;15:04&lt;/i&gt;'), 'time escaped')
  assert.ok(!page.includes('chat-log-77'), 'source is not drawn')
})

const styleOf = (page, cls) => [...page.matchAll(new RegExp(`<(?:div|span) class="${cls}(?: [^"]*)?"[^>]*style="([^"]*)"`, 'g'))].map(m => Object.fromEntries(m[1].split(';').map(d => d.split(':')).filter(d => d.length >= 2).map(([k, ...v]) => [k, v.join(':')])))
const px = v => Number(String(v).replace(/px$/, ''))

test('Quote sets its size by fitSize with the embedded ratio of its face', async () => {
  const opts = ratio => ({ w: 1500, h: 728, max: 132, min: 40, lh: 1.35, ratio })
  for (const text of ['No.', 'We shipped it on Friday and nothing broke', Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')]) {
    for (const face of [undefined, null, '', 'sans', 'mono']) {
      const page = await html(full({ ...base, text, face }))
      const [words] = styleOf(page, 'words')
      const mono = face === 'mono'
      assert.equal(px(words['font-size']), fitSize(text, opts(FONT_RATIO[mono ? 'mono' : 'sans'])), `${text.slice(0, 20)}, face ${JSON.stringify(face)}`)
      assert.equal(words['line-height'], '1.35')
      assert.equal(px(words.width), 1500)
      assert.equal(words.color, 'var(--c-ink)')
      assert.equal(page.includes('class="words mono"'), mono, `face ${JSON.stringify(face)}: the mono face only for mono`)
    }
  }
  // the column and the who row of the Remotion Quote
  const page = await html(full({ ...base, time: '15:04' }))
  const [col] = styleOf(page, 'quote')
  assert.deepEqual([px(col.left), px(col.width), px(col.top), px(col.height), col.display, col['flex-direction'], col['justify-content'], px(col.gap)], [200, 1520, 0, 1080, 'flex', 'column', 'center', 48])
  const [row] = styleOf(page, 'who')
  assert.deepEqual([px(row['font-size']), row.color, px(row.gap), row['align-items']], [40, 'var(--c-muted)', 36, 'baseline'])
  assert.match(page, /<div class="who-enter" data-enter="label" data-at="0" data-dx="0" data-dy="10" data-scale="1"/)
  assert.match(page, /<span style="color:var\(--c-ink\);font-weight:700">Sam<\/span>/)
  assert.match(page, /<span class="mono">15:04<\/span>/)
  // no time, no time span; a number time is drawn as its digits
  assert.ok(!(await html(full({ ...base, time: '' }))).includes('class="mono"'))
  assert.match(await html(full({ ...base, time: 1504 })), /<span class="mono">1504<\/span>/)
})

test('a dimmed word dims on its outer span and reveals on its inner one', async () => {
  const p = full({ ...base, text: 'it never works, it never works', highlight: ['works'], tone: 'accent' })
  const page = await html(p)
  const { words, litAt } = revealPlan(p, p.tokens)
  const spans = [...page.matchAll(/<span data-dim-at="([^"]+)"><span class="w" data-at="([^"]+)">([^<]*)<\/span><\/span>|<span class="w(?: serif)?" data-at="([^"]+)"( data-lit-at="([^"]+)" data-lit="([^"]+)")?>([^<]*)<\/span>/g)]
  assert.deepEqual(spans.map(m => m[3] ?? m[8]), ['it', 'never', 'works,', 'it', 'never', 'works'])
  spans.forEach((m, i) => {
    const marked = i === 2 || i === 5
    if (marked) {
      // a marked word is never dimmed: it reveals and lights on its own span
      assert.equal(m[1], undefined, `word ${i}: not dimmed`)
      assert.deepEqual([Number(m[4]), Number(m[6]), m[7]], [words[i].at, litAt, '--c-accent'], `word ${i}`)
    } else {
      // the dim sits on the outer span, the reveal on the inner one: two tweens never share one opacity
      assert.deepEqual([Number(m[1]), Number(m[2])], [litAt, words[i].at], `word ${i}`)
    }
  })
  assert.ok(!/class="w"[^>]*data-dim-at/.test(page), 'no word carries its own dim')
  // no tone lights the theme's quote colour
  assert.match(await html(full({ ...base, highlight: ['works'] })), /data-lit="--h-quote"/)
  // no highlight: nothing dims or lights
  const plain = await html(full(base))
  assert.ok(!plain.includes('data-dim-at') && !plain.includes('data-lit-at'))
  // the quote marks: the open one fades in with the first word, the close one shows with the last, both in the dim colour
  const marks = full({ ...base, times: [{ word: 'it', at: 0.5 }] })
  const plan = revealPlan(marks, marks.tokens)
  const pageM = await html(marks)
  assert.ok(pageM.includes(`<span class="mark" style="color:var(--c-dim)" data-fade-at="${plan.words[0].at}">“</span>`), 'open mark')
  assert.ok(pageM.includes(`<span class="mark" style="color:var(--c-dim)" data-show-at="${plan.words.at(-1).at}">”</span>`), 'close mark')
})

test('revealPlan follows the Remotion Quote: litAt waits for the slower of the wps pace and the last voice word, plus 0.3 s', () => {
  const p = full({ ...base, text: 'a b c' })
  const r = revealPlan(p, p.tokens)
  assert.deepEqual(r.words.map(w => w.at), [0.4, 0.4 + 1 / 6, 0.4 + 2 / 6])
  assert.equal(r.litAt, 0.4 + 2 / 6 + 0.3)
  const v = full({ ...base, text: 'a b c', times: [{ word: 'c', at: 3 }] })
  const lead = v.tokens.stagger.voiceLead
  assert.deepEqual(revealPlan(v, v.tokens).words.map(w => w.at), [0.4, 0.4 + 1 / 6, 3 - lead])
  assert.equal(revealPlan(v, v.tokens).litAt, 3 - lead + 0.3)
})

test('a times list whose entries are not { word, at } is named, with or without a wps, never thrown', () => {
  for (const times of [[null], [undefined], [{ at: 1 }], [{ word: 'it' }], ['it'], [3], [{ word: 'it', at: 0.2 }, null]]) {
    for (const wps of [undefined, 4]) {
      const p = full({ ...base, times, ...(wps === undefined ? {} : { wps }) })
      assert.deepEqual(hf(p), ['Quote: times is a list of { word, at }'], JSON.stringify({ times, wps }))
    }
  }
})

test('paceOf is the one copy of the pace sums: revealPlan is paceOf with the voice lead, plus 0.3 s', () => {
  for (const extra of [{}, { wps: 4 }, { wps: '4' }, { times: [{ word: 'c', at: 3 }] }, { times: [{ word: 'b', at: 0.1 }], wps: 2 }]) {
    const p = full({ ...base, text: 'a b c', ...extra })
    const lead = p.tokens.stagger.voiceLead
    const pace = paceOf(p, lead)
    const plan = revealPlan(p, p.tokens)
    assert.deepEqual(plan.words.map(w => w.at), pace.starts, JSON.stringify(extra))
    assert.deepEqual(plan.words.map(w => w.text), pace.words, JSON.stringify(extra))
    assert.equal(plan.litAt, pace.done + 0.3, JSON.stringify(extra))
  }
  assert.deepEqual(paceOf({ text: 'a b', times: [{ word: 'b', at: 1 }] }, 0), { words: ['a', 'b'], starts: [0.4, 1], done: 1 })
})

test('Quote refuses a tone, a face or a times list it cannot read even when the checks were skipped', async () => {
  for (const bad of [{ tone: 'red;background:red', highlight: ['works'] }, { tone: 'toString', highlight: ['works'] }, { face: 'serif' }, { wps: 0 }, { wps: 0, times: [{ word: 'it', at: 0.2 }, { word: 'never', at: 0.5 }, { word: 'works', at: 0.9 }] }, { times: [null] }, { times: [{ at: 1 }] }]) {
    const p = full({ ...base, ...bad })
    await assert.rejects(build(p, ctxOf(p)), /Quote: (tone|face|wps|times)/, JSON.stringify(bad))
  }
})

test('Quote at 1280x720 and 3840x2160 gives the same design box, only the scale differs', async () => {
  const props = full({ ...base, time: '15:04', highlight: ['works'], times: [{ word: 'never', at: 1 }] })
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

test('the Quote key covers the fonts, the browser kit and the lib helpers it reaches', () => {
  const rel = hfSceneFiles(realHfDir, 'Quote').map(f => path.relative(MOTION, f))
  for (const f of ['hf/Quote/scene.mjs', ...FACES.map(f => `hf/_shared/fonts/${f.file}`), 'hf/_shared/kit-browser.mjs', 'hf/_shared/kit.mjs', 'lib/kit/timing.mjs', 'lib/kit/tokens.mjs', 'lib/layout.mjs', 'lib/quoteMarks.mjs']) assert.ok(rel.includes(f), f)
})

test('the Quote build ships the kit files: GSAP, every embedded face and the kit script', async () => {
  const props = full(base)
  const { files } = await build(props, ctxOf(props))
  assert.equal(FACES.length, 5)
  for (const f of ['index.html', 'vendor/gsap.min.js', 'vendor/yt-kit.js', ...FACES.map(f => `fonts/${f.file}`)]) assert.ok(f in files, f)
})

// the blue stage: a white card behind the quote column, 64 px off the frame (Task 14 of the phase-out plan)
test('Quote: the card holds the column with 64 px all round and stays inside the frame at the largest size and at the 40 px floor', async () => {
  const longest = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')
  for (const text of ['it never works', 'The fix is one line: check the length first.', longest]) {
    const page = await html(full({ ...base, text }))
    const surfaces = styleOf(page, 'surface')
    assert.equal(surfaces.length, 1)
    const s = surfaces[0]
    const card = { x: px(s.left), y: px(s.top), w: px(s.width), h: px(s.height) }
    assert.ok(card.x >= 64 && card.x + card.w <= 1856, `x ${card.x}..${card.x + card.w}`)
    assert.ok(card.y >= 64 && card.y + card.h <= 1016, `${text.slice(0, 20)}: y ${card.y}..${card.y + card.h}`)
    assert.ok(Math.abs(card.y + card.h / 2 - 540) <= 1, 'centred on the frame')
  }
})

test('Quote: every marked word carries the serif class from its first frame; data-lit still switches to --h-quote', async () => {
  const page = await html(withSerif(full({ ...base, text: 'The fix is one line: check the length first.', highlight: ['one line'] })))
  const marked = [...page.matchAll(/<span class="w serif" data-at="[^"]*" data-lit-at="[^"]*" data-lit="--h-quote">([^<]*)<\/span>/g)].map(m => m[1])
  assert.deepEqual(marked, ['one', 'line:'])
  assert.equal([...page.matchAll(/class="w serif"/g)].length, 2, 'only the marked words')
})

test('Quote: the card is a sibling of the text, never an ancestor', async () => {
  const page = await html(full(base))
  assert.match(page, /<div class="surface"[^>]*><\/div><div class="quote"/)
})

test('Quote: a marked word is checked against the italic serif when the look has one', () => {
  const theme = { ...full(base).theme, serif: "'Instrument Serif', Georgia, serif" }
  const bad = sceneProblems('Quote', { ...base, text: 'ship it🚀 now', highlight: ['it'], theme }, { engine: 'hyperframes' })
  assert.ok(bad.some(m => m.includes('the marked word "it🚀"') && m.includes('Instrument Serif')), bad.join('\n'))
})

function withSerif(p) { return { ...p, theme: { ...p.theme, serif: "'Instrument Serif', Georgia, serif" } } }

test('Quote: without a serif in the look the marked words keep the plain word class', async () => {
  const page = await html(full({ ...base, text: 'The fix is one line', highlight: ['one line'] }))
  assert.ok(!page.includes('class="w serif"'))
})

test('Quote: a quote too long for the card at the 40 px floor is refused, by the checks and by build', async () => {
  const long = Array.from({ length: 180 }, (_, i) => `word${i % 10}`).join(' ')
  const bad = sceneProblems('Quote', { ...base, text: long }, { engine: 'hyperframes' })
  assert.ok(bad.some(m => /text is too long for the Quote card/.test(m)), bad.join('\n'))
  const p = full({ ...base, text: long })
  await assert.rejects(build(p, ctxOf(p)), /too long for the Quote card/)
  // a quote that fits at the floor still passes
  assert.deepEqual(sceneProblems('Quote', { ...base, text: Array.from({ length: 60 }, (_, i) => `word${i}`).join(' '), theme: full(base).theme }, { engine: 'hyperframes' }), [])
})

test('Quote: the marked words as drawn are checked against the serif, symbols stuck to them included', () => {
  const theme = { ...full(base).theme, serif: "'Instrument Serif', Georgia, serif" }
  const bad = sceneProblems('Quote', { ...base, text: 'it works→ now', highlight: ['works'], theme }, { engine: 'hyperframes' })
  assert.ok(bad.some(m => m.includes('→') && m.includes('Instrument Serif')), bad.join('\n'))
})

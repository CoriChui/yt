// QA with the Short text block: shorts-text-block holds the block in the safe box and names glyphs the face lacks; the
// caption and type parts of shorts-safe-zone and shorts-caption-type are off; the caption zone is the block's band, its own
// words left out; shorts-edge-text reads the block like any burned-in text. Without the block, all as before.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { labelsOf } from '../../motion/lib/short-label.mjs'
import { plainStyle } from '../../motion/test/helpers/styles.mjs'
import { blockWordsOf, blockZone, checkBlockOverUi, checkLabelPlacement, checkTextBlock, notBlockText, shortBlockPlan } from '../lib/qa-block.mjs'
import { qaForCut, skipsCaptionZone } from '../lib/qa-config.mjs'
import { checkCaptionType, checkEdgeText, checkSafeZone } from '../lib/qa-shorts.mjs'
import { RULES } from '../lib/qa-waivers.mjs'

const { config: base } = loadConfig(null)
const withStyle = (style, kit = base.shorts.kit) => ({ ...base, shorts: { ...base.shorts, kit, style } })
const block = (more = {}) => withStyle({ ...plainStyle(), text: { mode: 'block', ...more } })
const short = { composition: 'Short', props: { beats: { 1: { type: [{ text: 'ONE PROMPT', at: 1.1 }] }, 2: { type: [{ text: 'ROADS RACE', at: 0.7 }] } } } }
const beats = [{ n: 1, start: 0, end: 5 }, { n: 2, start: 5, end: 10 }]
const say = (s, t0) => s.split(' ').map((w, i) => ({ text: w, start: +(t0 + i * 0.35).toFixed(3), end: +(t0 + i * 0.35 + 0.3).toFixed(3) }))
const words = [...say('I typed one prompt into a robot', 0.3), ...say('Now the roads race across the whole map', 5.2)]
const cues = [{ start: 1.5, end: 2, words: [{ text: 'Robot' }] }, { start: 6, end: 6.5, words: [{ text: 'roads' }, { text: 'race' }, { text: 'cars' }] }]

test('shorts-text-block is a known rule; the gta6 shape in block mode fits the safe box and passes', () => {
  assert.ok(RULES.includes('shorts-text-block'))
  const b = shortBlockPlan({ short, beats, words, config: block() })
  assert.ok(b)
  assert.deepEqual(checkTextBlock(b, block()), [])
  assert.equal(shortBlockPlan({ short, beats, words, config: withStyle(plainStyle()) }), null)
  assert.deepEqual(checkTextBlock(null, base), [])
})

test('shorts-text-block: a block placed past the safe box is an error on its beat; a glyph the face lacks is named', () => {
  const left = block({ x: 30 })
  const [f] = checkTextBlock(shortBlockPlan({ short, beats, words, config: left }), left)
  assert.equal(f.rule, 'shorts-text-block')
  assert.equal(f.severity, 'error')
  assert.equal(f.beat, 1)
  assert.match(f.evidence, /^the key phrase "ONE PROMPT" at 1\.1 s runs to x \d+, past the safe box's left edge \(65\); move shorts\.style\.text x or top, or lower its size$/)
  // too low for the lines it holds
  const low = block({ top: 1350 })
  const out = checkTextBlock(shortBlockPlan({ short, beats, words, config: low }), low)
  assert.ok(out.some((x) => /past the safe box's bottom edge/.test(x.evidence)), out.map((x) => x.evidence).join('\n'))
  const tick = { composition: 'Short', props: { beats: { 1: { type: [{ text: 'DONE ✓', at: 0 }] } } } }
  const g = checkTextBlock(shortBlockPlan({ short: tick, beats: beats.slice(0, 1), config: block() }), block())
  assert.deepEqual(g.map((x) => x.evidence), ['"DONE ✓" has "✓", which Martian Mono does not draw; reword it'])
})

test('a long chunk wraps and a too-long word shrinks its beat, so the block still fits: no line is ever cut', () => {
  const long = [...say('internationalization everywhere across absolutely everything', 0.2)]
  const b = shortBlockPlan({ short: { composition: 'Short', props: { beats: {} } }, beats: beats.slice(0, 1), words: long, config: block() })
  assert.ok(b.plan[0].size < 140)
  assert.ok(b.plan[0].chunks.flatMap((c) => c.lines).every((l) => l.x + l.w <= base.shorts.safeBox.x1))
  assert.deepEqual(checkTextBlock(b, block()), [])
})

test('block mode turns off the caption and type parts of shorts-safe-zone and shorts-caption-type; off mode is unchanged', () => {
  const shared = withStyle(plainStyle(), { ...base.shorts.kit, captionSlot: undefined })
  assert.equal(checkCaptionType({ cues, short, beats, config: shared }).length, 2)
  const sharedBlock = withStyle({ ...plainStyle(), text: { mode: 'block' } }, { ...base.shorts.kit, captionSlot: undefined })
  assert.deepEqual(checkCaptionType({ cues, short, beats, config: sharedBlock }), [])
  // the type column a kit would draw past the safe box is not drawn in block mode
  const wide = (style) => withStyle(style, { ...base.shorts.kit, column: { x0: 20, x1: 886 } })
  assert.equal(checkSafeZone({ cues, short, beats, config: wide(plainStyle()) }).length > 0, true)
  assert.deepEqual(checkSafeZone({ cues, short, beats, config: wide({ ...plainStyle(), text: { mode: 'block' } }) }), [])
  // and mode column is the old behaviour exactly
  const col = wide({ ...plainStyle(), text: { mode: 'column' } })
  assert.deepEqual(checkSafeZone({ cues, short, beats, config: col }), checkSafeZone({ cues, short, beats, config: wide(plainStyle()) }))
})

test('the caption zone is the block band; OCR lines of the block own words are left out, other text there is content', () => {
  const b = shortBlockPlan({ short, beats, words, config: block() })
  const frame = { width: 1080, height: 1920 }
  const z = blockZone(b, 1920)
  assert.ok(z.top > 0.2 && z.top < 0.3 && z.bottom > z.top && z.bottom < 0.75, JSON.stringify(z))
  assert.deepEqual(qaForCut(block(), frame, { zone: z }).captionZone.top, z.top)
  assert.deepEqual(qaForCut(block(), frame).captionZone, qaForCut(withStyle(plainStyle()), frame).captionZone)
  const own = blockWordsOf(b, 2)
  assert.ok(own.has('roads') && own.has('race') && own.has('across'))
  const lines = [{ text: 'ROADS RACE', box: [0.07, 0.25, 0.7, 0.06] }, { text: 'ACROSS THE', box: [0.07, 0.32, 0.6, 0.06] }, { text: 'npm run build', box: [0.1, 0.33, 0.5, 0.03] }]
  assert.deepEqual(notBlockText(lines, own).map((l) => l.text), ['npm run build'])
  // a type beat is read in block mode even with no caption slot
  const kit = { ...base.shorts.kit, captionSlot: undefined }
  assert.equal(skipsCaptionZone(short, kit, 1), true)
  assert.equal(skipsCaptionZone(short, kit, 1, { block: true }), false)
})

test('shorts-edge-text reads the block like any burned-in text: the block drawn where it belongs is clear of the edge', () => {
  // the same OCR rows shorts-edge-text reads in any mode: the block's lines are boxes like any other text
  const b = shortBlockPlan({ short, beats, words, config: block() })
  const frame = { x: 0, y: 0, w: 1080, h: 1920 }
  const lines = b.plan.flatMap((p) => p.keys.flatMap((k) => k.lines)).map((l) => ({ text: l.text, box: { x: l.x, y: l.y, w: l.w, h: 112 } }))
  assert.deepEqual(checkEdgeText([{ beat: 1, t: 1, box: frame, panel: 'frame', lines }], { band: 6 }), [])
  const cut = [{ beat: 1, t: 1, box: frame, panel: 'frame', lines: [{ ...lines[0], box: { ...lines[0].box, x: 1080 - lines[0].box.w } }] }]
  assert.deepEqual(checkEdgeText(cut, { band: 6 }).map((f) => f.rule), ['shorts-edge-text'])
})

test('shorts-block-over-ui: a line of the block covering a declared footage box is an error; block.top clears it; no declaration, no check', () => {
  assert.ok(RULES.includes('shorts-block-over-ui'))
  const box = { x: 68, y: 700, w: 818, h: 200, what: 'the prompt box' }
  const mk = (blockPiece, mode = {}) => {
    const sh = { composition: 'Short', props: { beats: { 1: { type: [{ text: 'ONE PROMPT', at: 0 }], ...(blockPiece ? { block: blockPiece } : {}) } } } }
    return shortBlockPlan({ short: sh, beats: beats.slice(0, 1), words: say('I gave Robots one prompt and watch what happens next here', 0.2), config: block({ order: 'spoken', ...mode }) })
  }
  // the block starts at 460: its second row (y 600 to 734) is over a box from 700
  const [f] = checkBlockOverUi(mk({ avoid: [box] }))
  assert.equal(f.rule, 'shorts-block-over-ui')
  assert.equal(f.severity, 'error')
  assert.equal(f.beat, 1)
  assert.match(f.evidence, /covers the prompt box \(y \d+ to \d+ against its y 700 to 900\); move the block for this beat with block\.top/)
  // moved up, it clears the box
  assert.deepEqual(checkBlockOverUi(mk({ top: 300, avoid: [box] })), [])
  // nothing declared, nothing to find; no block, no check
  assert.deepEqual(checkBlockOverUi(mk(null)), [])
  assert.deepEqual(checkBlockOverUi(null), [])
})

test('shorts-block-over-ui: a panel label of a stack frame counts as UI; the block moved off it passes', () => {
  const label = { panel: 'bottom', text: 'OUR CITY', x: 65, y: 986, w: 300, h: 52 }
  const mk = (top) => shortBlockPlan({
    short: { composition: 'Short', props: { beats: { 1: { type: [{ text: 'ONE PROMPT', at: 0 }], block: { top } } } } },
    beats: beats.slice(0, 1),
    words: say('I gave Robots one prompt and watch what happens next here', 0.2),
    labels: { 1: [label] },
    config: block({ order: 'spoken' }),
  })
  const [f] = checkBlockOverUi(mk(900))
  assert.equal(f.rule, 'shorts-block-over-ui')
  assert.equal(f.beat, 1)
  assert.match(f.evidence, /covers the OUR CITY label \(y \d+ to \d+ against its y 986 to 1038\)/)
  assert.deepEqual(checkBlockOverUi(mk(300)), [])
  // no labels given: no change
  assert.deepEqual(checkBlockOverUi(shortBlockPlan({ short, beats, words, config: block() })), [])
})

test('shorts-label-offset: same-side stack labels at different offsets are an error; labelsOf output passes', () => {
  assert.ok(RULES.includes('shorts-label-offset') && RULES.includes('shorts-label-zone'))
  const cfg = block()
  const frame = { mode: 'stack', top: { label: { text: 'Real Miami', pos: 'top-right' } }, bottom: { label: { text: 'Our city', pos: 'top-right' } } }
  const o = { style: cfg.shorts.style, safe: cfg.shorts.safeBox, look: cfg.shorts.look }
  const good = labelsOf(frame, o)
  assert.deepEqual(checkLabelPlacement({ 1: good }), [])
  // the old placement: 314 and 24 px below the panel tops
  const bad = [{ ...good[0], off: 314 }, { ...good[1], off: 24, y: 986 }]
  const [f] = checkLabelPlacement({ 1: bad })
  assert.equal(f.rule, 'shorts-label-offset')
  assert.equal(f.severity, 'error')
  assert.equal(f.beat, 1)
  assert.match(f.evidence, /different offsets in their panels \(REAL MIAMI 314 px, OUR CITY 24 px\)/)
  // within 2 px is fine; different sides are fine; a label past y 1500 is a zone error
  assert.deepEqual(checkLabelPlacement({ 1: [{ ...good[0], off: 314 }, { ...good[1], off: 313 }] }), [])
  assert.deepEqual(checkLabelPlacement({ 1: [{ ...good[0], side: 'top' }, { ...good[1], side: 'bottom', off: 24 }] }), [])
  assert.equal(checkLabelPlacement({ 1: [{ ...good[1], y: 1480, h: 60 }] })[0].rule, 'shorts-label-zone')
})

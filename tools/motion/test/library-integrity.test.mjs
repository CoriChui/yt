// Every component file in the shipped library: schema, ids, goes and clashes, preview kinds the page draws, no duplicate meaning.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validate } from '../../core/lib/validate.mjs'
import { CAT_ORDER, libraryDir, loadCatalog, loadPreviews, previewProblems, unverifiedOf } from '../lib/library/catalog.mjs'

const dir = libraryDir({})
const files = readdirSync(join(dir, 'components')).filter((f) => f.endsWith('.json')).sort()
const raw = files.map((f) => ({ f, c: JSON.parse(readFileSync(join(dir, 'components', f), 'utf8')) }))
const UI = fileURLToPath(new URL('../library/ui/', import.meta.url))

test('every component file validates against the schema and is named for its id', () => {
  assert.ok(raw.length >= 81)
  for (const { f, c } of raw) {
    assert.deepEqual(validate('motion-component', c), [], f)
    assert.equal(f, `${c.id}.json`)
  }
})

test('ids are unique, and so are names inside a category', () => {
  const ids = raw.map((r) => r.c.id)
  assert.equal(new Set(ids).size, ids.length)
  const names = raw.map((r) => `${r.c.cat}/${r.c.name.toLowerCase()}`)
  const dup = names.filter((n, i) => names.indexOf(n) !== i)
  assert.deepEqual(dup, [], 'two components in one category share a name')
})

test('every id in goes and clashes exists in the library, and none points at itself', () => {
  const ids = new Set(raw.map((r) => r.c.id))
  for (const { c } of raw) {
    for (const g of c.goes) assert.ok(ids.has(g) && g !== c.id, `${c.id}: goes "${g}"`)
    for (const k of Object.keys(c.clashes)) assert.ok(ids.has(k) && k !== c.id, `${c.id}: clashes "${k}"`)
  }
})

test('every preview kind is one the page draws, and every component draws with params previews.json accepts', () => {
  const previews = loadPreviews(dir)
  const drawn = new Set([...readFileSync(join(UI, 'previews.js'), 'utf8').matchAll(/^KINDS\.([a-z]+) = \{/gm)].map((m) => m[1]))
  assert.deepEqual([...drawn].sort(), Object.keys(previews.kinds).sort())
  for (const { c } of raw) {
    assert.ok(drawn.has(c.preview.kind), `${c.id}: the page does not draw "${c.preview.kind}"`)
    assert.deepEqual(previewProblems(c.preview, previews), [], c.id)
  }
})

test('the loader reports no problems and every category has components', () => {
  const { components, problems } = loadCatalog(dir)
  assert.deepEqual(problems, [])
  assert.equal(components.length, raw.length)
  for (const cat of CAT_ORDER) assert.ok(components.some((c) => c.cat === cat), cat)
})

test('a component that warns says which rule in its note', () => {
  for (const { c } of raw) if (c.rule === 'warn') assert.ok(c.ruleNote.trim().length >= 12, `${c.id}: rule is warn but ruleNote is empty`)
})

test('every component names a source and every number carries a tag', () => {
  for (const { c } of raw) {
    const sourced = c.numbers.every((n) => n.src.trim()) && c.examples.every((e) => e.ref.trim())
    assert.ok(sourced && c.examples.length >= 1, c.id)
    for (const n of c.numbers) assert.ok(['MEASURED', 'CONVENTION', 'OPINION', 'UNVERIFIED'].includes(n.tag), `${c.id}: ${n.v}`)
  }
})

test('tags are lower-case words and variants have no repeats', () => {
  for (const { c } of raw) {
    for (const t of c.tags ?? []) assert.match(t, /^[a-z0-9][a-z0-9-]*$/, c.id)
    const v = c.variants ?? []
    assert.equal(new Set(v).size, v.length, `${c.id}: repeated variant`)
  }
})

const SCREEN_IDS = {
  camera: ['punch-in-2x', 'zoom-to-line', 'zoom-spring-settle', 'locked-zoom-target', 'zoom-soft-curve', 'two-step-punch-in'],
  lens: ['rounded-window-frame', 'soft-window-shadow', 'zoom-motion-blur', 'device-frame', 'webcam-bubble'],
  transition: ['hard-cut', 'idle-cap-speed-ladder', 'dead-time-speed-up', 'screen-cut-cadence', 'held-screen-cutaway'],
  animation: ['smoothed-cursor', 'idle-cursor-hide', 'click-ripple', 'highlight-mask', 'solid-privacy-patch', 'blur-pixelate-mask', 'keystroke-display', 'highlight-box'],
  type: ['zoomed-pull-quote', 'heading-card', 'shorts-caption', 'big-keyword-overlay'],
  style: ['recording-setup', 'saved-backdrop-preset'],
  'light-grade': ['upload-bitrate-target', 'screen-glow-vignette-sharpen'],
  sound: ['result-click-tone', 'auto-click-sound', 'zoom-whoosh', 'screen-music-bed', 'master-loudness', 'typing-tick'],
}

test('the screen recording components exist in their categories, scoped for screen, and every category shows some', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  const { components } = loadCatalog(dir)
  for (const [cat, ids] of Object.entries(SCREEN_IDS)) {
    for (const id of ids) {
      const c = byId.get(id)
      assert.ok(c, `${id} is missing`)
      assert.equal(c.cat, cat, id)
      assert.ok(['screen', 'both'].includes(c.scope), `${id} has scope ${c.scope}`)
    }
    // the loader turns that scope into the screen tag, so each category has components the screen filters show
    assert.ok(components.filter((c) => c.cat === cat && c.tags.includes('screen')).length >= ids.length, cat)
  }
})

test('the screen components that break a channel rule warn and name the rule', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  const rules = {
    'auto-click-sound': /story moments/i, 'zoom-whoosh': /story moment/i, 'click-ripple': /one colour/i, 'keystroke-display': /label chip/i,
    'locked-zoom-target': /idle drift/i, 'blur-pixelate-mask': /privacy/i, 'typing-tick': /typing tick/i, 'shorts-caption': /three words/i, 'punch-in-2x': /transition budget/i, 'big-keyword-overlay': /three words/i, 'webcam-bubble': /face/i, 'two-step-punch-in': /transition budget|cause/i, 'held-screen-cutaway': /face/i,
  }
  for (const [id, re] of Object.entries(rules)) {
    assert.equal(byId.get(id).rule, 'warn', id)
    assert.match(byId.get(id).ruleNote, re, id)
  }
})

test('UI design looks are not screen-only, and the spotlight note says no dim was measured', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  // they are looks, not recording techniques: style and transition fit both kinds of video, never screen alone
  for (const id of ['bento-grid', 'glassmorphism', 'neumorphism', 'skeleton-loader']) assert.notEqual(byId.get(id).scope, 'screen', id)
  assert.match(byId.get('highlight-mask').ruleNote ?? '', /no dim|not measured/i)
})

// The scope rule. Style, type, sound and transition fit both kinds of video; camera, lens, light and grade, and animation
// are scene moves. The research on screen recordings (pass 2, Part B) moves some across: 2D camera moves, overlay motion
// primitives and the faint finishing layer fit both; scene-only looks in type and transition (3D, film damage, wipes
// that hide the screen) are scene. The components made for screen recordings are screen, and a few of those fit scenes too.
const BOTH_CATS = new Set(['style', 'type', 'sound', 'transition'])
const SCREEN_ONLY = ['auto-click-sound', 'blur-pixelate-mask', 'click-ripple', 'dead-time-speed-up', 'device-frame', 'held-screen-cutaway', 'highlight-box', 'highlight-mask', 'idle-cap-speed-ladder', 'idle-cursor-hide', 'keystroke-display', 'locked-zoom-target', 'punch-in-2x', 'recording-setup', 'rounded-window-frame', 'saved-backdrop-preset', 'screen-cut-cadence', 'screen-glow-vignette-sharpen', 'screen-music-bed', 'smoothed-cursor', 'soft-window-shadow', 'solid-privacy-patch', 'two-step-punch-in', 'typing-tick', 'upload-bitrate-target', 'webcam-bubble', 'zoom-motion-blur', 'zoom-soft-curve', 'zoom-spring-settle', 'zoom-to-line', 'zoomed-pull-quote']
const SCREEN_AND_SCENE = ['big-keyword-overlay', 'hard-cut', 'heading-card', 'master-loudness', 'result-click-tone', 'shorts-caption', 'terminal-screen', 'type-on', 'zoom-whoosh']
// pass 2, Part A: 43 new screen recording components (step-label left out, it is a label chip)
const NEW_SCREEN = ['cursor-follow-deadzone', 'adjacent-zoom-pan', 'zoom-intensity-preset', 'zoom-snapback', 'scrolling-capture-pan', 'device-orbit-showcase', 'zoom-lead-in', 'cursor-tilt-perspective', 'cursor-magnifier', 'crop-reframe', 'screen-split-layout', 'before-after-split', 'screen-pip-inset', 'browser-chrome-hide', 'cursor-spotlight', 'cursor-halo', 'clean-cursor-replace', 'cursor-trail', 'touch-gesture-callout', 'hotspot-pulse-marker', 'code-line-focus', 'code-chunk-reveal', 'undo-reverse-insert', 'changed-line-flash', 'line-emoji-note', 'cursor-click-spring', 'cursor-hide-while-typing', 'cursor-loop-return', 'synthetic-cursor-path', 'cursor-continuity-bridge', 'pause-trim-cut', 'layout-switch', 'typing-segment-speed', 'syntax-contrast-theme', 'ambient-backdrop-glow', 'zoom-detail-upscale']
const NEW_BOTH = ['stress-word-micro-punch', 'ink-annotation-fade', 'in-during-out-behavior', 'word-highlight-caption', 'freeze-frame-hold', 'voice-cleanup', 'filler-trim']
// Part B: scene categories with members that work on a flat picture or an overlay
const CAMERA_2D = ['pan', 'tilt', 'dolly-in', 'pull-out', 'static-lock', 'crash-zoom', 'emphasis-push', 'yoyo-zoom', 'whip-pan', 'zoom-lens', 'parallax-layers', 'center-framing', 'rule-of-thirds', 'symmetry', 'leading-lines', 'negative-space', 'frame-within-frame', 'shot-close', 'shot-cowboy', 'shot-establishing', 'shot-extreme-close', 'shot-extreme-wide', 'shot-full', 'shot-medium-close', 'shot-medium-wide', 'shot-medium', 'shot-wide']
const FINISHING_LAYER = ['bloom', 'film-grain', 'halation', 'mono-accent', 'motion-blur', 'paper-grain', 'vignette']
const ANIMATION_BOTH = ['m3-effects-fade', 'm3-emphasized-accelerate', 'm3-emphasized-decelerate', 'm3-spatial-spring', 'm3-standard-ease', 'scale-down', 'scale-in', 'scale-out', 'scale-up', 'slide-bck', 'slide-fwd', 'slide-in-bck', 'slide-in-blurred', 'slide-in-elliptic', 'slide-in-fwd', 'slide-in', 'slide-out-bck', 'slide-out-blurred', 'slide-out-elliptic', 'slide-out-fwd', 'slide-out', 'slide-rotate', 'slide', 'fade-up', 'bounce-attention', 'bounce-in', 'bounce-out', 'spring-pop', 'anticipation', 'press-feedback', 'list-stagger', 'series-build', 'hold-still', 'pulse-emphasis', 'dialog-open', 'count-up', 'draw-on-stroke', 'overlay-scale-back', 'quick-exit', 'word-slide-up', 'ken-burns']
// Part B: both categories with members that would hide or restyle the screen
const TYPE_SCENE = ['puffy-type', 'text-flicker-glow', 'text-shadow-pop', 'text-shadow-drop', 'weight-morph-type', 'letter-stagger']
const TRANSITION_SCENE = ['film-burn', 'light-leak', 'glitch-transition', 'page-turn', 'cube', 'flip-card', 'grid-reveal', 'shape-wipe', 'ripple-dissolve', 'color-flood', 'wash', 'iris-close', 'defocus-transition']
// pass 3: route-follow and the motion collections pass (pixel-sort-transition and card-carousel-3d left out)
const PASS3 = ['route-follow', 'map-region-fill', 'map-earth-zoom', 'glass-lens-refraction', 'paper-tear-transition', 'halftone-dot-wipe', 'frame-break-pop', 'type-z-tunnel', 'splat-flythrough']
const PASS3_BOTH = ['glass-lens-refraction', 'frame-break-pop']
const PASS3_SCENE = ['paper-tear-transition', 'halftone-dot-wipe', 'type-z-tunnel']
// pass 4: second collections pass 
const PASS4 = ['bar-chart-race', 'line-tip-tracer', 'size-comparison-lineup', 'light-sweep-shine', 'pass-cycle-breakdown']
const PASS4_BOTH = ['bar-chart-race', 'line-tip-tracer']
// pass 5: gap fill (waveform, gradient, dark UI, 3D icons, anamorphic, split-flap, soft shadow, callout)
const PASS5 = ['waveform-line', 'gradient-backdrop', 'dark-ui', '3d-icons', 'anamorphic-2x', 'split-flap', 'soft-shadow', 'callout', 'data-sonification']
const PASS5_BOTH = ['soft-shadow', 'callout']
const PASS5_SCENE = ['3d-icons', 'split-flap']
const SCREEN_ALL = [...SCREEN_ONLY, ...NEW_SCREEN, 'setting-to-result']
const BOTH_ALL = [...SCREEN_AND_SCENE, ...NEW_BOTH, ...CAMERA_2D, ...FINISHING_LAYER, ...ANIMATION_BOTH, ...PASS3_BOTH, ...PASS4_BOTH, ...PASS5_BOTH]
const SCENE_ALL = [...TYPE_SCENE, ...TRANSITION_SCENE, ...PASS3_SCENE, ...PASS5_SCENE]
const wantScope = (c) => (SCREEN_ALL.includes(c.id) ? 'screen' : BOTH_ALL.includes(c.id) ? 'both' : SCENE_ALL.includes(c.id) ? 'scene' : BOTH_CATS.has(c.cat) ? 'both' : 'scene')

test('scopes follow the category rule, with every exception named', () => {
  const { components } = loadCatalog()
  const off = components.filter((c) => c.scope !== wantScope(c)).map((c) => `${c.id}: ${c.scope}, rule says ${wantScope(c)}`)
  assert.deepEqual(off, [])
  const named = [...SCREEN_ALL, ...BOTH_ALL, ...SCENE_ALL]
  assert.equal(new Set(named).size, named.length, 'an id is named twice')
  for (const id of named) assert.ok(components.some((c) => c.id === id), id)
})

test('the library counts: 477 components, and what each switch option shows', () => {
  const { components } = loadCatalog()
  const n = (s) => components.filter((c) => c.scope === s).length
  assert.equal(components.length, 477)
  assert.deepEqual({ screen: n('screen'), both: n('both'), scene: n('scene') }, { screen: 68, both: 254, scene: 155 })
  // the switch: Screen recording shows screen and both, Scene shows scene and both
  assert.equal(n('screen') + n('both'), 322)
  assert.equal(n('scene') + n('both'), 409)
})

test('pass 2 components: step-label is left out, weak evidence is marked, the 3D moves say hero or outro only', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  assert.equal(byId.has('step-label'), false, 'step-label is a label chip')
  for (const id of [...NEW_SCREEN, ...NEW_BOTH]) {
    const c = byId.get(id)
    assert.ok(c, id)
    assert.ok(c.numbers.length >= 1, `${id}: no numbers; write a missing value as UNVERIFIED`)
  }
  // the research tagged these UNVERIFIED, or they publish no number for the value that matters: each carries an UNVERIFIED number
  const weak = ['stress-word-micro-punch', 'before-after-split', 'cursor-trail', 'ink-annotation-fade', 'code-chunk-reveal', 'undo-reverse-insert', 'changed-line-flash', 'line-emoji-note', 'syntax-contrast-theme',
    'cursor-follow-deadzone', 'zoom-intensity-preset', 'zoom-snapback', 'scrolling-capture-pan', 'device-orbit-showcase', 'cursor-tilt-perspective', 'screen-split-layout', 'screen-pip-inset', 'cursor-spotlight', 'cursor-halo',
    'touch-gesture-callout', 'hotspot-pulse-marker', 'code-line-focus', 'cursor-hide-while-typing', 'cursor-loop-return', 'synthetic-cursor-path', 'cursor-continuity-bridge', 'freeze-frame-hold', 'voice-cleanup', 'filler-trim',
    'ambient-backdrop-glow', 'zoom-detail-upscale']
  for (const id of weak) assert.ok(unverifiedOf(byId.get(id)).length >= 1, `${id}: weak evidence is not marked`)
  for (const id of ['device-orbit-showcase', 'cursor-tilt-perspective']) {
    assert.match(byId.get(id).desc, /hero or outro shot only, at most once a video/i, id)
    assert.equal(byId.get(id).rule, 'warn', id)
  }
})

test('pass 3 components: each is there, skipped ones stay out, house flags are in the description, weak values are marked', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  for (const id of ['pixel-sort-transition', 'card-carousel-3d']) assert.equal(byId.has(id), false, id)
  for (const id of PASS3) assert.ok(byId.get(id), id)
  for (const id of PASS3.filter((x) => x !== 'route-follow')) {
    assert.match(byId.get(id).desc, /House rule: /, `${id}: house-rule flag missing from desc`)
    assert.ok(unverifiedOf(byId.get(id)).length >= 1, `${id}: the report left a value unverified`)
  }
  const route = byId.get('route-follow')
  assert.deepEqual(route.numbers.map((x) => x.tag), ['OPINION', 'CONVENTION', 'CONVENTION'])
  assert.ok(route.goes.includes('draw-on-stroke') && route.goes.includes('tracking-shot'))
  // extensions to existing ids
  assert.ok(byId.get('object-carry').variants.includes('Airplane window'))
  assert.ok(byId.get('mask-wipe').variants.includes('Subject in front'))
  assert.ok(byId.get('abstract-loop').variants.includes('Concentric expand'))
  assert.ok(byId.get('bounce-in').numbers.some((x) => /2 frames before the first bounce/.test(x.v)))
  assert.ok(byId.get('on-twos').numbers.some((x) => /Posterize Time at 12 fps inside a 24 fps comp/.test(x.v) && x.tag === 'CONVENTION'))
  assert.match(byId.get('m3-emphasized-decelerate').desc, /camera ease/)
})

test('pass 4 components: each is there with its house-rule flag, extensions landed', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  for (const id of PASS4) assert.match(byId.get(id)?.desc ?? '', /House rule: /, id)
  assert.equal(byId.get('light-sweep-shine').scope, 'scene', 'never on screen recordings')
  for (const id of ['film-grain', 'scratch-on-film']) assert.ok(byId.get(id).variants.includes('Gate weave'), id)
  assert.ok(byId.get('magic-move').variants.includes('Token match'))
  for (const id of ['list-stagger', 'grid-reveal']) assert.ok(byId.get(id).variants.includes('Radial order'), id)
  for (const id of ['list-stagger', 'parenting']) assert.ok(byId.get(id).variants.includes('Overlap'), id)
  assert.ok(byId.get('map-region-fill').variants.includes('Value ramp'))
  assert.ok(byId.get('m3-emphasized-decelerate').numbers.some((x) => x.v === 'easeOutExpo cubic-bezier(0.16, 1, 0.3, 1)' && x.tag === 'MEASURED'))
  for (const id of ['swing', 'parallax-layers']) assert.ok(!(byId.get(id).variants ?? []).some((v) => /lamp|poster/i.test(v)), `${id}: skipped extension`)
})

test('pass 5 components: each gap is filled and carries its house-rule flag', () => {
  const byId = new Map(raw.map((r) => [r.c.id, r.c]))
  for (const id of PASS5) assert.match(byId.get(id)?.desc ?? '', /House rule: /, id)
  assert.equal(byId.get('anamorphic-2x').cat, 'lens')
  assert.match(byId.get('data-sonification').desc, /owner's exception.*12 dB.*one effect cue/)
  assert.match(byId.get('callout').ruleNote, /label chip/)
})

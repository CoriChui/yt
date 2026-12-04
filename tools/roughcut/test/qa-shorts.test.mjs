// The Shorts QA rules (lib/qa-shorts.mjs).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { plainStyle, steppedStyle } from '../../motion/test/helpers/styles.mjs'
import {
  checkCornerText, checkCropScale, checkEdgeText, checkEncode, checkEndsOnResult, checkShortRender, checkFirstFrame, checkFollowMoves, checkFootageShare,
  checkHoldMotion, checkIllustrationRun, checkInsetText, checkLength, checkMediaOrigin, checkPanelFill, checkSyntheticMarked, checkSafeZone,
  checkCaptionType, checkTextSize, checkVoiceStart, firstVoiceSec, checkWhiteFlash, shortReading,
} from '../lib/qa-shorts.mjs'
import { RULES, checkWaivers, isNeverWaivable } from '../lib/qa-waivers.mjs'

const { config: base } = loadConfig(null)

test('shorts-no-watermark: media under raw passes, a file in Downloads fails, named on the beat that plays it', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-qa-shorts-')))
  const config = { ...base, paths: { ...base.paths, output: path.join(root, 'out') } }
  fs.mkdirSync(path.join(root, 'raw'))
  const raw = { media: { A: 'raw/session.mp4', B: path.join(root, 'out', 'focus', 'x.mp4'), C: '~/Downloads/clip.mp4' }, beats: [{ src: 'A' }, { src: 'C' }] }
  const r = checkMediaOrigin(raw, { root, config })
  assert.equal(r.length, 1)
  assert.equal(r[0].beat, 2)
  assert.equal(r[0].severity, 'error')
  assert.match(r[0].evidence, /^media "C" is .*Downloads\/clip\.mp4, outside raw, casts, voice and the output folder; a Short uses only the original recordings and renders from real code$/)
  // a stack bottom counts as playing it
  const s = checkMediaOrigin({ media: { C: '/elsewhere/c.mp4' }, beats: [{ src: 'A' }, { src: 'A', frame: { mode: 'stack', bottom: { src: 'C' } } }] }, { root, config })
  assert.equal(s[0].beat, 2)
  // a folder named raw-ish next to raw does not count
  assert.equal(checkMediaOrigin({ media: { A: 'rawish/a.mp4' }, beats: [] }, { root, config }).length, 1)
})

test('shorts-no-watermark: a platform word in a corner warns', () => {
  const r = checkCornerText([{ beat: 2, t: 3.25, corner: 'bottom right', text: '@someone TikTok' }, { beat: 1, t: 0, corner: 'top left', text: 'ROOM 1' }], base)
  assert.deepEqual(r, [{ beat: 2, rule: 'shorts-no-watermark', severity: 'warn', t: 3.25, evidence: '"tiktok" in the bottom right corner at 3.3 s: a platform\'s watermark?' }])
})

// 2026-11-25, owner: "Yes, everywhere": a Short may be read by the clone. Its cloned beats carry synthetic, as on the long cut.
test('shorts-synthetic-unmarked: a cloned beat with no mark fails; marked, booth or no reading passes', () => {
  const side = { clone: true, mode: 'read', lines: [{ n: 1, beat: 1, label: 'Hook', line: 'It failed.' }, { n: 2, beat: 2, label: 'Fail', line: 'Then it broke.' }] }
  const files = { '/s/voice.json': side, '/s/p1.json': { clone: false } }
  const exists = (f) => f in files
  const read = (f) => files[f]
  const raw = { beats: [{ label: 'Hook', voice: 'It failed.' }, { label: 'Fail', voice: 'Then it broke.', synthetic: "a line in the owner's cloned voice" }, { label: 'Win' }] }
  const r = checkSyntheticMarked(raw, { voiceFile: '/s/voice.wav', pieces: ['/s/p1.wav'], list: 'shorts/demo/cut.json', exists, read })
  assert.deepEqual(r.map(f => [f.beat, f.rule, f.severity, f.evidence]), [[1, 'shorts-synthetic-unmarked', 'error', "the line is in the owner's cloned voice (/s/voice.wav) and has no synthetic mark; run yt voice clone mark shorts/demo/cut.json --write, and tick the synthetic box at upload"]])
  // a piece read by the clone counts too
  const piece = checkSyntheticMarked(raw, { voiceFile: null, pieces: ['/s/voice.loud.wav'], exists, read })
  assert.deepEqual(piece.map(f => f.beat), [1])
  raw.beats[0].synthetic = "a line in the owner's cloned voice"
  assert.deepEqual(checkSyntheticMarked(raw, { voiceFile: '/s/voice.wav', exists, read }), [])
  assert.deepEqual(checkSyntheticMarked({ beats: [{ voice: 'x' }] }, { voiceFile: '/s/p1.wav', exists, read }), [])
  assert.deepEqual(checkSyntheticMarked(raw, {}), [])
})

test('the Short reading is voice.file and the pieces of voice.json next to the list', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-qa-shorts-v-')))
  const dir = path.join(root, 'shorts', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'voice.json'), JSON.stringify({ pieces: [{ file: 'take-1.wav' }] }))
  const r = shortReading({ root, config: { ...base, voice: { file: 'shorts/demo/voice.wav' } }, file: path.join(dir, 'cut.json') })
  assert.deepEqual(r, { voiceFile: path.join(dir, 'voice.wav'), pieces: [path.join(dir, 'take-1.wav')] })
  assert.deepEqual(shortReading({ root, config: { ...base, voice: { file: null } }, file: path.join(root, 'shorts', 'none', 'cut.json') }), { voiceFile: null, pieces: [] })
})

test('the Shorts rules are known to the waiver check; an unmarked cloned beat can never be waived', () => {
  for (const r of ['shorts-no-watermark', 'shorts-synthetic-unmarked']) assert.ok(RULES.includes(r), r)
  assert.equal(isNeverWaivable('shorts-synthetic-unmarked'), true)
  assert.equal(isNeverWaivable('shorts-no-watermark'), false)
  assert.ok(!RULES.includes('shorts-no-synthetic'))
  assert.deepEqual(checkWaivers([{ n: 1, label: 'Hook', allow: ['shorts-no-synthetic'], why: 'an old waiver' }]), [])
  assert.deepEqual(checkWaivers([{ n: 2, label: 'Fail', allow: ['shorts-synthetic-unmarked'], why: 'x' }]).map(w => w.evidence), ['waives "shorts-synthetic-unmarked": a line in the cloned voice is always marked synthetic; run yt voice clone mark --write'])
  const skill = fs.readFileSync(new URL('../../../skills/video-qa/SKILL.md', import.meta.url), 'utf8')
  for (const r of ['shorts-no-watermark', 'shorts-synthetic-unmarked']) assert.ok(skill.includes(`\`${r}\``), r)
  assert.ok(!skill.includes('shorts-no-synthetic'))
})

// ---- the rules from the layout and the plans (Task 11) ----

const cfg = { ...base, shorts: { ...base.shorts, style: plainStyle() } }
// a kit with no caption slot: captions and the type column share the word slot, the shape the slot was added to fix
const { captionSlot: _drop, ...kitShared } = base.shorts.kit
const shared = { ...cfg, shorts: { ...cfg.shorts, kit: kitShared } }
const Q = base.shorts.qa
// a focus plan: target boxes in frame pixels, the camera as { s, tx, ty } (screen x = s * x + tx)
const sample = (t, x, y, w = 300, h = 40, cam = { s: 1, tx: 0, ty: 0 }) => ({ t, seen: true, target: { x, y, w, h }, cam })
const plan = (samples, reframe = { mode: 'follow', windows: [{ t: 0, x: 0, y: 0, w: 1215, h: 2160, move: false }], upscale: 0.89, found: true, sharp: false }) => ({ samples, reframe })

test('shorts-safe-zone: a target outside the safe box, a target never found, captions and type inside', () => {
  const ok = checkSafeZone({ items: [{ beat: 1, start: 0, text: 'BOOTS', props: plan([sample(0, 300, 600), sample(0.5, 300, 610)]) }], beats: [{ n: 1, start: 0, end: 3 }], config: cfg })
  assert.deepEqual(ok, [])
  const [f] = checkSafeZone({ items: [{ beat: 2, start: 3, text: 'BOOTS', props: plan([sample(0, 300, 600), sample(0.5, 700, 1300)]) }], beats: [{ n: 2, start: 3, end: 6 }], config: cfg })
  assert.equal(f.rule, 'shorts-safe-zone')
  assert.equal(f.severity, 'error')
  assert.equal(f.evidence, 'the target "BOOTS" sits at 700-1000, 1300-1340, outside the safe box 65-888, 290-1250, at 3.5 s')
  // the camera moves the target: screen x = s * x + tx
  const [g] = checkSafeZone({ items: [{ beat: 1, start: 0, text: 'X', props: plan([sample(0, 300, 600, 300, 40, { s: 1, tx: -260, ty: 0 })]) }], beats: [{ n: 1, start: 0, end: 3 }], config: cfg })
  assert.match(g.evidence, /sits at 40-340, 600-640/)
  // a target at the recording's edge gives the error and no exception
  assert.equal(checkSafeZone({ items: [{ beat: 1, start: 0, text: 'EDGE', props: plan([sample(0, 0, 0, 120, 40)]) }], beats: [{ n: 1, start: 0, end: 3 }], config: cfg }).length, 1)
  const lost = plan([{ t: 0, seen: false, target: null, cam: { s: 1, tx: 0, ty: 0 } }], { mode: 'follow', windows: [{ t: 0, x: 0, y: 0, w: 1215, h: 2160, move: false }], upscale: 0.89, found: false, sharp: false })
  assert.deepEqual(checkSafeZone({ items: [{ beat: 1, start: 0, text: 'GONE', props: lost }], beats: [{ n: 1, start: 0, end: 3 }], config: cfg }).map((x) => x.evidence), ['the follow target "GONE" was never found, so the window could not follow it'])
  // the kit's own captions and type sit in the word slot, inside the safe box
  const short = { composition: 'Short', props: { beats: { 1: { type: [{ text: 'IT BOOTS' }] } } } }
  assert.deepEqual(checkSafeZone({ items: [], cues: [{ start: 0, end: 1, words: [{ text: 'boots' }] }], short, beats: [{ n: 1, start: 0, end: 3 }], config: cfg }), [])
  // a kit whose word slot runs past the safe box is caught
  const wide = { ...cfg, shorts: { ...cfg.shorts, kit: { ...cfg.shorts.kit, column: { x0: 20, x1: 886 } } } }
  const out = checkSafeZone({ items: [], cues: [{ start: 0, end: 1, words: [{ text: 'boots' }] }], short, beats: [{ n: 1, start: 0, end: 3 }], config: wide }).map((x) => x.evidence)
  assert.ok(out.includes('the type "IT BOOTS" runs to x 20, past the safe box\'s left edge (65)'), out.join('\n'))
})

test('shorts-caption-type: the gta6 shape, a cue over each type line in one slot, is caught; the caption slot clears it', () => {
  // beat 3 "ROADS RACE" at 0.7 s, beat 6 "PALMS, BENCHES": the other words of the voice land in the same band
  const short = { composition: 'Short', props: { beats: { 1: { type: [{ text: 'ONE PROMPT', at: 1.1 }] }, 2: { type: [{ text: 'ROADS RACE', at: 0.7 }] } } } }
  const beats = [{ n: 1, start: 0, end: 5 }, { n: 2, start: 5, end: 10 }]
  const cues = [{ start: 1.5, end: 2, words: [{ text: 'Robot' }] }, { start: 6, end: 6.5, words: [{ text: 'roads' }, { text: 'race' }, { text: 'cars' }] }]
  const shared3 = checkCaptionType({ cues, short, beats, config: shared })
  assert.equal(shared3.length, 2)
  assert.deepEqual(shared3.map((f) => f.rule), ['shorts-caption-type', 'shorts-caption-type'])
  assert.deepEqual(checkCaptionType({ cues, short, beats, config: cfg }), [])
  // a caption slot that reaches into the word slot is caught the same way
  const bad = { ...cfg, shorts: { ...cfg.shorts, kit: { ...cfg.shorts.kit, captionSlot: { y0: 380, y1: 520 } } } }
  assert.equal(checkCaptionType({ cues, short, beats, config: bad }).length, 2)
  // a Short with no type or counter keeps the old slot: nothing to separate, nothing flagged
  const plain = { composition: 'Short', props: { beats: { 1: { hero: 'full' } } } }
  assert.deepEqual(checkCaptionType({ cues, short: plain, beats, config: cfg }), [])
})

test('shorts-caption-type: the caption slot is inside the safe box and clear of the word slot (kit geometry)', () => {
  const { captionSlot, wordSlot } = base.shorts.kit
  const safe = base.shorts.safeBox
  assert.ok(captionSlot.y0 >= safe.y0 && captionSlot.y1 <= safe.y1)
  assert.ok(captionSlot.y0 >= wordSlot.y1)
  const short = { composition: 'Short', props: { beats: { 1: { type: [{ text: 'ONE PROMPT', at: 0 }] } } } }
  const out = checkSafeZone({ items: [], cues: [{ start: 0, end: 1, words: [{ text: 'Robot' }] }], short, beats: [{ n: 1, start: 0, end: 3 }], config: cfg })
  assert.deepEqual(out, [])
})

test('shorts-caption-type: a caption box over a type line while both show is an error, named on the beat and the time', () => {
  const short = { composition: 'Short', props: { beats: { 1: { type: [{ text: 'TIMER', at: 0 }] } } } }
  const beats = [{ n: 1, start: 0, end: 3 }, { n: 2, start: 3, end: 6 }]
  const stopped = { start: 0.4, end: 0.9, words: [{ text: 'stopped' }, { text: 'at' }] }
  const [f] = checkCaptionType({ cues: [stopped], short, beats, config: shared })
  assert.equal(f.rule, 'shorts-caption-type')
  assert.equal(f.severity, 'error')
  assert.equal(f.beat, 1)
  assert.equal(f.t, 0.4)
  assert.match(f.evidence, /^the caption "stopped at" at 0\.4 s sits over the type "TIMER"/)
  // a cue after the beat's type line is gone (the beat ended), a cue on a beat with no type, and a cue before the line starts: clear
  assert.deepEqual(checkCaptionType({ cues: [{ start: 3.2, end: 3.6, words: [{ text: 'boots' }] }], short, beats, config: shared }), [])
  const later = { composition: 'Short', props: { beats: { 1: { type: [{ text: 'TIMER', at: 2 }] } } } }
  assert.deepEqual(checkCaptionType({ cues: [stopped], short: later, beats, config: shared }), [])
  // with exit cut a line ends when the next one starts; a cue after that clears the first line but meets the second
  const two = { composition: 'Short', props: { beats: { 1: { type: [{ text: 'TIMER', at: 0 }, { text: 'STOP', at: 1 }] } } } }
  const cut = { ...shared, shorts: { ...shared.shorts, style: { ...shared.shorts.style, exit: 'cut' } } }
  const r = checkCaptionType({ cues: [{ start: 1.2, end: 1.6, words: [{ text: 'stopped' }] }], short: two, beats, config: cut })
  assert.equal(r.length, 1)
  assert.match(r[0].evidence, /the type "STOP"/)
  // no Short shot, no style: nothing to check
  assert.deepEqual(checkCaptionType({ cues: [stopped], short: null, beats, config: shared }), [])
})

test('shorts-caption-type: with the climb exit the earlier line stays up, dim and stepped, until it leaves the safe box', () => {
  const climb = { ...shared, shorts: { ...shared.shorts, style: steppedStyle() } }
  const beats = [{ n: 1, start: 0, end: 3 }]
  const stopped = (start, end) => ({ start, end, words: [{ text: 'stopped' }] })
  // small lines: the earlier one is stepped up 76 px, still inside the safe box, over where the caption is drawn
  const small = { props: { beats: { 1: { type: [{ text: 'TIMER TWO', at: 0, size: 60 }, { text: 'GO', at: 1, size: 60 }] } } } }
  const r = checkCaptionType({ cues: [stopped(1.5, 1.8)], short: small, beats, config: climb })
  assert.equal(r.length, 1)
  assert.match(r[0].evidence, /the type "TIMER TWO"/)
  assert.equal(r[0].t, 1.5)
  // the same cue under exit cut: that line is gone from 1 s
  const cut = shared
  assert.deepEqual(checkCaptionType({ cues: [stopped(1.5, 1.8)], short: small, beats, config: cut }), [])
  // full-size lines: the earlier one climbs out of the safe box on the first step, so a late cue is clear
  const big = { props: { beats: { 1: { type: [{ text: 'TIMER TWO', at: 0 }, { text: 'GO', at: 1 }] } } } }
  assert.deepEqual(checkCaptionType({ cues: [stopped(1.5, 1.8)], short: big, beats, config: climb }), [])
})

test('shorts-caption-type: a caption over the counter value, from its at to the beat end', () => {
  const short = { props: { beats: { 1: { counter: { to: 4242, at: 0.2 } } } } }
  const beats = [{ n: 1, start: 0, end: 3 }, { n: 2, start: 3, end: 6 }]
  const stopped = (start, end) => ({ start, end, words: [{ text: 'stopped' }] })
  assert.deepEqual(checkCaptionType({ cues: [stopped(0, 0.15)], short, beats, config: shared }), [])
  const [f] = checkCaptionType({ cues: [stopped(1, 1.3)], short, beats, config: shared })
  assert.equal(f.rule, 'shorts-caption-type')
  assert.equal(f.beat, 1)
  assert.match(f.evidence, /sits over the counter 4242/)
  // after the count lands it still shows, to the beat's end; the next beat is clear
  assert.equal(checkCaptionType({ cues: [stopped(2.5, 2.9)], short, beats, config: shared }).length, 1)
  assert.deepEqual(checkCaptionType({ cues: [stopped(3.2, 3.6)], short, beats, config: shared }), [])
})

test('shorts-length: 15 to 40 s', () => {
  assert.deepEqual(checkLength(15, cfg), [])
  assert.deepEqual(checkLength(40, cfg), [])
  assert.equal(checkLength(12, cfg)[0].evidence, 'the Short is 0:12.0; it runs 15 to 40 s')
  assert.equal(checkLength(41.25, cfg)[0].evidence, 'the Short is 0:41.3; it runs 15 to 40 s')
  assert.equal(checkLength(12, cfg)[0].severity, 'error')
})

test('shorts-voice-start: within 0.3 s; no voice yet warns, and errors in a final', () => {
  assert.deepEqual(checkVoiceStart(0.3, { config: cfg }), [])
  const [f] = checkVoiceStart(0.5, { config: cfg })
  assert.equal(f.severity, 'error')
  assert.equal(f.evidence, 'the hook voice starts at 0.5 s; it starts within 0.3 s of frame 0')
  assert.equal(checkVoiceStart(null, { config: cfg })[0].severity, 'warn')
  assert.equal(checkVoiceStart(null, { config: cfg })[0].evidence, 'no voice yet')
  assert.equal(checkVoiceStart(null, { config: cfg, final: true })[0].severity, 'error')
})

test('shorts-voice-start: words shown as type are not captioned, so beat 1 voiceAt is the start when earlier', () => {
  assert.equal(firstVoiceSec([{ start: 1.4 }], { voiceAt: 0.2 }), 0.2)
  assert.equal(firstVoiceSec([{ start: 0.1 }], { voiceAt: 0.2 }), 0.1)
  assert.equal(firstVoiceSec([{ start: 1.4 }], {}), 1.4)
  assert.equal(firstVoiceSec([], { voiceAt: 0.2 }), null)
})

test('shorts-first-frame: picture, text at 0, and not a wall of text', () => {
  const type1 = { props: { beats: { 1: { type: [{ text: 'IT BOOTS', at: 0 }] } } } }
  const cues = [{ start: 0, end: 0.5, words: [{ text: 'it' }] }]
  assert.deepEqual(checkFirstFrame({ firstShare: 0.2, cues, short: null, config: cfg }), [])
  assert.deepEqual(checkFirstFrame({ firstShare: 0.2, cues: [], short: type1, config: cfg }), [])
  assert.equal(checkFirstFrame({ firstShare: 0.001, cues, config: cfg })[0].evidence, 'frame 0 has no picture')
  const late = checkFirstFrame({ firstShare: 0.2, cues: [{ start: 0.8, end: 1, words: [{ text: 'it' }] }], config: cfg })
  assert.equal(late[0].evidence, 'frame 0 has no text: the hook\'s first caption chunk starts at 0.8 s')
  assert.equal(late[0].severity, 'error')
  const none = checkFirstFrame({ firstShare: 0.2, cues: [], config: cfg })
  assert.equal(none[0].severity, 'warn')
  assert.equal(checkFirstFrame({ firstShare: 0.2, cues: [], config: cfg, final: true })[0].severity, 'error')
  const wall = checkFirstFrame({ firstShare: 0.2, cues, config: cfg, ocr: { words: Q.firstFrameMaxWords + 2, textShare: 0.1 } })
  assert.equal(wall[0].evidence, `frame 0 is ${Q.firstFrameMaxWords + 2} words of text; it shows the hook over real picture`)
  const big = checkFirstFrame({ firstShare: 0.2, cues, config: cfg, ocr: { words: 3, textShare: 0.4 } })
  assert.equal(big[0].evidence, 'frame 0 is text over 40% of the frame; it shows the hook over real picture')
})

test('shorts-ends-on-result: the last beat shows the artifact, not a stand-in', () => {
  const raw = (last) => ({ beats: [{ src: 'A', shows: 'artifact' }, last] })
  assert.deepEqual(checkEndsOnResult(raw({ src: 'A', shows: 'artifact' }), null), [])
  assert.deepEqual(checkEndsOnResult(raw({ src: 'A', shows: 'explain', built: true }), null), [])
  const [f] = checkEndsOnResult(raw({ src: 'A', shows: 'explain' }), null)
  assert.equal(f.beat, 2)
  assert.equal(f.evidence, 'the last beat shows explain; a Short ends on the result (built or shows: artifact)')
  const short = { props: { beats: { 2: { standIn: { kind: 'bytes' } } } } }
  assert.equal(checkEndsOnResult(raw({ placeholder: 2, shows: 'artifact' }), short)[0].evidence, 'the last beat is a stand-in; a Short ends on the result, not an illustration')
})

test('shorts-crop-scale: a 1920x1080 recording under follow is 1.78x; with sharp only a note', () => {
  const rf = (upscale, sharp = false) => ({ mode: 'follow', windows: [{ t: 0, x: 0, y: 0, w: 608, h: 1080, move: false }], upscale, found: true, sharp })
  assert.deepEqual(checkCropScale([{ beat: 1, reframe: rf(0.89), src: { w: 3840, h: 2160 }, view: { w: 1080, h: 1920 } }], cfg), [])
  const [e] = checkCropScale([{ beat: 1, reframe: rf(1.78), src: { w: 1920, h: 1080 }, view: { w: 1080, h: 1920 } }], cfg)
  assert.equal(e.severity, 'error')
  assert.equal(e.evidence, 'the window is shown at 1.78x (a 1080x1920 view needs a recording 1920 px tall at 1x; this one is 1920x1080)')
  assert.equal(checkCropScale([{ beat: 1, reframe: rf(1.3), src: { w: 2560, h: 1477 }, view: { w: 1080, h: 1920 } }], cfg)[0].severity, 'warn')
  const [n] = checkCropScale([{ beat: 1, reframe: rf(1.78, true), src: { w: 1920, h: 1080 }, view: { w: 1080, h: 1920 } }], cfg)
  assert.equal(n.severity, 'info')
  assert.match(n.evidence, /hard pixels/)
})

test('shorts-text-size: the target line box is 36 px on the frame or more', () => {
  assert.deepEqual(checkTextSize([{ beat: 1, props: plan([sample(0, 300, 600, 300, 40), sample(0.5, 300, 600, 300, 40)]) }], cfg), [])
  const [f] = checkTextSize([{ beat: 2, props: plan([sample(0, 300, 600, 300, 28), sample(0.5, 300, 600, 300, 28)]) }], cfg)
  assert.equal(f.severity, 'error')
  assert.equal(f.evidence, 'the target text is 28 px tall on the 1080x1920 frame; it needs 36 px (shorts.reframe.minTextPx) to read on a phone')
  // the camera's scale counts
  assert.deepEqual(checkTextSize([{ beat: 1, props: plan([sample(0, 300, 600, 300, 28, { s: 1.5, tx: 0, ty: 0 })]) }], cfg), [])
})

test('shorts-follow-moves: follow moves, depth moves and the spine against the budget', () => {
  const moves = (n) => plan([], { mode: 'follow', windows: [{ t: 0, move: false }, ...Array.from({ length: n }, (_, i) => ({ t: i + 1, move: true }))], upscale: 0.89, found: true, sharp: false })
  const short = { props: { beats: { 2: { depth: { cause: { x: 1, y: 1 } } } }, spine: { steps: [1, 2] } } }
  assert.deepEqual(checkFollowMoves([{ beat: 1, props: moves(1) }], short, cfg), [])
  const [f] = checkFollowMoves([{ beat: 1, props: moves(2) }], short, cfg)
  assert.equal(f.rule, 'shorts-follow-moves')
  assert.equal(f.severity, 'warn')
  assert.equal(f.evidence, '2 follow moves, 1 depth move and the spine count 4 transitions, over the budget of 3')
})

test('shorts-edge-text: text cut at a frame or panel edge', () => {
  const frame = { x: 0, y: 0, w: 1080, h: 1920 }
  const rows = [
    { beat: 1, t: 1.5, panel: 'frame', box: frame, lines: [{ text: '1 1', box: { x: 1060, y: 700, w: 20, h: 40 } }, { text: 'fine line', box: { x: 300, y: 760, w: 300, h: 40 } }] },
    { beat: 2, t: 4.0, panel: 'top panel', box: { x: 0, y: 0, w: 1080, h: 958 }, lines: [{ text: 'TOP-010000', box: { x: 400, y: 0, w: 300, h: 30 } }] },
    { beat: 3, t: 6.0, panel: 'frame', box: frame, lines: [{ text: 'all inside', box: { x: 200, y: 600, w: 300, h: 40 } }] },
  ]
  const out = checkEdgeText(rows, { band: 6 })
  assert.deepEqual(out.map((f) => [f.beat, f.rule, f.severity, f.evidence]), [
    [1, 'shorts-edge-text', 'error', 'text is cut at the right edge of the frame at 1.5 s'],
    [2, 'shorts-edge-text', 'error', 'text is cut at the top edge of the top panel at 4.0 s'],
  ])
})

test('shorts-white-flash: a bright frame between dark ones', () => {
  const rows = [0.01, 0.02, 0.6, 0.01, 0.0].map((share, i) => ({ beat: 2, t: 3 + i / 30, share }))
  const [f] = checkWhiteFlash(rows, Q.whiteFlash)
  assert.equal(f.evidence, 'a white flash at 3.1 s on the dark stage')
  assert.equal(f.severity, 'error')
  // a cut to a bright page that stays is not a flash
  assert.deepEqual(checkWhiteFlash([0.01, 0.6, 0.6, 0.6].map((share, i) => ({ beat: 2, t: i / 30, share })), Q.whiteFlash), [])
})

test('shorts-inset-text: footage shrunk into the under box reads under 36 px', () => {
  const kit = cfg.shorts.kit
  const safe = cfg.shorts.safeBox
  const short = { props: { beats: { 1: { hero: 'under' }, 2: { hero: 'under' }, 3: { hero: 'full' } } } }
  const plans = new Map([[1, plan([sample(0, 300, 600, 300, 60)])], [2, plan([sample(0, 300, 600, 300, 40)])], [3, plan([sample(0, 300, 600, 300, 40)])]])
  const out = checkInsetText({ short, plans, frame: { w: 1080, h: 1920 }, kit, safe, config: cfg })
  // the under box is 818x780; the 1080-wide render is shown at 818/1080
  assert.deepEqual(out.map((f) => [f.beat, f.evidence]), [[2, 'the footage in beat 2 is shrunk into a box; its text is 30 px, under 36 px']])
  assert.equal(out[0].severity, 'error')
})

test('shorts-illustration-run: stand-in in a row over 4 s warns, over 6 s errors', () => {
  const b = (n, len, footage) => ({ n, len, footage })
  assert.deepEqual(checkIllustrationRun([b(1, 3, true), b(2, 2, false), b(3, 2, false), b(4, 3, true)], Q), [])
  const [w] = checkIllustrationRun([b(1, 3, true), b(2, 2.5, false), b(3, 2.5, false), b(4, 3, true)], Q)
  assert.deepEqual([w.beat, w.severity, w.evidence], [2, 'warn', '5.0 s of stand-in in a row'])
  assert.equal(checkIllustrationRun([b(1, 3.5, false), b(2, 3.5, false)], Q)[0].severity, 'error')
})

test('shorts-footage-share: hero-size footage half the runtime, the artifact 30%', () => {
  const short = { props: { beats: { 2: { hero: 'under' } } } }
  const b = (n, len, footage, shows) => ({ n, len, footage, shows })
  assert.deepEqual(checkFootageShare([b(1, 10, true, 'artifact'), b(2, 4, true, 'explain'), b(3, 6, false)], short, Q), [])
  const out = checkFootageShare([b(1, 4, true, 'explain'), b(2, 10, true, 'artifact'), b(3, 6, false)], short, Q).map((f) => [f.severity, f.evidence])
  assert.deepEqual(out, [['warn', 'hero-size footage is 20% of the Short; at least half of it shows the recording big']])
  const art = checkFootageShare([b(1, 12, true, 'explain'), b(2, 2, true, 'artifact'), b(3, 6, false)], {}, Q).map((f) => f.evidence)
  assert.deepEqual(art, ['the artifact is on screen 10% of the Short; it needs 30%'])
})

test('shorts-panel-fill: a pixel picture leaves no bars and scales by whole numbers', () => {
  const box = { w: 818, h: 780 }
  assert.deepEqual(checkPanelFill([{ beat: 1, box, src: { w: 1080, h: 1920 }, sharp: true }]), [])
  assert.deepEqual(checkPanelFill([{ beat: 1, box, src: { w: 256, h: 240 }, sharp: false }]), [])
  const [bars] = checkPanelFill([{ beat: 2, box, src: { w: 256, h: 240 }, sharp: true }])
  assert.equal(bars.evidence, 'the footage in beat 2 leaves bars in its box: 768x720 in 818x780')
  const [half] = checkPanelFill([{ beat: 3, box, src: { w: 256, h: 240 }, sharp: true, scale: 1.5 }])
  assert.equal(half.evidence, 'the pixel picture in beat 3 is scaled 1.5x; a pixel picture scales by whole numbers')
  assert.equal(half.severity, 'error')
})

test('shorts-hold-motion: something lands in the first 0.5 s of each beat', () => {
  const beats = [{ n: 1, footage: true }, { n: 2, footage: false }, { n: 3, footage: false }, { n: 4, footage: false }]
  const short = { props: { beats: { 2: { type: [{ text: 'A', at: 0.2 }] }, 3: { type: [{ text: 'B', at: 0.9 }] }, 4: { depth: { cause: { x: 1, y: 1 } }, counter: { to: 3, at: 1 } } } } }
  const out = checkHoldMotion(beats, short, Q)
  assert.deepEqual(out.map((f) => [f.beat, f.severity, f.evidence]), [[3, 'warn', 'nothing lands in the first 0.5 s of beat 3: its first piece starts at 0.9 s']])
})

test('shorts-encode: a review copy or export under 8 Mbps', () => {
  assert.deepEqual(checkEncode({ file: '/x/review.mp4', bitRate: 12e6 }, Q), [])
  const [f] = checkEncode({ file: '/x/review.mp4', bitRate: 6.2e6 }, Q)
  assert.equal(f.evidence, 'review.mp4 is 6.2 Mbps; a Short is at least 8')
  assert.equal(f.severity, 'error')
  assert.deepEqual(checkEncode({ file: '/x/review.mp4', bitRate: null }, Q), [])
})

test('the Task 11 rules are known rule names and in the video-qa skill', () => {
  const skill = fs.readFileSync(new URL('../../../skills/video-qa/SKILL.md', import.meta.url), 'utf8')
  for (const r of ['shorts-safe-zone', 'shorts-length', 'shorts-voice-start', 'shorts-first-frame', 'shorts-ends-on-result', 'shorts-crop-scale', 'shorts-text-size', 'shorts-follow-moves', 'shorts-edge-text', 'shorts-white-flash', 'shorts-inset-text', 'shorts-illustration-run', 'shorts-footage-share', 'shorts-panel-fill', 'shorts-hold-motion', 'shorts-encode', 'shorts-render']) {
    assert.ok(RULES.includes(r), `${r} in RULES`)
    assert.ok(skill.includes(`\`${r}\``), `${r} in the skill`)
  }
})

test('shorts-render: a Short with a Short shot needs a current Short render, and a preview made after it', () => {
  const ok = { shot: { name: 'short' }, file: '/o/short.mp4', stale: false }
  assert.deepEqual(checkShortRender({ render: ok, previewMs: 2000, renderMs: 1000 }), [])
  assert.deepEqual(checkShortRender({ render: null, previewMs: 1, renderMs: 0 }), [])
  const [none] = checkShortRender({ render: { shot: { name: 'short' }, list: '/m/motion.json', file: null, stale: true } })
  assert.equal(none.rule, 'shorts-render')
  assert.equal(none.severity, 'error')
  assert.equal(none.evidence, 'the Short render of short is not made yet; run yt motion render /m/motion.json')
  const [old] = checkShortRender({ render: { shot: { name: 'short' }, list: '/m/motion.json', file: '/o/short.mp4', stale: true } })
  assert.match(old.evidence, /not current; run yt motion render \/m\/motion\.json/)
  const [before] = checkShortRender({ render: ok, previewMs: 1000, renderMs: 2000 })
  assert.equal(before.evidence, 'the preview was made before the current Short render; run yt cut preview --focus')
  // captions: a preview made by hand before the captions existed has none in the picture
  assert.deepEqual(checkShortRender({ render: ok, previewMs: 2000, renderMs: 1000, captions: { inPreview: true, available: true } }), [])
  assert.deepEqual(checkShortRender({ render: ok, previewMs: 2000, renderMs: 1000, captions: { inPreview: false, available: false } }), [])
  const [nocap] = checkShortRender({ render: ok, previewMs: 2000, renderMs: 1000, captions: { inPreview: false, available: true } })
  assert.equal(nocap.rule, 'shorts-render')
  assert.equal(nocap.severity, 'error')
  assert.equal(nocap.evidence, 'the preview has no captions in its picture, and captions.json exists now; run yt cut preview --focus')
  assert.equal(checkShortRender({ render: ok, captions: { inPreview: undefined, available: true } }).length, 1, 'an older stamp that does not say is not trusted')
})

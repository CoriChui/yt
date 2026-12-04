// The QA rules that hold only for a Short (a portrait cut): only the owner's original recordings (no clip saved from a
// platform, no platform's watermark in a corner), only the owner's own voice (no cloned reading), and the phone rules
// read from the layout, the focus plans and the preview (safe zone, length, first frame, crop scale, text size, ...). Run by qa.mjs
// shortsChecks on a portrait cut. Each check returns flags { beat, rule, severity, t?, evidence }; beat is a beat number.
import fs from 'node:fs'
import path from 'node:path'

import { expandHome } from '../../core/lib/project.mjs'
import { hasWordSlotPieces } from '../../motion/lib/short-style.mjs'
import { captionBoxes } from '../../motion/lib/captions-layout.mjs'
import { coverRect, heroBox } from '../../motion/lib/short-hero.mjs'
import { isBlock } from '../../motion/lib/short-block.mjs'
import { counterShows, typeLayout, typeShows } from '../../motion/lib/short-type.mjs'
import { readingLines, unmarkedCloned } from '../../voice/lib/clone-mark.mjs'
import { transitionCount } from './short-lint.mjs'

const real = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }
const inside = (file, dir) => {
  const rel = path.relative(dir, file)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * The media of a cut that sits outside the original recordings (config.paths.raw, against the video root) and the
 * video's output folder (the long video's, which holds every Short's output too): [{ key, file, where }]. Shared by
 * Short lint and the shorts-no-watermark QA rule, so both read the same folders.
 */
export function mediaOutside(raw, { root, config }) {
  const output = config.short?.longOutput ?? config.paths.output
  const dirs = [...(config.paths.raw ?? []).map((d) => real(path.resolve(root, expandHome(d)))), real(output)]
  const names = [...(config.paths.raw ?? []), 'the output folder']
  const where = `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  const out = []
  for (const [key, p] of Object.entries(raw?.media ?? {})) {
    const file = real(path.resolve(root, expandHome(String(p))))
    if (!dirs.some((d) => inside(file, d))) out.push({ key, file, where })
  }
  return out
}

/** The sentence for one media file outside the allowed folders (mediaOutside). */
export const outsideText = ({ key, file, where }) => `media "${key}" is ${file}, outside ${where}; a Short uses only the original recordings and renders from real code`

/**
 * shorts-no-watermark, error: every media file of the cut sits under one of config.paths.raw (the recordings, casts and
 * voice folders, against the video root) or the video's output folder. A clip saved from somewhere else could be a
 * re-upload with another platform's watermark. One flag per media key, on the first beat that plays it (else beat 1).
 */
export function checkMediaOrigin(raw, { root, config }) {
  return mediaOutside(raw, { root, config }).map((m) => {
    const i = (raw.beats ?? []).findIndex((b) => b?.src === m.key || b?.frame?.bottom?.src === m.key)
    return { beat: i >= 0 ? i + 1 : 1, rule: 'shorts-no-watermark', severity: 'error', evidence: outsideText(m) }
  })
}

/** The four corner boxes (fractions of the frame) the watermark check reads: 25% wide, 12% tall. */
export const CORNERS = [['top left', [0, 0, 0.25, 0.12]], ['top right', [0.75, 0, 0.25, 0.12]], ['bottom left', [0, 0.88, 0.25, 0.12]], ['bottom right', [0.75, 0.88, 0.25, 0.12]]]

/**
 * shorts-no-watermark, warn: corner OCR text that names a platform (config shorts.platformWords). cornerLines:
 * [{ beat, t, corner, text }] from the first, middle and last frame of each beat of the preview.
 */
export function checkCornerText(cornerLines, config) {
  const words = config.shorts.platformWords ?? []
  const out = []
  for (const c of cornerLines) {
    const low = String(c.text).toLowerCase()
    const hit = words.find((w) => low.includes(w.toLowerCase()))
    if (hit) out.push({ beat: c.beat, rule: 'shorts-no-watermark', severity: 'warn', t: c.t, evidence: `"${hit}" in the ${c.corner} corner at ${c.t.toFixed(1)} s: a platform's watermark?` })
  }
  return out
}

/**
 * shorts-synthetic-unmarked, error, never waivable: a Short may be read by the owner's clone (owner, 2026-11-25), and then
 * every cloned beat carries `synthetic`, the same rule lint holds on the long cut (voice/lib/clone-mark.mjs). The reading
 * is voice.file and every piece of shorts/<name>/voice.json { pieces: [{ file }] }; a file whose sidecar says clone: true
 * names its cloned beats. No reading, or the owner's own: nothing. Files are absolute; list is the Short's cut list as the
 * fix names it.
 */
export function checkSyntheticMarked(raw, { voiceFile = null, pieces = [], list = 'shorts/<name>/cut.json', exists = fs.existsSync, read = (f) => JSON.parse(fs.readFileSync(f, 'utf8')) }) {
  const out = []
  const seen = new Set()
  for (const f of [voiceFile, ...pieces].filter(Boolean)) {
    const lines = readingLines(f, { read: (sc) => { if (!exists(sc)) throw new Error('no sidecar'); return read(sc) } })
    for (const i of unmarkedCloned(raw, lines)) {
      if (seen.has(i)) continue
      seen.add(i)
      out.push({ beat: i + 1, rule: 'shorts-synthetic-unmarked', severity: 'error', evidence: `the line is in the owner's cloned voice (${f}) and has no synthetic mark; run yt voice clone mark ${list} --write, and tick the synthetic box at upload` })
    }
  }
  return out.sort((a, b) => a.beat - b.beat)
}

/** The reading of a Short: { voiceFile, pieces } from config voice.file (against the root) and <short dir>/voice.json. */
export function shortReading({ root, config, file }) {
  const voiceFile = config.voice?.file ? path.resolve(root, expandHome(config.voice.file)) : null
  const dir = path.dirname(path.resolve(file))
  let pieces = []
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'voice.json'), 'utf8'))
    pieces = (j.pieces ?? []).map((p) => p?.file).filter((f) => typeof f === 'string').map((f) => path.resolve(dir, expandHome(f)))
  } catch { /* no reading yet */ }
  return { voiceFile, pieces }
}

// ---- the rules from the layout and the plans (Task 11). Thresholds from config shorts (safeBox, lengthSec, reframe) and
// shorts.qa; boxes are frame pixels of the 1080x1920 Short. ----

const r1 = (v) => (Math.round(v * 10) / 10).toFixed(1)
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : null
}
const isFootage = (b) => b?.src !== undefined && b?.placeholder === undefined
const beatAt = (beats, t) => beats.findLast((b) => b.start <= t + 1e-9)?.n ?? beats[0]?.n ?? 1
const pieceStarts = (spec) => [...(spec?.type ?? []).map((l) => l.at ?? 0), ...(spec?.counter ? [spec.counter.at ?? 0] : []), ...(spec?.standIn ? [spec.standIn.at ?? 0] : [])]

/** On screen, a plan box moved by the sample's camera: screen x = s * x + tx. */
const onScreen = (box, cam = { s: 1, tx: 0, ty: 0 }) => ({ x: cam.s * box.x + cam.tx, y: cam.s * box.y + cam.ty, w: cam.s * box.w, h: cam.s * box.h })

/** Where a box first leaves the safe box, as words ("x 20, past the safe box's left edge (65)"), or null. */
export function edgeOf(box, safe) {
  const round = Math.round
  if (box.x < safe.x0) return `x ${round(box.x)}, past the safe box's left edge (${safe.x0})`
  if (box.x + box.w > safe.x1) return `x ${round(box.x + box.w)}, past the safe box's right edge (${safe.x1})`
  if (box.y < safe.y0) return `y ${round(box.y)}, past the safe box's top edge (${safe.y0})`
  if (box.y + box.h > safe.y1) return `y ${round(box.y + box.h)}, past the safe box's bottom edge (${safe.y1})`
  return null
}

/**
 * shorts-safe-zone, error. items: [{ beat, start, text, props }] the focus plan of each footage beat (its own view: the
 * full frame or a stack's top panel), start its timeline start; a target box outside the safe box on any sample (once a
 * beat), or a follow target never found. The kit's own text, the captions (cues, in the word slot) and the type column of
 * the Short shot, is held to the safe box too. Footage text away from the target is picture, not checked.
 */
export function checkSafeZone({ items = [], cues = [], short = null, beats = [], config, spine = !!short?.props?.spine, typed = hasWordSlotPieces(short) }) {
  const safe = config.shorts.safeBox
  const out = []
  const flag = (beat, evidence, t) => out.push({ beat, rule: 'shorts-safe-zone', severity: 'error', ...(t !== undefined ? { t } : {}), evidence })
  for (const { beat, start = 0, text, props } of items) {
    if (props?.reframe?.mode === 'follow' && props.reframe.found === false) {
      flag(beat, `the follow target "${text}" was never found, so the window could not follow it`)
      continue
    }
    for (const s of props?.samples ?? []) {
      if (!s.target || s.seen === false) continue
      const b = onScreen(s.target, s.cam)
      if (!edgeOf(b, safe)) continue
      const t = start + s.t
      const R = Math.round
      flag(beat, `the target "${text}" sits at ${R(b.x)}-${R(b.x + b.w)}, ${R(b.y)}-${R(b.y + b.h)}, outside the safe box ${safe.x0}-${safe.x1}, ${safe.y0}-${safe.y1}, at ${r1(t)} s`, t)
      break
    }
  }
  const style = config.shorts.style
  const kit = config.shorts.kit
  // the text block draws neither the cue cards nor the type column: shorts-text-block (lib/qa-block.mjs) holds it instead
  if (style && kit && !isBlock(style)) {
    for (const c of cues) {
      const [card] = captionBoxes(c, style, kit, { spine, typed })
      const e = card && edgeOf(card, safe)
      if (e) flag(beatAt(beats, c.start), `the caption "${(c.words ?? []).map((w) => (typeof w === 'string' ? w : w.text)).join(' ')}" box runs to ${e}`, c.start)
    }
    for (const [k, spec] of Object.entries(short?.props?.beats ?? {})) {
      for (const l of spec?.type ?? []) {
        let box
        try { [box] = typeLayout([l], kit, style, { spine }) } catch { continue /* the scene refuses a line too long to read */ }
        const e = edgeOf(box, safe)
        if (e) flag(Number(k), `the type "${l.text}" runs to ${e}`)
      }
    }
  }
  return out
}

/**
 * shorts-caption-type, error: a caption cue draws over a type line or the counter value of the Short shot while both are on
 * screen. The type column and the counter's value sit in the word slot (stacked up from its bottom); captions sit in the
 * kit's caption slot when the Short has either (shorts.kit.captionSlot), else in the word slot too, so a cue spoken while
 * one shows lands on it. A type line shows from its beat's start plus its `at`; with exit "cut"
 * until the next line, with "climb" also dim and stepped up until it leaves the safe box (typeShows). The counter shows from
 * its `at` to the beat's end, punched up after the count lands (counterShows). cues: [{ start, end, words }]; short: the
 * Short shot; beats: [{ n, start, end }] in timeline seconds. Off with the text block (shorts.style.text mode block).
 */
export function checkCaptionType({ cues = [], short = null, beats = [], config, spine = !!short?.props?.spine, typed = hasWordSlotPieces(short) }) {
  const style = config.shorts.style
  const kit = config.shorts.kit
  const out = []
  // the text block puts the key phrase and the spoken chunk in one block, so they never share space by design
  if (!style || !kit || !short || isBlock(style)) return out
  const lap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  const hit = (k, what, from, to, box) => {
    for (const c of cues) {
      if (!(Math.max(c.start, from) < Math.min(c.end, to))) continue
      const [card] = captionBoxes(c, style, kit, { spine, typed })
      if (!card || !lap(card, box)) continue
      const words = (c.words ?? []).map((w) => (typeof w === 'string' ? w : w.text)).join(' ')
      out.push({ beat: k, rule: 'shorts-caption-type', severity: 'error', t: c.start, evidence: `the caption "${words}" at ${r1(c.start)} s sits over ${what} (y ${Math.round(box.y)} to ${Math.round(box.y + box.h)}), and the caption box is y ${Math.round(card.y)} to ${Math.round(card.y + card.h)}; they share space. Give the kit a caption slot (shorts.kit.captionSlot) clear of the word slot, or drop the chunk the type already shows` })
    }
  }
  for (const [key, spec] of Object.entries(short.props?.beats ?? {})) {
    const k = Number(key)
    const beat = beats.find((b) => b.n === k)
    if (!beat) continue
    let shows = []
    try { shows = typeShows(spec?.type ?? [], kit, style, { spine, safe: config.shorts.safeBox, until: beat.end - beat.start }) } catch { /* the scene refuses a line too long to read */ }
    for (const t of shows) hit(k, `the type "${t.text}"`, beat.start + t.from, beat.start + t.to, t.box)
    if (spec?.counter) {
      let cs = []
      try { cs = counterShows({ ...spec.counter, until: beat.end - beat.start }, kit, style, { spine }) } catch { /* too long to read */ }
      for (const c of cs) hit(k, `the counter ${spec.counter.to}`, beat.start + c.from, beat.start + c.to, c.box)
    }
  }
  return out
}

/** shorts-length, error: the Short runs config shorts.lengthSec (15 to 40 s). */
export function checkLength(totalSec, config) {
  const [lo, hi] = config.shorts.lengthSec
  if (totalSec >= lo && totalSec <= hi) return []
  const m = Math.floor(totalSec / 60)
  const sec = (totalSec - m * 60).toFixed(1).padStart(4, '0')
  return [{ beat: 1, rule: 'shorts-length', severity: 'error', evidence: `the Short is ${m}:${sec}; it runs ${lo} to ${hi} s` }]
}

/**
 * When the hook voice starts: the first caption cue, or beat 1's voiceAt (the lead before its first word) when that is
 * earlier. Words a beat's type line shows are left out of the captions, so the first cue can come after the voice starts.
 * No captions: no voice yet (null).
 */
export function firstVoiceSec(cues, beat1) {
  const c = cues[0]?.start ?? null
  if (c == null) return null
  const v = beat1?.voiceAt
  return typeof v === 'number' && v < c ? v : c
}

/** shorts-voice-start: the hook voice starts within shorts.qa.voiceStartSec of frame 0; no voice yet warns (an error in a final). */
export function checkVoiceStart(firstVoiceSec, { final = false, config }) {
  const max = config.shorts.qa.voiceStartSec
  if (firstVoiceSec == null) return [{ beat: 1, rule: 'shorts-voice-start', severity: final ? 'error' : 'warn', t: 0, evidence: 'no voice yet' }]
  if (firstVoiceSec <= max + 1e-9) return []
  return [{ beat: 1, rule: 'shorts-voice-start', severity: 'error', t: 0, evidence: `the hook voice starts at ${r1(firstVoiceSec)} s; it starts within ${max} s of frame 0` }]
}

/**
 * shorts-first-frame, error: frame 0 has picture (firstShare, the empty-start measure, at least qa.emptyStart.minShare), has
 * text (a caption chunk at 0, or a type line or counter of beat 1 at 0), and is not a wall of text (ocr: { words,
 * textShare } of frame 0, against shorts.qa.firstFrameMaxWords and firstFrameMaxTextShare). No captions and no type yet
 * warns (an error in a final).
 */
export function checkFirstFrame({ firstShare = null, cues = [], short = null, ocr = null, final = false, config }) {
  const Q = config.shorts.qa
  const out = []
  const flag = (severity, evidence) => out.push({ beat: 1, rule: 'shorts-first-frame', severity, t: 0, evidence })
  if (firstShare != null && firstShare < config.qa.emptyStart.minShare) flag('error', 'frame 0 has no picture')
  const kitText = pieceStarts(short?.props?.beats?.[1]).some((at) => at <= 1e-9)
  const capAt0 = cues.some((c) => c.start <= 1e-9)
  if (!kitText && !capAt0) {
    if (cues.length) flag('error', `frame 0 has no text: the hook's first caption chunk starts at ${r1(cues[0].start)} s`)
    else flag(final ? 'error' : 'warn', 'frame 0 has no text yet: no captions (no voice yet) and no type on beat 1')
  }
  if (ocr && ocr.words > Q.firstFrameMaxWords) flag('error', `frame 0 is ${ocr.words} words of text; it shows the hook over real picture`)
  else if (ocr && ocr.textShare > Q.firstFrameMaxTextShare) flag('error', `frame 0 is text over ${Math.round(ocr.textShare * 100)}% of the frame; it shows the hook over real picture`)
  return out
}

/**
 * shorts-render, error: a Short with a Short shot ships the picture of its Short render, so that render must exist and be
 * current, and the preview (which QA reads) must be made after it. render: shortRender's answer (null: no Short shot);
 * previewMs and renderMs: file times in ms. captions: { inPreview, available }, whether the preview's stamp says its picture
 * carries the word captions, and whether captions.json exists now (a preview made by hand before it did has none).
 */
export function checkShortRender({ render, previewMs = null, renderMs = null, captions = null }) {
  if (!render) return []
  const flag = (evidence) => [{ beat: 1, rule: 'shorts-render', severity: 'error', evidence }]
  const fix = `run yt motion render ${render.list ?? "<the Short's motion.json>"}`
  if (!render.file) return flag(`the Short render of ${render.shot.name} is not made yet; ${fix}`)
  if (render.stale) return flag(`the Short render of ${render.shot.name} is not current; ${fix}`)
  if (previewMs !== null && renderMs !== null && previewMs < renderMs) return flag('the preview was made before the current Short render; run yt cut preview --focus')
  if (captions?.available && captions.inPreview !== true) return flag('the preview has no captions in its picture, and captions.json exists now; run yt cut preview --focus')
  return []
}

/** shorts-ends-on-result, error: the last beat shows the artifact (shows: artifact, or built), and is not a stand-in. */
export function checkEndsOnResult(raw, short) {
  const n = raw.beats.length
  const last = raw.beats[n - 1]
  if (!last) return []
  const flag = (evidence) => [{ beat: n, rule: 'shorts-ends-on-result', severity: 'error', evidence }]
  if (!isFootage(last) && short?.props?.beats?.[n]?.standIn) return flag('the last beat is a stand-in; a Short ends on the result, not an illustration')
  if (last.shows === 'artifact' || last.built === true) return []
  return flag(`the last beat shows ${last.shows ?? 'nothing'}; a Short ends on the result (built or shows: artifact)`)
}

/**
 * shorts-crop-scale: a window shown above shorts.reframe.upscaleWarn warns, above upscaleError errors. items: [{ beat,
 * reframe, src: the recording's size, view: the view it fills }]. A pixel source (sharp) scales with hard pixels and gets
 * a note only.
 */
export function checkCropScale(items, config) {
  const R = config.shorts.reframe
  const out = []
  for (const { beat, reframe, src, view } of items) {
    const k = reframe?.upscale
    if (!(k > R.upscaleWarn)) continue
    const at = `${k.toFixed(2)}x`
    if (reframe.sharp) {
      out.push({ beat, rule: 'shorts-crop-scale', severity: 'info', evidence: `the window is shown at ${at} with hard pixels (a pixel source scales by whole numbers)` })
      continue
    }
    out.push({ beat, rule: 'shorts-crop-scale', severity: k > R.upscaleError ? 'error' : 'warn', evidence: `the window is shown at ${at} (a ${view.w}x${view.h} view needs a recording ${view.h} px tall at 1x; this one is ${src.w}x${src.h})` })
  }
  return out
}

/** The target's line box on the frame, the median over the samples that see it (target height times the camera scale). */
export const targetPx = (props) => median((props?.samples ?? []).filter((s) => s.target && s.seen !== false).map((s) => s.target.h * (s.cam?.s ?? 1)))

/** shorts-text-size, error: the target text is at least shorts.reframe.minTextPx tall on the frame. items: [{ beat, props }]. */
export function checkTextSize(items, config) {
  const min = config.shorts.reframe.minTextPx
  const { width, height } = config.shorts.size
  const out = []
  for (const { beat, props } of items) {
    const px = targetPx(props)
    if (px == null || px >= min) continue
    out.push({ beat, rule: 'shorts-text-size', severity: 'error', evidence: `the target text is ${Math.round(px)} px tall on the ${width}x${height} frame; it needs ${min} px (shorts.reframe.minTextPx) to read on a phone` })
  }
  return out
}

/** shorts-follow-moves, warn: the follow moves the renders made, plus the Short shot's depth moves and spine (Ruling 31). */
export function checkFollowMoves(items, short, config) {
  const follow = items.reduce((a, { props }) => a + (props?.reframe?.windows ?? []).filter((w) => w.move).length, 0)
  const c = transitionCount({ follow, shot: short }, config)
  return c.over ? [{ beat: 1, rule: 'shorts-follow-moves', severity: 'warn', evidence: c.over.replace(/^shorts-follow-moves: /, '') }] : []
}

/**
 * shorts-edge-text, error: OCR text that touches the edge of its panel (the frame, or a stack's top or bottom panel) is cut
 * there. rows: [{ beat, t, panel, box, lines: [{ text, box }] }], frame pixels; th.band: how close counts, in pixels.
 * Once a beat.
 */
export function checkEdgeText(rows, th) {
  const out = []
  const done = new Set()
  for (const r of rows) {
    if (done.has(r.beat)) continue
    const P = r.box
    for (const l of r.lines) {
      const b = l.box
      const edge = b.x - P.x <= th.band ? 'left' : P.x + P.w - (b.x + b.w) <= th.band ? 'right' : b.y - P.y <= th.band ? 'top' : P.y + P.h - (b.y + b.h) <= th.band ? 'bottom' : null
      if (!edge) continue
      out.push({ beat: r.beat, rule: 'shorts-edge-text', severity: 'error', t: r.t, evidence: `text is cut at the ${edge} edge of the ${r.panel} at ${r1(r.t)} s` })
      done.add(r.beat)
      break
    }
  }
  return out
}

/**
 * shorts-white-flash, error: a frame whose share of pixels brighter than th.luma is th.share or more, between two frames
 * under it. rows: [{ beat, t, share }] in time order, neighbouring frames. Once a beat.
 */
export function checkWhiteFlash(rows, th) {
  const out = []
  const done = new Set()
  for (let i = 1; i + 1 < rows.length; i++) {
    const [a, x, b] = [rows[i - 1], rows[i], rows[i + 1]]
    if (done.has(x.beat) || x.share < th.share || a.share >= th.share || b.share >= th.share) continue
    out.push({ beat: x.beat, rule: 'shorts-white-flash', severity: 'error', t: x.t, evidence: `a white flash at ${r1(x.t)} s on the dark stage` })
    done.add(x.beat)
  }
  return out
}

/**
 * shorts-inset-text, error: an under hero is the beat's vertical render (frame size) cut into the under box by a cover fit,
 * so its text shrinks; the target text there reads at least shorts.reframe.minTextPx. A pixel hero is cut at 1x and skipped.
 */
export function checkInsetText({ short, plans, frame, kit, safe, config }) {
  const min = config.shorts.reframe.minTextPx
  const out = []
  for (const [k, spec] of Object.entries(short?.props?.beats ?? {})) {
    const hero = typeof spec?.hero === 'string' ? { box: spec.hero } : spec?.hero
    if (hero?.box !== 'under' || hero.sharp) continue
    const px = targetPx(plans.get(Number(k)))
    if (px == null) continue
    const box = heroBox('under', kit, safe)
    const scale = box.w / coverRect(frame, box).w
    const shown = px * scale
    if (shown < min) out.push({ beat: Number(k), rule: 'shorts-inset-text', severity: 'error', evidence: `the footage in beat ${k} is shrunk into a box; its text is ${Math.round(shown)} px, under ${min} px` })
  }
  return out
}

/** shorts-illustration-run: beats with no footage in a row over shorts.qa.illustrationWarnSec warn, over illustrationErrorSec error. beats: [{ n, len, footage }]. */
export function checkIllustrationRun(beats, Q) {
  const out = []
  let run = []
  const close = () => {
    const sec = run.reduce((a, b) => a + b.len, 0)
    if (sec > Q.illustrationWarnSec) out.push({ beat: run[0].n, rule: 'shorts-illustration-run', severity: sec > Q.illustrationErrorSec ? 'error' : 'warn', evidence: `${r1(sec)} s of stand-in in a row` })
    run = []
  }
  for (const b of beats) {
    if (b.footage) close()
    else run.push(b)
  }
  close()
  return out
}

/**
 * shorts-footage-share, warn: footage at hero size (a hero box of at least shorts.qa.heroShare of the frame: full, not
 * under) is shorts.qa.footageShare of the runtime or more, and the artifact (shows: artifact) shorts.qa.artifactShare or
 * more. Ending on the artifact is shorts-ends-on-result. beats: [{ n, len, footage, shows }].
 */
export function checkFootageShare(beats, short, Q) {
  const total = beats.reduce((a, b) => a + b.len, 0)
  if (!(total > 0)) return []
  const boxOf = (n) => {
    const h = short?.props?.beats?.[n]?.hero
    return (typeof h === 'string' ? h : h?.box) ?? 'full'
  }
  // the under box against the frame: 818x780 of 1080x1920
  const share = (kind) => (kind === 'full' ? 1 : (818 * 780) / (1080 * 1920))
  const big = beats.filter((b) => b.footage && share(boxOf(b.n)) >= Q.heroShare).reduce((a, b) => a + b.len, 0)
  const art = beats.filter((b) => b.shows === 'artifact').reduce((a, b) => a + b.len, 0)
  const out = []
  const pct = (v) => Math.round((v / total) * 100)
  if (big / total < Q.footageShare) out.push({ beat: 1, rule: 'shorts-footage-share', severity: 'warn', evidence: `hero-size footage is ${pct(big)}% of the Short; at least half of it shows the recording big` })
  if (art / total < Q.artifactShare) out.push({ beat: 1, rule: 'shorts-footage-share', severity: 'warn', evidence: `the artifact is on screen ${pct(art)}% of the Short; it needs ${Math.round(Q.artifactShare * 100)}%` })
  return out
}

/**
 * shorts-panel-fill, error: a pixel hero (sharp) scales by a whole number and fills its box with no bars. items: [{ beat,
 * box, src, sharp, scale? }]. A cover fit (not sharp) always fills its box.
 */
export function checkPanelFill(items) {
  const out = []
  for (const { beat, box, src, sharp, scale } of items) {
    if (!sharp) continue
    if (scale !== undefined && !(Number.isInteger(scale) && scale >= 1)) {
      out.push({ beat, rule: 'shorts-panel-fill', severity: 'error', evidence: `the pixel picture in beat ${beat} is scaled ${scale}x; a pixel picture scales by whole numbers` })
      continue
    }
    // a picture bigger than the box is cut at 1x (heroFilter)
    const k = scale ?? (src.w >= box.w && src.h >= box.h ? 1 : Math.max(1, Math.floor(Math.min(box.w / src.w, box.h / src.h))))
    const w = Math.min(box.w, src.w * k)
    const h = Math.min(box.h, src.h * k)
    if (w < box.w || h < box.h) out.push({ beat, rule: 'shorts-panel-fill', severity: 'error', evidence: `the footage in beat ${beat} leaves bars in its box: ${w}x${h} in ${box.w}x${box.h}` })
  }
  return out
}

/**
 * shorts-hold-motion, warn: something lands in the first shorts.qa.holdSec of each beat: its footage (the cut to a
 * picture that moves), a depth move into it, or a kit piece that starts by then. beats: [{ n, footage }].
 */
export function checkHoldMotion(beats, short, Q) {
  const out = []
  for (const b of beats) {
    const spec = short?.props?.beats?.[b.n]
    if (b.footage || spec?.depth) continue
    const starts = pieceStarts(spec)
    const first = starts.length ? Math.min(...starts) : null
    if (first !== null && first <= Q.holdSec + 1e-9) continue
    out.push({ beat: b.n, rule: 'shorts-hold-motion', severity: 'warn', evidence: first === null ? `nothing lands in the first ${Q.holdSec} s of beat ${b.n}: it draws nothing that moves` : `nothing lands in the first ${Q.holdSec} s of beat ${b.n}: its first piece starts at ${r1(first)} s` })
  }
  return out
}

/** shorts-encode, error: a review copy or export at shorts.qa.minMbps or more. bitRate in bits a second (null: unknown, skipped). */
export function checkEncode({ file, bitRate }, Q) {
  if (bitRate == null || bitRate >= Q.minMbps * 1e6) return []
  return [{ beat: 1, rule: 'shorts-encode', severity: 'error', evidence: `${path.basename(file)} is ${r1(bitRate / 1e6)} Mbps; a Short is at least ${Q.minMbps}` }]
}

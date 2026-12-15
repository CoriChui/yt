// yt cut qa [cut.json] [--beats 8,13] [--full] [--gate] [--final [--full-scan]] [--baseline] [--preview file.mp4]
//
// A deterministic check of the rough cut for the glitches that are easy to see and tedious to find:
// text cut off by a push-in, a camera that drifts, a flickering spotlight, stuck or empty shots,
// floating panes, repeated shots, private text on screen, black frames, and beats that changed since the
// last good run, marks drawn before their animation, a missing chapter card, hard cuts inside a beat,
// dropped frames, a choppy source recording, spotlights on the wrong text and the beat overlay cards (lib/qa-overlay.mjs). Three layers:
//   1. plan checks, from the shot plans in the focus folder (lib/qa-plan.mjs)
//   2. pixel checks, from the rendered preview (lib/qa-pixels.mjs, lib/qa-extra.mjs)
//   3. guards on the cut as a whole (lib/qa-guards.mjs): a late element, the same graphic twice, a loudness step
// plus a regression layer (--baseline stores a few reference frames per beat; a normal run compares).
//
// The run has three steps: collect (read the cut, the plans, the earlier state), check (run the layers,
// produce flags) and report (waivers, the files, the state). Output: <output>/qa/<cut name>-qa.html and
// .json; exit code 1 when any error is left after waivers. Every flag carries the beat's timeline time
// (lib/timeline.mjs) so it can be found in the editor.
//
// A beat can waive rules in the cut list: "qa": { "allow": ["floating-pane"], "why": "..." } (lib/qa-waivers.mjs).
// A family name waives every rule that starts with it plus a dash. Privacy rules cannot be waived, a waiver
// needs a why, and an unknown name is an error. A plain run (opts.changed) checks only the beats whose render or cut list entry changed since
// the last run (the others keep their last flags); --gate prints only the errors and fails on a stale
// preview. Thresholds are in config/defaults.json under qa (and loudness); a video.json can override them.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { artifactFlags, artifactRows } from '../audio/lib/artifact.mjs';
import { draftVoiceProblems } from '../core/lib/draft-voice.mjs';
import { musicSettings } from '../audio/lib/music-library.mjs';
import { expandHome } from '../core/lib/project.mjs';
import { errorsByRule, writeStepStats } from '../core/lib/timings.mjs';
import { beatShotItems } from '../core/lib/beat-shots.mjs';
import { motionListFor, shotsByBeat } from './lib/shot-beats.mjs';
import { shotView } from './lib/shot-view.mjs';
import { qaForCut, readSize, scalePlan, skipsCaptionZone } from './lib/qa-config.mjs';
import { blockWordsOf, blockZone, checkBlockOverUi, checkLabelPlacement, checkTextBlock, labelBoxesOf, notBlockText, shortBlockPlan } from './lib/qa-block.mjs';
import { H as DESIGN_H } from '../motion/hf/_shorts/html.mjs';
import { focusDir, focusFile, pickFocus } from './focus.mjs';
import { readCut } from './lib/cut.mjs';
import { readFx, privatePatterns, GLIDE_AT, GLIDE_DUR } from './lib/focus.mjs';
import { ocrContentCache } from './lib/ocr.mjs';
import { fmtSource, fmtTimeline, previewSpans, timelineStarts } from './lib/timeline.mjs';
import { beatLoudness, integratedLufs, predictMix, readLoudness } from './lib/loudness.mjs';
import * as xt from './lib/qa-extra.mjs';
import { frozenRun, frozenVerdict } from './lib/qa-frozen.mjs';
import { checkReplyCardVoice, replyCardItems } from './lib/qa-reply-voice.mjs';
import { checkFocusProps, lateHighlights } from './lib/qa-focus.mjs';
import { finalLeakScan, leakScanSetup } from './lib/qa-final-scan.mjs';
import { scanProps } from './lib/qa-leaks.mjs';
import * as gl from './lib/qa-glyphs.mjs';
import { isHf, lateElement, lateFootage, loudnessSteps, sameGraphic, shotStaggerSets } from './lib/qa-guards.mjs';
import * as mk from './lib/qa-marks.mjs';
import { checkPlan, planPanels } from './lib/qa-plan.mjs';
import * as px from './lib/qa-pixels.mjs';
import {
  CORNERS, checkCornerText, checkCropScale, checkEdgeText, checkEncode, checkEndsOnResult, checkShortRender, checkFirstFrame, checkFollowMoves, checkFootageShare, checkHoldMotion,
  checkCaptionType, checkIllustrationRun, checkInsetText, checkLength, checkMediaOrigin, checkPanelFill, checkSyntheticMarked, checkSafeZone, checkTextSize, checkVoiceStart, checkWhiteFlash, firstVoiceSec, shortReading,
} from './lib/qa-shorts.mjs';
import { shortRender } from './lib/short-render.mjs';
import { shortCaptionsJson } from '../audio/lib/chunks.mjs';
import { heroBox } from '../motion/lib/short-hero.mjs';
import { renderHtml } from './lib/qa-report.mjs';
import { beatTextFromFrames, mergeBeatText, renderTranscript, textFile, timelineWords } from './lib/qa-transcript.mjs';
import { voiceFile } from './lib/voice-mix.mjs';
import { checkColourMix, checkPreviewFocus, previewPartFiles, probeTags } from './lib/qa-colour.mjs';
import { hhmm, previewBuiltAt, stalePreview } from './lib/preview-fresh.mjs';
import { PREVIEW_CLOCK, checkStamp, cutStampOf, oldClock, readStamp } from './lib/stamp.mjs';
import { applySeverity, rulesKey } from './lib/qa-state.mjs';
import { beatSig, modeLine, withMode } from './lib/qa-incremental.mjs';
import { applyWaivers, changedWaivers, checkWaivers, lapseWaivers, beatFingerprint, sourceSignature, waivedErrorLines } from './lib/qa-waivers.mjs';
import { measureStill } from './lib/still.mjs';
import { checkSound, cuesOnPreview, soundRows } from './lib/qa-sound.mjs';
import { checkCamera, checkCaptionZone, declaresCamera, fitMove, grayOfFile, linesInCaptionZone } from './lib/qa-camera.mjs';
import { hasWordSlotPieces } from '../motion/lib/short-style.mjs';
import { checkDesignedVoice, checkEdgeRows, checkEmptyEnd, checkEmptyStart, contentShare, edgeInk, rgbFrame } from './lib/qa-designed.mjs';
import { checkCardRows, checkRealFootage, designLayoutFlags } from './lib/qa-layout.mjs';
import { checkOverlay, sampleOverlay } from './lib/qa-overlay.mjs';
import { checkHeadingOverlap } from './lib/qa-heading.mjs';
import { checkReplay, checkRepeatedPictures } from './lib/qa-replay.mjs';
import { checkSameMoment } from './lib/qa-same-moment.mjs';
import { checkFrozenTail, movingReader } from './lib/qa-moving-tail.mjs';
import { checkGameClock, momentOf } from './lib/qa-game-clock.mjs';
import { checkBackdropEvent, backdropItems } from './lib/qa-backdrop-event.mjs';
import { checkRecordingJoins, recordingOf } from './lib/qa-jerk.mjs';
import { checkFootagePush } from './lib/qa-footage-push.mjs';
import { checkFullWidth, checkMarkRepeats } from './lib/qa-shotreq.mjs';
import { checkInnerSourceCuts } from './lib/qa-inner-cut.mjs';
import { sceneCuts } from './lib/source-cuts.mjs';
import { checkReplayFamily } from './lib/qa-replay.mjs';
import { checkKickFootage } from './lib/qa-kick-footage.mjs';
import { checkSpeedNotes } from './lib/qa-speed.mjs';
import { checkFlash, colourMeans } from './lib/qa-flash.mjs';
import { checkLoop, checkSlowHold, checkRepeatedFrames } from './lib/qa-loop.mjs';
import { checkChapterAhead } from './lib/qa-chapter-ahead.mjs';
import { checkCutNames } from './lib/qa-cut-names.mjs';
import { checkUnderlineRows, hexRgb, phraseLine, underlineBelow } from './lib/qa-underline.mjs';
import { heightFlags } from './lib/qa-height.mjs';
import { checkCodes } from './lib/qa-codes.mjs';
import { checkScreenIds } from './lib/qa-screen-ids.mjs';
import { checkCameraMoves } from './lib/qa-camera-moves.mjs';
import { checkLossMarks } from './lib/qa-loss-marks.mjs';
import { videoRuleFlags } from '../rules/lib/video-rules.mjs';
import { checkMarksFootage } from './lib/qa-marks-footage.mjs';
import { checkHighlights, readTrackFile, shotHighlights } from './lib/qa-highlight-object.mjs';
import { coverFlags } from './lib/qa-overlay-cover.mjs';
import { backdropFlags } from './lib/qa-backdrop.mjs';
import { linearMoves, moveSpeeds, oneStagger, referenceFlag, stripDistance } from './lib/qa-look.mjs';
import { pieceOf, readStrip, stripFile } from './lib/ref-strip.mjs';
import { checkApprovedVoice, draftFlags, highlightVoice, readCaptions } from './lib/qa-voice.mjs';
import { standinProblems } from './lib/qa-standin.mjs';
import { checkDesignWords, checkIllustrations, checkQuoteSources, checkVoiceWords } from './lib/qa-words.mjs';
import { voiceInputs, voicePlan } from './lib/voice-mix.mjs';
import { voiceRuns } from './lib/voice-runs.mjs';
import { cutsInSpeech, levelReader, voiceSpacing } from '../audio/lib/pauses.mjs';
import { JOIN_GAP_SEC } from '../audio/lib/retime.mjs';
import { leakWords } from './verify.mjs';
import { FF_THREADS, HEAVY_QOS } from '../core/lib/ffthreads.mjs';

export { applyWaivers };

/** Where the gate's files go: <output>/qa. */
export const qaDir = (config) => path.join(config.paths.output, 'qa');

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'beat';

/**
 * The beats with their place on the preview (start, end: seconds, as the preview is cut: previewSpans), their place
 * on the timeline (tlStart, tlEnd: frame-rounded, as the FCPXML) and their waivers.
 */
export function layout({ raw, config }) {
  const cut = readCut(raw, { config });
  const starts = timelineStarts(cut);
  const spans = previewSpans(cut);
  const beats = cut.beats.map((b, i) => {
    const r = raw.beats[i] ?? {};
    const { start, len } = spans[i];
    const o = {
      n: i + 1, i, label: b.label, scene: b.scene, kind: b.kind, type: r.type ?? 'footage', refrain: !!r.refrain, slowmo: !!r.slowmo, flashOk: !!r.flashOk, fx: b.fx, verify: b.verify,
      speed: b.speed ?? 1, speedBy: b.speedBy ?? null, src: b.src, b, start, len, end: start + len, tlStart: starts[i].start, tlEnd: starts[i].end,
      held: r.held ?? null, evidence: r.evidence ?? null, about: r.about ?? '', shows: r.shows ?? null, peak: r.peak ?? null, voice: r.voice ?? '',
      fp: beatFingerprint(r, b), allow: [].concat(r.qa?.allow ?? []), why: r.qa?.why ?? '', source: b.kind === 'clip' ? cut.media[b.src] : null,
    };
    return o;
  });
  return { cut, beats, starts, total: spans[spans.length - 1].end, tlTotal: starts[starts.length - 1].end };
}

/** Reads the Resolve import report ("key=value" lines) and says what looks wrong. */
export function checkResolveReport(text, { items, frames, name }) {
  const kv = Object.fromEntries(text.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const out = [];
  if (Number(kv.offline) > 0) out.push({ rule: 'offline', severity: 'error', evidence: `Resolve reports ${kv.offline} offline item(s)` });
  if (kv.items !== undefined && Number(kv.items) !== items) out.push({ rule: 'markers', severity: 'warn', evidence: `Resolve imported ${kv.items} items, the cut has ${items} beats (import is out of date)` });
  const m = /^(\d+) of (\d+)$/.exec(kv.markers ?? '');
  if (m && (m[1] !== m[2] || Number(m[2]) !== items)) out.push({ rule: 'markers', severity: 'warn', evidence: `Resolve added ${m[1]} of ${m[2]} markers for ${items} beats` });
  if (kv.frames !== undefined && Number(kv.frames) !== frames) out.push({ rule: 'length', severity: 'warn', evidence: `Resolve timeline is ${kv.frames} frames, the cut adds up to ${frames} (import is out of date)` });
  // PASS and FAIL come from the import script when the video turns the hook audio rule on; SKIP when it does not
  if (kv.hook_check === 'FAIL') {
    // per-cue music clips name the old ones still in the hook and the ones Resolve did not place; an old report names its one bed
    const parts = [`${kv.hook_a1_items ?? '?'} item(s) on A1`]
    if (kv.music_stale) parts.push(`old music clips ${kv.music_stale}`)
    if (kv.music_missing) parts.push(`music clips not on the timeline ${kv.music_missing}`)
    if (kv.bed_file !== undefined) parts.push(`bed "${kv.bed_file}" (expected "${kv.bed_expected}")`)
    out.push({ rule: 'hook-audio', severity: 'error', evidence: `the hook audio check failed in Resolve: ${parts.join(', ')}` });
  }
  else if (kv.hook_check !== undefined && !['PASS', 'SKIP'].includes(kv.hook_check)) out.push({ rule: 'hook-audio', severity: 'warn', evidence: `the Resolve report has hook_check=${kv.hook_check}, which is not PASS, FAIL or SKIP` });
  if (kv.timeline && name && !kv.timeline.startsWith(name)) out.push({ rule: 'markers', severity: 'warn', evidence: `Resolve report is for "${kv.timeline}", not "${name}"` });
  return out;
}

// The motion shot that draws each beat (lib/shot-beats.mjs, shared with the storyboard and the cut fingerprint).
export { shotsByBeat }

function planFor(shots, beat, dir) {
  const name = path.basename(focusFile(dir, beat.b), '.mp4');
  const s = shots.find((x) => x.name === name);
  return s ? s.props : null;
}

/** The seconds into a shot at which the spotlight fades in (it changes the whole picture's brightness). */
function spotReveal(plan, gate) {
  if (!plan.spot) return [];
  const cam = plan.samples.some((s) => s.cam);
  const at = plan.spotAt ?? (cam ? gate.spotAt : 0.3);
  return [{ from: at - 0.1, to: at + 0.55 }];
}

/**
 * Gray frames of what a beat shows, from its render (or the clip itself when it has none), as the beat plays.
 * A render is read at the cut's aspect (readSize with frame); the source recording stays at w x h, its own 16:9.
 */
const srcFpsCache = new Map();
/** Frame rate of a source file (0 when unknown). */
function sourceFps(file) {
  if (!file) return 0;
  if (!srcFpsCache.has(file)) {
    const r = fs.existsSync(file) ? spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', file], { encoding: 'utf8' }) : null;
    const [a, b] = String(r?.stdout ?? '').trim().split('/').map(Number);
    srcFpsCache.set(file, a > 0 ? a / (b || 1) : 0);
  }
  return srcFpsCache.get(file);
}

async function beatClip(b, pick, cut, w, h, fps, from = 0, len = b.len, frame = null) {
  if (pick) {
    const s = readSize({ w, h }, frame);
    return xt.clipGrayPooled(pick.file, from, len, fps, s.w, s.h);
  }
  return xt.clipGrayPooled(cut.media[b.src], b.b.inSec + from * b.speed, len * b.speed, fps * b.speed, w, h);
}

/** Is there any pixel change at all in the beat, looked at closely (the "stuck" test for sparse footage)? */
async function hiResMoves(b, pick, cut, th, frame = null) {
  return xt.anyChange(await beatClip(b, pick, cut, 480, 270, 10, 0, b.len, frame), { cfg: th });
}

/**
 * Repeated frames in a sparse footage beat, with where they come from. The render is read after the push-in has
 * settled and compared with the same stretch of the source recording. Returns flags [{ severity, evidence }].
 */
async function frameDrops(b, pick, cut, from, th, frame = null) {
  const len = b.len - from - th.inBeat.endSkip;
  if (len < 1) return [];
  const hi = xt.repeatStats(await beatClip(b, pick, cut, 480, 270, 30, from, len, frame), 1, { cfg: th });
  if (hi.changes < th.inBeat.motionMinChanges) return [];
  const pct = (v) => `${(v * 100).toFixed(0)}%`;
  const src = pick ? xt.repeatStats(await xt.clipGrayPooled(cut.media[b.src], b.b.inSec + from * b.speed, len * b.speed, 30 * b.speed, 480, 270), 1, { cfg: th }) : hi;
  const what = `${pct(hi.share)} of the frames repeat the one before (${hi.repeats} of ${hi.frames})`;
  if (pick && hi.share - src.share >= th.inBeat.dropExtra) return [{ severity: 'error', evidence: `${what}, the source recording only ${pct(src.share)}: the render drops or doubles frames` }];
  if (hi.share >= th.inBeat.dropSlideshow) return [{ severity: 'warn', evidence: `${what}${pick ? `, the source recording ${pct(src.share)}` : ''}: the recording itself updates only now and then, so it comes from the source` }];
  return [];
}

/** Distinct pictures a second in the beat's source recording (not the render), from `from` seconds in to just before the end. */
async function sourcePictures(b, from, cut, th) {
  const len = b.len - from - th.inBeat.endSkip;
  if (len <= 0) return { changes: 0, seconds: 0, perSec: 0 };
  const g = await xt.clipGrayPooled(cut.media[b.src], b.b.inSec + from * b.speed, len * b.speed, 30 * b.speed, 480, 270);
  return xt.picturesPerSec(g, len, th);
}

/**
 * Camera scale actually on screen at shot time t. A shot opens at its framing; one that follows footage of the
 * same recording (camFrom: its plan's glide start) eases in from that camera over the glide's own window.
 */
export function zoomAt(samples, t, camFrom = null) {
  let cur = null;
  for (const s of samples) if (s.t <= t + 1e-9) cur = s;
  if (!cur?.cam) return 1;
  if (!camFrom) return cur.cam.s;
  const k = Math.min(1, Math.max(0, (t - GLIDE_AT) / GLIDE_DUR));
  return camFrom.s + (cur.cam.s - camFrom.s) * k;
}

/** The rows around the target line where the camera puts them, as 0..1 of the picture, or null. */
export function bandOnScreen(samples, t, { th, frame } = {}) {
  const gate = th?.gate ?? { zoomed: 1.05 };
  const lines = th?.pixels?.bandLines ?? 3;
  const W = frame?.width ?? 3840;
  const H = frame?.height ?? 2160;
  let cur = null;
  for (const s of samples) if (s.t <= t + 1e-9) cur = s;
  if (!cur?.cam || !cur.target || cur.cam.s < gate.zoomed) return null;
  const { s, ty } = cur.cam;
  // with several targets the target box is the union of their lines: a line is as tall as the shortest of them
  const h = (cur.spots?.length ? Math.min(...cur.spots.map((r) => r.h)) : cur.target.h) * s;
  // sideways, the target's pane (when the plan has one); another pane running off the side is not ours
  const f = cur.frame;
  const x0 = f ? Math.max(0, (f.x * s + cur.cam.tx) / W) : 0;
  const x1 = f ? Math.min(1, ((f.x + f.w) * s + cur.cam.tx) / W) : 1;
  return { x0, x1, y0: (cur.target.y * s + ty - lines * h) / H, y1: ((cur.target.y + cur.target.h) * s + ty + lines * h) / H };
}

/** Rules whose flags belong to the cut as a whole; a --changed run works them out again instead of carrying them over. */
const GLOBAL_RULES = new Set(['reply-card-silent', 'artifact-silent', 'design-voice-end', 'design-overflow', 'raw-id-on-screen', 'highlight-off-object', 'camera-reversal', 'camera-no-cause', 'camera-budget', 'loss-mark-pile', 'loss-mark-on-building', 'video-rule', 'stale-preview', 'preview-stale', 'voice-cut', 'voice-overlap', 'length', 'markers', 'offline', 'gap', 'no-render', 'structure', 'continuity', 'same-graphic', 'loudness-step', 'waiver', 'hook-audio', 'voice-approved', 'banned-design-word', 'banned-voice-word', 'unexplained-code', 'one-stagger', 'illustration-label', 'replayed-footage', 'replayed-footage-family', 'footage-push', 'footage-full-width', 'preview-unfocused', 'colour-mix', 'repeat-mark', 'label-repeat', 'inner-source-cut', 'same-moment-zoom', 'recording-rewind', 'recording-skip', 'recording-flash', 'recording-cut-edge', 'chapter-ahead', 'card-row', 'real-footage-count', 'privacy-props', 'privacy-final', 'draft-voice-in-final', 'draft-speech-in-final', 'standin-in-final', 'shorts-synthetic-unmarked', 'shorts-length', 'shorts-follow-moves', 'shorts-ends-on-result', 'shorts-render']);

/**
 * The key of what a beat shows: the render's key, or for raw footage the clip, its cut and the recording
 * itself (path, size, modification time), so a recording replaced under the same name counts as changed
 * and its privacy check runs again.
 */
export function beatKey(b, cut, pick) {
  if (b.kind !== 'clip') return 'placeholder';
  if (b.type !== 'footage') return xt.renderKey(cut.media[b.src]);
  if (pick) return xt.renderKey(pick.file);
  const file = cut.media[b.src];
  const sig = sourceSignature(file);
  return `raw:${file}:${sig.size}:${sig.mtimeMs}:${b.b.inSec}:${b.b.durSec}:${b.speed}`;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// ---- step 1: collect ----

/** Reads everything a run needs: the cut, the motion shots, the focus plans and renders, the earlier state. No checks. */
export function collect({ root, config, file, raw }, optsIn = {}) {
  // --final, --full, --baseline and --beats always read what they name; only a plain run is incremental
  const opts = withMode({ ...optsIn, changed: optsIn.changed && !optsIn.baseline });
  const lay = layout({ raw, config });
  // the frame the focus plans were made in: the cut's own size (which defaults to the timeline config)
  const frame = { width: lay.cut.width, height: lay.cut.height };
  const motion = motionListFor(file, root)?.list ?? null;
  // a Short's one Short shot (the kit pieces per beat); its spine moves the caption zone down
  const shortShot = (motion?.shots ?? []).find((s) => s.composition === 'Short') ?? null;
  // previews and renders are read at the cut's aspect (a 16:9 cut reads exactly as configured); a portrait cut's caption
  // zone is the kit's word slot
  // the text block (shorts.style.text mode block): its plan from the Short shot and captions.json's words; its band is the zone
  const block = frame.height > frame.width ? shortBlockPlan({ short: shortShot, beats: lay.beats.map((b) => ({ n: b.n, start: b.tlStart, end: b.tlEnd })), words: readJson(shortCaptionsJson(path.resolve(root, expandHome(config.captions?.srt ?? 'captions.srt'))), {}).words ?? [], labels: labelBoxesOf(raw, config), config }) : null;
  const th = qaForCut(config, frame, { spine: !!shortShot?.props?.spine, typed: hasWordSlotPieces(shortShot), zone: blockZone(block, DESIGN_H) });
  const cutBase = path.basename(file, '.json');
  const dir = qaDir(config);
  fs.mkdirSync(dir, { recursive: true });
  const focus = focusDir(config);
  const shots = (readJson(path.join(focus, 'shots-all.json'), null) ?? readJson(path.join(focus, 'shots.json'), { shots: [] })).shots ?? [];
  // the renders the timeline plays, for every beat (the keys of --changed need them all)
  const picks = new Map();
  for (const b of lay.beats) if (b.kind === 'clip' && b.fx) {
    const p = pickFocus(focus, b.b);
    if (p) picks.set(b.n, p);
  }
  // a beat's key is its render plus its own cut list entry and sound cues (not its place in time), so a retime that only moves
  // a later beat leaves its key alone while a changed picture, voice, speed, waiver or cue changes it
  const cuesOf = new Map();
  if (lay.cut.sfx?.length && !opts.layoutOnly) for (const c of cuesOnPreview(lay.cut.sfx, lay.beats, th.sound)) (cuesOf.get(c.n) ?? cuesOf.set(c.n, []).get(c.n)).push({ file: c.file, rel: c.startSec - lay.beats[c.n - 1].start });
  const keys = Object.fromEntries(lay.beats.map((b) => [b.n, { label: b.label, key: `${beatKey(b, lay.cut, picks.get(b.n))}#${beatSig(raw.beats[b.i], cuesOf.get(b.n))}` }]));
  const statePath = path.join(dir, `${cutBase}-qa-state.json`);
  const saved = readJson(statePath, null);
  // an older state file was the beat keys alone
  const last = saved ? (saved.beats ? saved : { beats: saved, waivers: {} }) : null;
  let onlyList = opts.beats ?? null;
  let changed = null;
  // the rules that made the carried flags: when the QA code or its settings changed, no flag is carried over
  const rules = rulesKey(config);
  // the flags to carry come from the last report: one that is missing, or made by the other kind of run (a draft run
  // softens some severities), is no use, so every beat is read
  const prevReport = opts.changed && last ? readJson(`${path.join(dir, `${cutBase}-qa`)}.json`, null) : null;
  const carryable = !!prevReport && !!prevReport.meta?.draft === !!opts.draft;
  const rulesChanged = !!last && (last.rules !== rules || (opts.changed && !carryable));
  if (opts.changed && last) {
    changed = rulesChanged ? lay.beats.map((b) => b.n) : xt.changedBeats(keys, last.beats);
    onlyList = changed;
  }
  const only = onlyList ? new Set(onlyList) : null;
  const previewDir = path.join(config.paths.output, 'preview');
  const previewFile = opts.preview ?? [path.join(previewDir, `${cutBase}-focus.mp4`), path.join(previewDir, `${cutBase}.mp4`)].find((f) => fs.existsSync(f)) ?? path.join(previewDir, `${cutBase}-focus.mp4`);
  const captions = path.resolve(root, expandHome(config.captions?.srt ?? 'captions.srt'));
  const stamp = cutStampOf({ raw, file, root });
  // a preview from another cut list (or with no stamp) is never read: every layer sees no file, one error says why (previewStale)
  const previewRead = previewFile;
  const previewStale = opts.layoutOnly ? null : stalePreview(previewRead, stamp);
  return {
    stamp, previewRead, previewStale,
    root, config, raw, th, frame, file, cutBase, dir, focus, motion, shortShot, block, shots, picks, keys, last, only, changed, own: changed ? new Set(changed) : null, statePath, previewFile: previewStale ? `${previewRead}.stale-skipped` : previewFile, rules, rulesChanged,
    captionsFile: captions, statePathBase: path.join(dir, `${cutBase}-qa`), ...lay, opts,
    shotFor: shotsByBeat(motion?.shots ?? [], lay.beats, raw?.media),
    sel: (b) => !only || only.has(b.n),
  };
}

// ---- step 2: check ----

/**
 * OCR lines per frame file, cached by what is in the frame (lib/ocr.mjs ocrContentCache), so a rebuilt preview or a crop that
 * was read before costs nothing. items are { file }; one batch reads all the new frames.
 */
async function readText(I, items) {
  I.ocr ??= ocrContentCache(path.join(I.dir, 'ocr-content-cache.json'), { languages: I.config.privacy?.ocrLanguages ?? [] });
  return I.ocr.read(items.map((it) => it.file), {
    jobs: 6,
    cacheDir: I.config.paths.cacheDir,
    note: (n) => process.stderr.write(`  reading text in ${n} frames (first run is slow; results are cached)\n`),
  });
}

/**
 * The beat overlay track (kinetic type cards, a transparent clip over a beat: `overlay: { src, at }` in the cut list):
 * read from the card's alpha plane, a few frames a second (lib/qa-overlay.mjs), not from the preview.
 */
function overlayChecks(I, flag) {
  for (const b of I.beats) {
    const o = I.raw.beats[b.i]?.overlay;
    if (!o || !I.sel(b)) continue;
    const file = I.cut.media[o.src];
    if (!file || !fs.existsSync(file)) {
      flag(b, 'offline', 'error', `the overlay card ${o.src} (${file ?? 'not in media'}) is missing`);
      continue;
    }
    let card;
    try {
      card = sampleOverlay(file, { fps: I.th.overlay.fps, alpha: I.th.overlay.alpha, typeContrast: I.th.overlay.typeContrast, typeBlurShare: I.th.overlay.typeBlurShare, typeBandShare: I.th.overlay.typeBandShare });
    } catch (e) {
      flag(b, 'overlay-blank', 'error', `the overlay card could not be read: ${e.message}`);
      continue;
    }
    const found = checkOverlay({ samples: card.samples, width: card.width, height: card.height, frameWidth: I.frame.width, frameHeight: I.frame.height, at: o.at, beatSec: b.tlEnd - b.tlStart, cardSec: card.sec, beatStart: b.tlStart }, I.th.overlay);
    for (const f of found) flag(b, f.rule, f.severity, f.evidence, b.start + Math.min(f.t, b.len));
  }
}

/**
 * Rules about words, from the data alone (lib/qa-words.mjs). They look at every beat on every run, and a --changed run
 * works them out again instead of carrying them over (GLOBAL_RULES), so a changed word list shows at once.
 */
function wordChecks(I, flag, byN) {
  const words = I.config.story?.bannedWords ?? [];
  // a Short shot comes once per beat, with that beat's pieces as its props (core/lib/beat-shots.mjs)
  const items = beatShotItems(I.motion?.shots ?? [], I.beats, I.raw?.media);
  const found = [...checkDesignWords(items, words), ...checkVoiceWords(I.beats, words), ...checkIllustrations(I.beats, items, I.th.illustration.words), ...checkQuoteSources(items, I.motion?.defaults ?? {}), ...checkCodes(I.beats, items, I.th.codes, I.config.qa?.glossary ?? [])];
  for (const f of found) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // raw ids on screen (lib/qa-screen-ids.mjs): the beat's own on-screen fields come from the raw cut list
  const onScreen = I.beats.map((b) => ({ ...(I.raw?.beats?.[b.i] ?? {}), n: b.n, held: b.held }));
  for (const f of checkScreenIds(onScreen, items, I.th.codes, I.config.qa?.glossary ?? [], I.config.qa?.screenIds)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // camera moves and red X loss marks, from the motion data (lib/qa-camera-moves.mjs, lib/qa-loss-marks.mjs)
  for (const f of [...checkCameraMoves(items, I.motion?.defaults ?? {}, I.th.cameraMoves), ...checkLossMarks(items, I.motion?.defaults ?? {}, I.th.lossMarks)]) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // highlights that miss their tracked object (lib/qa-highlight-object.mjs): the track file is read once per shot
  for (const { beat, shot } of items) {
    const h = shotHighlights(shot);
    if (!h) continue;
    try {
      if (!h.trackFile) throw new Error(`shot "${shot.name ?? shot.composition}" has highlights but no props.trackFile (the tracked boxes from yt motion track)`);
      for (const f of checkHighlights(readTrackFile(h.trackFile, I.root), h.highlights, I.th.highlightObject)) flag(byN.get(beat), f.rule, f.severity, `shot "${shot.name ?? shot.composition}": ${f.evidence}`);
    } catch (e) {
      flag(byN.get(beat), 'highlight-off-object', 'error', e.message);
    }
  }
  // tracked marks on an empty patch of their own clip (lib/qa-marks-footage.mjs): read from the clip, not the tracker
  try {
    for (const f of checkMarksFootage(items, I.motion?.defaults ?? {}, I.th.marksFootage, { root: I.root })) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  } catch (e) {
    flag(byN.get(items[0]?.beat), 'mark-off-sprite', 'error', e.message);
  }
  // the text of every designed shot's props: cheap, so it runs on every build (lib/qa-leaks.mjs)
  const scan = leakScanSetup(I.config, I.root);
  for (const { beat, shot } of items) {
    const props = { ...(I.motion?.defaults?.[shot.composition] ?? {}), ...shot.props };
    for (const f of scanProps(props, scan)) flag(byN.get(beat), f.rule, 'error', `${f.where}, shot "${shot.name ?? shot.composition}"`, 0);
  }
}

/**
 * The Shorts rules on a portrait cut (lib/qa-shorts.mjs): only original recordings (media under raw, casts, voice or the
 * output folder; no platform word in a corner of the preview), a synthetic mark on every line in the owner's clone, and the phone rules from the
 * layout (safe zone, length, voice start, crop scale, text size, ...) and the preview (frame 0, white flashes, cut text,
 * the review copy's bitrate). Nothing on a landscape cut.
 */
async function shortsChecks(I, flag, plans = new Map()) {
  if (!(I.frame.height > I.frame.width)) return;
  const byN = new Map(I.beats.map((b) => [b.n, b]));
  const put = (f) => flag(byN.get(f.beat) ?? I.beats[0], f.rule, f.severity, f.evidence, f.t ?? null);
  for (const f of checkMediaOrigin(I.raw, { root: I.root, config: I.config })) put(f);
  for (const f of checkSyntheticMarked(I.raw, { ...shortReading({ root: I.root, config: I.config, file: I.file }), list: path.relative(I.root, I.file) })) put(f);
  const data = shortsData(I, plans);
  for (const f of shortsLayoutFlags(I, data)) put(f);
  if (!fs.existsSync(I.previewFile) || I.opts.layoutOnly) return;
  for (const f of await shortsPixelFlags(I, data)) put(f);
  // the four corners of the first, middle and last frame of each beat, read once each
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-corners-'));
  try {
    const items = [];
    for (const b of I.beats) {
      for (const t of [b.start + 0.05, (b.start + b.end) / 2, b.end - 0.05]) {
        const outs = CORNERS.map(([corner], k) => ({ beat: b.n, t, corner, file: path.join(tmp, `${b.n}-${t.toFixed(2)}-${k}.png`) }));
        const graph = `[0:v]split=4${outs.map((_, k) => `[s${k}]`).join('')};${CORNERS.map(([, [x, y, w, h]], k) => `[s${k}]crop=iw*${w}:ih*${h}:iw*${x}:ih*${y}[c${k}]`).join(';')}`;
        const r = ffmpegBg(['-v', 'error', '-y', '-threads', String(FF_THREADS), '-ss', t.toFixed(3), '-i', I.previewFile, '-filter_complex', graph, ...outs.flatMap((o, k) => ['-map', `[c${k}]`, '-frames:v', '1', o.file])], { encoding: 'utf8' });
        if (r.status === 0) items.push(...outs.filter((o) => fs.existsSync(o.file)));
      }
    }
    const lines = await readText(I, items);
    const cornerLines = items.map((o) => ({ beat: o.beat, t: o.t, corner: o.corner, text: (lines.get(o.file) ?? []).map((l) => (typeof l === 'string' ? l : l.text)).join(' ') }));
    for (const f of checkCornerText(cornerLines, I.config)) put(f);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** ffmpeg at heavy-job priority (taskpolicy -c utility on a Mac), as the machine's heavy-job rule asks. Same result as spawnSync. */
const ffmpegBg = (args, opts = {}) => (process.platform === 'darwin' ? spawnSync('taskpolicy', ['-c', HEAVY_QOS, 'ffmpeg', ...args], opts) : spawnSync('ffmpeg', args, opts));

const isFootageBeat = (r) => r?.src !== undefined && r?.placeholder === undefined;

/** What the Shorts rules read from the cut, the Short shot, the focus plans and the Short's captions.json. */
function shortsData(I, plans) {
  const { config, raw, beats } = I;
  const json = shortCaptionsJson(path.resolve(I.root, expandHome(config.captions?.srt ?? 'captions.srt')));
  const read = readJson(json, { cues: [] });
  // with the text block the words on screen are captions.json's words, one at a time, not the cues
  const cues = I.block ? (read.words ?? []).map((w) => ({ start: w.start, end: w.end, words: [{ text: w.text, accent: false }] })) : read.cues ?? [];
  const W = I.frame.width;
  const H = I.frame.height;
  const sizes = new Map();
  const recording = (src) => {
    const file = I.cut.media[src];
    if (!sizes.has(file)) {
      const r = file && fs.existsSync(file) ? spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' }) : null;
      const [w, h] = (r?.status === 0 ? r.stdout.trim() : '').split(',').map(Number);
      sizes.set(file, w > 0 && h > 0 ? { w, h } : null);
    }
    return sizes.get(file);
  };
  const rows = beats.map((b) => ({ n: b.n, b, r: raw.beats[b.i] ?? {}, len: b.len, footage: isFootageBeat(raw.beats[b.i]), shows: b.shows, plan: plans.get(b.n) ?? null }));
  return { cues, rows, W, H, recording, short: I.shortShot };
}

/** The Shorts rules from the layout data alone (no preview needed). */
function shortsLayoutFlags(I, { cues, rows, W, H, recording, short }) {
  const { config } = I;
  const Q = config.shorts.qa;
  const planned = rows.filter((x) => x.footage && x.plan);
  const out = [];
  out.push(...checkSafeZone({ items: planned.map((x) => ({ beat: x.n, start: x.b.start, text: x.r.fx?.target ?? x.r.frame?.follow?.target ?? x.b.label, props: x.plan })), cues, short, beats: rows.map((x) => ({ n: x.n, start: x.b.start, end: x.b.end })), config }));
  out.push(...checkCaptionType({ cues, short, beats: rows.map((x) => ({ n: x.n, start: x.b.start, end: x.b.end })), config }));
  out.push(...checkTextBlock(I.block, config), ...checkBlockOverUi(I.block), ...checkLabelPlacement(labelBoxesOf(I.raw, config)));
  out.push(...checkLength(I.tlTotal, config));
  out.push(...checkVoiceStart(firstVoiceSec(cues, I.raw.beats?.[0]), { final: !!I.opts.final, config }));
  out.push(...checkEndsOnResult(I.raw, short));
  if (short) {
    const render = I.opts.shortRender !== undefined ? I.opts.shortRender : shortRender({ root: I.root, config, file: I.file, raw: I.raw });
    const mtime = (f) => (f && fs.existsSync(f) ? fs.statSync(f).mtimeMs : null);
    const available = fs.existsSync(shortCaptionsJson(path.resolve(I.root, expandHome(config.captions?.srt ?? 'captions.srt'))));
    out.push(...checkShortRender({ render, previewMs: mtime(I.previewFile), renderMs: mtime(render?.file), captions: mtime(I.previewFile) !== null ? { inPreview: readStamp(I.previewFile)?.shortCaptions, available } : null }));
  }
  out.push(...checkCropScale(planned.filter((x) => x.plan.reframe).map((x) => ({ beat: x.n, reframe: x.plan.reframe, src: recording(x.r.src) ?? { w: '?', h: '?' }, view: { w: W, h: H } })), config));
  out.push(...checkTextSize(planned.map((x) => ({ beat: x.n, props: x.plan })), config));
  out.push(...checkFollowMoves(planned.map((x) => ({ beat: x.n, props: x.plan })), short, config));
  const kit = config.shorts.kit;
  const safe = config.shorts.safeBox;
  out.push(...checkInsetText({ short, plans: new Map(planned.map((x) => [x.n, x.plan])), frame: { w: W, h: H }, kit, safe, config }));
  const beatRows = rows.map((x) => ({ n: x.n, len: x.len, footage: x.footage, shows: x.shows }));
  out.push(...checkIllustrationRun(beatRows, Q));
  out.push(...checkFootageShare(beatRows, short, Q));
  out.push(...checkHoldMotion(beatRows, short, Q));
  // a pixel hero is cut from the beat's vertical render (frame size) into its box
  out.push(...checkPanelFill(rows.filter((x) => x.footage && I.raw.screens?.[x.r.src]?.sharp === true).map((x) => {
    const hero = short?.props?.beats?.[x.n]?.hero;
    const spec = typeof hero === 'string' ? { box: hero } : hero ?? {};
    const box = heroBox(spec.box ?? 'full', kit, safe);
    return { beat: x.n, box: { w: box.w, h: box.h }, src: { w: W, h: H }, sharp: true, ...(spec.scale !== undefined ? { scale: spec.scale } : {}) };
  })));
  return out;
}

/** The Shorts rules read from the preview: frame 0, white flashes at the cuts, text cut at a panel edge, the review copy. */
async function shortsPixelFlags(I, { cues, rows, W, H, short }) {
  const { config } = I;
  const Q = config.shorts.qa;
  const out = [];
  const S = I.th.emptyStart;
  const f0 = await rgbFrame(I.previewFile, { t: 0, w: S.w, h: S.h });
  const fps = I.cut.fps ?? 30;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-short-qa-'));
  try {
    // frame 0 and the middle of each beat, at full size, read once
    const shots = [{ beat: 1, t: 0, file: path.join(tmp, 'f0.png') }, ...rows.map((x) => ({ beat: x.n, t: (x.b.start + x.b.end) / 2, file: path.join(tmp, `mid-${x.n}.png`) }))];
    for (const s of shots) ffmpegBg(['-v', 'error', '-y', '-threads', String(FF_THREADS), '-ss', s.t.toFixed(3), '-i', I.previewFile, '-frames:v', '1', s.file]);
    const have = shots.filter((s) => fs.existsSync(s.file));
    const lines = have.length ? await readText(I, have) : new Map();
    const boxed = (file) => (lines.get(file) ?? []).filter((l) => l && l.box).map((l) => ({ text: l.text, box: { x: l.box[0] * W, y: l.box[1] * H, w: l.box[2] * W, h: l.box[3] * H } }));
    const first = fs.existsSync(shots[0].file) ? boxed(shots[0].file) : null;
    const ocr = first ? { words: first.reduce((a, l) => a + l.text.split(/\s+/).filter(Boolean).length, 0), textShare: first.reduce((a, l) => a + l.box.w * l.box.h, 0) / (W * H) } : null;
    out.push(...checkFirstFrame({ firstShare: f0 ? contentShare(f0, S.w, S.h, S) : null, cues, short, ocr, final: !!I.opts.final, config }));
    // text cut at the edge of its panel: the frame, or a stack's two panels
    const split = Math.round(H * config.shorts.look.stack.split);
    const edgeRows = [];
    for (const s of shots.slice(1)) {
      const x = rows[s.beat - 1];
      if (!fs.existsSync(s.file)) continue;
      const ls = boxed(s.file);
      const panels = x.r.frame?.mode === 'stack'
        ? [['top panel', { x: 0, y: 0, w: W, h: split }], ['bottom panel', { x: 0, y: split, w: W, h: H - split }]]
        : [['frame', { x: 0, y: 0, w: W, h: H }]];
      for (const [panel, box] of panels) edgeRows.push({ beat: s.beat, t: s.t, panel, box, lines: ls.filter((l) => l.box.y + l.box.h / 2 >= box.y && l.box.y + l.box.h / 2 < box.y + box.h) });
    }
    const E = I.th.edgeText;
    out.push(...checkEdgeText(edgeRows, { band: Math.max(1, Math.round((E.band * W) / E.w)) }));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  // a white flash: one bright frame between darker ones, around each cut
  const F = Q.whiteFlash;
  const fw = 54;
  const fh = 96;
  for (const x of rows.slice(1)) {
    const ts = [-2, -1, 0, 1, 2].map((k) => x.b.start + k / fps).filter((t) => t >= 0);
    const got = await Promise.all(ts.map((t) => rgbFrame(I.previewFile, { t, w: fw, h: fh })));
    const flashRows = ts.map((t, j) => ({ beat: t < x.b.start ? x.n - 1 : x.n, t, share: got[j] ? brightShare(got[j], F.luma) : 0 }));
    out.push(...checkWhiteFlash(flashRows, F));
  }
  // the review copy (yt cut review), when there is one
  const review = path.join(config.paths.output, 'review.mp4');
  if (fs.existsSync(review)) {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=bit_rate', '-of', 'csv=p=0', review], { encoding: 'utf8' });
    const bitRate = r.status === 0 && Number(r.stdout.trim()) > 0 ? Number(r.stdout.trim()) : null;
    out.push(...checkEncode({ file: review, bitRate }, Q));
  }
  return out;
}

/** Share of an RGB frame's pixels brighter than `luma` (Rec. 709 weights). */
function brightShare(rgb, luma) {
  let n = 0;
  const px = rgb.length / 3;
  for (let i = 0; i < rgb.length; i += 3) if (0.2126 * rgb[i] + 0.7152 * rgb[i + 1] + 0.0722 * rgb[i + 2] > luma) n++;
  return n / px;
}

/** The cut list itself: gaps, offline media, missing renders, waivers, sequences, jumps, guards. */
/**
 * Every voice piece starts and ends in silence. A cut inside a word is heard as a clipped syllable, a gap, then the rest
 * of the word (gta6, 2026-11-24: 33 of 57 joins, never caught because no rule listened to the cuts). An error, so the
 * build stops on it. Runs on the whole cut every time: it reads the voice recording, not the preview.
 */
function voiceCutChecks(I, flag, byN) {
  let plan;
  try {
    plan = voicePlan({ root: I.root, config: I.config, raw: I.raw }, I.cut, { allowChanged: true });
  } catch {
    return; // no voice timed yet: the voice rules elsewhere say so
  }
  if (!plan?.pieces?.length) return;
  const fps = I.cut.fps;
  // two lines over each other, or with no air between them (20261123-223536-7fdb)
  const onTimeline = plan.pieces.map((p) => ({ beat: p.beat, start: p.startFrame / fps, end: (p.startFrame + p.durFrames) / fps, wordsFrom: p.toTimeline(p.from), wordsTo: p.toTimeline(p.to) }));
  for (const f of checkDesignedVoice(I.beats, onTimeline, I.shotFor, fps)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  const runs = voiceRuns(I.raw.beats);
  const minGapSec = I.config.audio?.joinGapSec ?? JOIN_GAP_SEC;
  for (const x of voiceSpacing(onTimeline, { minGapSec, joined: (a, b) => runs.continues[b - 1] === a - 1, frameSec: 1.5 / fps })) {
    const what = x.kind === 'words'
      ? `the voice of beat ${x.beat} is still speaking ${x.sec.toFixed(2)} s into this line: two lines at once`
      : x.kind === 'clips'
        ? `the voice clip of beat ${x.beat} covers the first ${x.sec.toFixed(2)} s of this one on the timeline (no words on words)`
        : `only ${x.sec.toFixed(2)} s between the last word of beat ${x.beat} and this line (audio.joinGapSec is ${minGapSec})`;
    flag(byN.get(x.next) ?? I.beats[0], 'voice-overlap', x.severity, `${what}. Run yt audio retime --write, or move voiceAt`, x.t);
  }
  const pieces = plan.pieces.map((p) => ({ beat: p.beat, srcSec: p.srcFrame / fps, endSec: (p.srcFrame + p.durFrames) / fps, t: p.startFrame / fps }));
  let level;
  try {
    level = levelReader(plan.file);
  } catch (e) {
    flag(I.beats[0], 'voice-cut', 'warn', `${e.message}, so the voice cuts were not checked`, 0);
    return;
  }
  const speechDb = I.config.audio?.cutSpeechDb ?? -40;
  for (const c of cutsInSpeech(pieces, level, { speechDb, recordingSec: plan.sec })) {
    const b = byN.get(c.beat) ?? I.beats[0];
    flag(b, 'voice-cut', 'error', `the voice is cut ${c.side === 'start' ? 'at the start of' : 'at the end of'} this beat's piece while the recording is at ${c.db} dB (speech is above ${speechDb} dB), at ${c.at.toFixed(2)} s of the recording: a clipped word. Retime the voice (yt audio retime), or move the line edge onto a pause`, c.t);
  }
}

/** Camera cuts per recording inside the footage windows of these beats: cut.sourceCuts, plus ffmpeg scene detection cached in the qa folder (by file, its size and mtime, and the window). */
function windowCuts(I, list, cut) {
  const file = path.join(qaDir(I.config), 'source-cuts.json');
  const cache = readJson(file, {});
  const out = {};
  let dirty = false;
  for (const [k, v] of Object.entries(cut.sourceCuts ?? {})) out[k] = [...v];
  for (const b of list) {
    if (!b.src || !Number.isFinite(b.inSec) || !(b.durSec > 0)) continue;
    const r = recordingOf(b.src, cut.media, cut.excerpts);
    if (!fs.existsSync(r.rec) || cut.sourceCuts?.[r.rec] || cut.sourceCuts?.[b.src]) continue;
    const from = +(r.off + b.inSec).toFixed(3);
    const to = +(from + b.durSec).toFixed(3);
    const st = fs.statSync(r.rec);
    const key = `${r.rec}|${st.size}|${Math.round(st.mtimeMs)}|${from}|${to}|${I.th.innerCut.sceneLevel}|${I.th.innerCut.w}`;
    if (!cache[key]) { cache[key] = sceneCuts(r.rec, from, to, I.th.innerCut); dirty = true; }
    out[r.rec] = [...new Set([...(out[r.rec] ?? []), ...cache[key]])];
  }
  if (dirty) fs.writeFileSync(file, JSON.stringify(cache));
  return out;
}

function cutChecks(I, flag, byN) {
  const { beats, cut, motion } = I;
  for (const b of beats) {
    if (b.kind === 'placeholder') flag(b, 'gap', 'error', 'still a placeholder: the timeline shows a slate here');
    else if (b.src in cut.media && !fs.existsSync(cut.media[b.src])) flag(b, 'offline', 'error', `media ${cut.media[b.src]} is missing`);
    if (b.kind === 'clip' && b.fx && I.sel(b) && !I.picks.get(b.n)) flag(b, 'no-render', 'warn', 'the shot has effects in the cut list but no current render (missing, or its key is out of date), so the timeline plays the raw clip');
  }
  for (const f of checkWaivers(beats)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  if (motion) {
    for (const f of xt.checkSequence(xt.chapterCards(beats, I.shotFor, motion.defaults ?? {}))) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  }
  for (const f of xt.continuity(beats, I.th)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  for (const f of sameGraphic(beats, I.shotFor)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  wordChecks(I, flag, byN);
  // the same source frames in two beats (worked out for the whole cut every run, like the word rules)
  const clips = beats.filter((b) => b.kind === 'clip').map((b) => ({ n: b.n, src: b.src, inSec: b.b?.inSec, durSec: b.b?.durSec, speed: b.speed, refrain: b.refrain }));
  for (const f of checkReplay(clips, I.th.replay)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // neighbours that show the same moment through nearly the same window (a zoom is not a new shot)
  const framed = beats.filter((b) => b.kind === 'clip').map((b) => ({ n: b.n, src: b.src, inSec: b.b?.inSec, durSec: b.b?.durSec, speed: b.speed, refrain: b.refrain, frame: b.b?.frame }));
  for (const f of checkSameMoment(framed, I.th.sameMoment)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // the game clock at the joins: the same moment from two cameras, a clock that steps back (lib/qa-game-clock.mjs)
  const clocked = beats.map((b) => ({ n: b.n, kind: b.kind, footage: b.type !== 'graphic', src: b.src, durSec: b.b?.durSec, speed: b.speed, start: b.start, refrain: b.refrain, ...momentOf({ ...(I.raw?.beats?.[b.i] ?? {}), label: b.label, src: b.src }) }));
  for (const f of checkGameClock(clocked, I.th.gameClock)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence, f.t);
  // a result or reply card whose backdrop is from before the event it reports (lib/qa-backdrop-event.mjs)
  for (const f of checkBackdropEvent(backdropItems(beats.map((b) => ({ n: b.n, label: b.label, raw: I.raw?.beats?.[b.i] })), I.shotFor), I.th.backdropEvent)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // jerks inside one continuous recording: a rewind, a small skip, an A-B-A flash, a window right after a source cut (lib/qa-jerk.mjs)
  const joinBeats = beats.map((b) => ({ n: b.n, kind: b.kind, src: b.src, inSec: b.b?.inSec, durSec: b.b?.durSec, speed: b.speed, refrain: b.refrain, flashOk: b.flashOk, start: b.start }));
  // the camera cuts inside each footage window (ffmpeg scene detection, cached): the cut list's own sourceCuts win
  const footageBeats = joinBeats.map((b, i) => ({ ...b, footage: beats[i].type !== 'graphic' }));
  const sourceCuts = windowCuts(I, footageBeats.filter((b) => b.kind === 'clip' && b.footage && I.sel(byN.get(b.n))), cut);
  for (const f of checkRecordingJoins(joinBeats, { media: cut.media, excerpts: cut.excerpts, sourceCuts }, I.th.jerk)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence, f.t);
  // a footage beat that runs past the last moving frame of its source (lib/qa-moving-tail.mjs)
  {
    const read = movingReader({ media: cut.media, excerpts: cut.excerpts, cacheFile: path.join(qaDir(I.config), 'moving-end.json'), th: I.th.movingTail });
    const tails = beats.filter((b) => b.kind === 'clip' && b.type !== 'graphic' && I.sel(b)).map((b) => ({ n: b.n, kind: b.kind, footage: true, src: b.src, inSec: b.b?.inSec, durSec: b.b?.durSec, speed: b.speed, start: b.start, refrain: b.refrain, held: b.held, quiet: I.raw?.beats?.[b.i]?.quiet, hold: I.raw?.beats?.[b.i]?.hold }));
    for (const f of checkFrozenTail(tails, read, { final: !!I.opts.final, fps: I.cut.fps }, I.th.movingTail)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence, f.t);
    read.save();
  }
  for (const f of checkInnerSourceCuts(footageBeats, { media: cut.media, excerpts: cut.excerpts, sourceCuts }, I.th.innerCut)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence, f.t);
  // a slow push on footage (fx.drift over config motion.drift), and the same moment through another key or camera of one game
  for (const f of checkFootagePush(beats.map((b) => ({ n: b.n, kind: b.kind, footage: b.type !== 'graphic', fx: b.fx, start: b.start })), { drift: I.config.motion?.drift ?? 0 })) flag(byN.get(f.beat), f.rule, f.severity, f.evidence, f.t);
  for (const f of checkReplayFamily(clips, { media: cut.media, excerpts: cut.excerpts }, I.th.replay)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // a speed that tighten or retime set, past the limits: a note
  for (const f of checkSpeedNotes(beats, I.th.speedNote)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // the picture shows a later chapter of its film than the voice names
  for (const f of checkChapterAhead(beats.map((b) => ({ n: b.n, src: b.src, inSec: b.b?.inSec, durSec: b.b?.durSec, voice: b.voice })), I.th.chapterAhead)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // layout from the data (off until config names a scene or a source)
  const shotItems = (motion?.shots ?? []).flatMap((shot) => {
    const n = [...shotsByBeat([shot], beats, I.raw?.media).keys()][0];
    return n === undefined ? [] : [{ beat: n, shot: isHf(shot) ? shotView(motion, shot, { config: I.config, cut: I.cut }) : shot }];
  });
  for (const f of [...checkCardRows(shotItems, I.frame.width, I.th.cardRow), ...checkRealFootage(beats, I.th.realFootage)]) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  for (const f of checkHeadingOverlap(shotItems)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // a reply or quote card with no voice on it (lib/qa-reply-voice.mjs)
  for (const f of checkReplyCardVoice(replyCardItems(motion?.shots ?? [], beats, I.raw?.media ?? cut.media, shotItems), I.raw?.beats ?? [], I.th.replyVoice)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  // lines of shot-requirements.md the data answers: full-width footage, the same mark or label again (lib/qa-shotreq.mjs)
  for (const f of [...checkFullWidth(beats.map((b) => ({ n: b.n, kind: b.kind, footage: b.type !== 'graphic', src: b.src, start: b.start, terminal: b.terminal })), cut.screens, I.frame), ...checkMarkRepeats(shotItems)]) flag(byN.get(f.beat), f.rule, f.severity, f.evidence, f.t);
  for (const b of beats) {
    if (b.type !== 'graphic' && !I.shotFor.has(b.n)) continue;
    const file = I.picks.get(b.n)?.file ?? cut.media[b.src];
    if (!file || !fs.existsSync(file)) continue;
    for (const f of designLayoutFlags(file, { beat: b.n, name: I.shotFor.get(b.n)?.name ?? b.label, start: b.start })) {
      flag(b, f.rule, f.severity, f.evidence, f.t ?? b.start);
    }
  }
  overlayChecks(I, flag);
  // the video's own rules (rules/video-rules.json, yt rules add-video): the owner's complaints as checks
  for (const f of videoRuleFlags(I)) flag(byN.get(f.beat) ?? beats[0], f.rule, f.severity, f.evidence);
  // a motion shot's items arrive before the last half second of the shot
  for (const b of beats) {
    const shot = I.shotFor.get(b.n);
    if (!shot || !I.sel(b)) continue;
    const withDefaults = shotView(motion, shot, { config: I.config, cut: I.cut });
    if (withDefaults.viewError) flag(b, 'shot-props', 'warn', `${shot.name ?? shot.composition}: the shot's tokens, voice times and look could not be worked out (${withDefaults.viewError}), so QA judged it with the default step times and face`, 0);
    for (const f of lateElement(withDefaults, { seconds: shot.props?.seconds ?? b.len, th: I.th.guards })) flag(b, f.rule, f.severity, f.evidence, b.start + Math.min(b.len, (shot.props?.seconds ?? b.len)) - I.th.guards.lateElementSec);
  }
  // every voice line is the owner-approved one (the list is built by yt voice approve from the owner's changes)
  {
    const approvedFile = path.resolve(I.root, expandHome(I.config.voice.approved));
    if (fs.existsSync(approvedFile)) for (const f of checkApprovedVoice(beats, readJson(approvedFile, {}))) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
    else flag(beats[0], 'voice-approved', 'info', `no approved voice list (${path.basename(approvedFile)}): voice lines are not checked; yt voice approve builds it`, 0);
  }
  // highlights against the voice: the caption pacing says which words play while a highlight is on screen
  if (fs.existsSync(I.captionsFile)) {
    const timed = beats.map((b) => ({ n: b.n, label: b.label, start: b.tlStart, end: b.tlEnd, fx: b.fx, about: b.about }));
    for (const f of highlightVoice(timed, readCaptions(fs.readFileSync(I.captionsFile, 'utf8')))) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  }
}

/** Layer 1: the plan checks, from each focus render's plan. Returns { plans, fxTargets }. */
function planChecks(I, flag, byN) {
  const { beats, th, frame, config } = I;
  const plans = new Map();
  const fxTargets = new Map();
  for (const b of beats) {
    if (b.kind !== 'clip' || !b.fx || !I.sel(b)) continue;
    // the plan of the render the preview plays (its props file), else the current shot list
    let props = null;
    if (I.picks.get(b.n)) props = readJson(`${I.picks.get(b.n).file}.props.json`, null);
    props = props ?? planFor(I.shots, b, I.focus);
    // a stack render holds one plan per panel: the top is the beat's own view (what the Shorts rules read), and both are checked
    const panels = props ? planPanels(props) : [];
    if (!panels.length) {
      if (I.picks.get(b.n)) flag(b, 'plan-missing', 'warn', 'no shot plan for this render (run yt cut focus --plan)');
      continue;
    }
    plans.set(b.n, panels[0].plan);
    let targets = [];
    try {
      targets = readFx(b.fx, b.verify).targets;
    } catch {
      /* the cut list check reports bad fx */
    }
    fxTargets.set(b.n, targets);
    // plan pixels were tuned on 4K: a 1080x1920 plan takes half; a portrait reframe's planned follow moves are not drift
    for (const { panel, plan } of panels) {
      const moves = (plan.reframe?.windows ?? []).filter((w) => w.move).map((w) => w.t);
      // the bottom panel is its own recording: its one target is its follow target, if it has one
      const want = panel === 'bottom' ? (I.raw.beats?.[b.i]?.frame?.bottom?.follow?.target ? 1 : 0) : targets.length;
      for (const f of checkPlan(plan.samples, { spot: plan.spot, spotAt: plan.spotAt, targets: want, camFrom: plan.camFrom, th: scalePlan(th.plan, frame), frame, moves })) {
        flag(b, f.rule, f.severity, panel ? `the stack's ${panel} panel: ${f.evidence}` : f.evidence, b.start + f.t);
      }
    }
  }
  for (const f of xt.cameraPump(beats, plans, { frame })) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  return { plans, fxTargets };
}

/** The first lines of the qa output: which preview was read and when it was built, loud when it is stale. */
export function previewLines({ previewRead, previewStale }) {
  if (previewStale) return [`  PREVIEW IS STALE: built ${hhmm(previewStale.builtAt)} from an older cut (${path.basename(previewRead)}); preview rules skipped. Run yt cut preview --focus --for-review`];
  if (!fs.existsSync(previewRead)) return [`  preview: none at ${previewRead}`];
  return [`  preview read: ${previewRead}, built ${hhmm(previewBuiltAt(previewRead))}`];
}

/** Layer 2: the pixel checks on the preview. Returns what the report needs to draw thumbnails. */
async function pixelChecks(I, flag, plans, fxTargets, meta) {
  const { beats, th, frame, cut, picks, config, total } = I;
  const preview = I.previewFile;
  const out = { thumbs: null, frameFiles: [], tmp: null, stale: null, perBeat: null };
  // the beat loop (yt cut beat) checks the layout data of a few beats and never rebuilds the preview: no pixel layer, and an old preview is not a fault there
  if (I.opts.layoutOnly) return out;
  if (I.previewStale) {
    flag(beats[0], 'preview-stale', 'error', `the preview ${path.basename(I.previewRead)} was built ${hhmm(I.previewStale.builtAt)} from an older cut and was not read: ${I.previewStale.reason}`, 0);
    return out;
  }
  if (!fs.existsSync(preview)) {
    flag(beats[0], 'stale-preview', 'error', `no preview at ${preview} (run yt cut preview --focus); pixel checks skipped`, 0);
    return out;
  }
  // the preview must come from this cut list: a stale picture is never judged as if it were the cut
  const stampFix = { fix: 'yt cut preview --focus', what: 'the preview' };
  const wrong = checkStamp(preview, I.stamp, { ...stampFix, clock: PREVIEW_CLOCK });
  // a preview on the old clock is the right cut at the wrong times: every frame read would miss its beat, so nothing is judged
  if (wrong === oldClock(stampFix.what, stampFix.fix)) {
    flag(beats[0], 'stale-preview', 'error', `${wrong}; pixel checks skipped`, 0);
    return out;
  }
  if (wrong) flag(beats[0], 'stale-preview', 'warn', wrong, 0);
  // the owner never gets a preview that shows the recording's sidebar, and every picture of it has the same colour tags (lib/qa-colour.mjs)
  for (const f of cut.height > cut.width ? [] : checkPreviewFocus(readStamp(preview), beats.map((b) => ({ n: b.n, kind: b.kind, fx: b.fx })))) flag(beats.find((b) => b.n === f.beat) ?? beats[0], f.rule, f.severity, f.evidence, 0);
  {
    const partFiles = previewPartFiles(path.join(path.dirname(preview), 'parts', 'concat.txt'), fs);
    if (partFiles.length === beats.length) {
      const tags = partFiles.map((f, i) => ({ ...(probeTags(f) ?? { pix_fmt: 'unreadable' }), file: f, n: beats[i].n }));
      for (const f of checkColourMix(tags)) flag(beats.find((b) => b.n === f.beat) ?? beats[0], f.rule, f.severity, f.evidence, 0);
    }
  }
  const pm = fs.statSync(preview).mtimeMs;
  // the cut list is left out on purpose: a waiver edit must not make the preview stale (a changed beat shows as a length or baseline change)
  // the voice recording and its timing too: the preview mixes the voice in, so the loudness and voice checks hear it
  const voiced = voiceInputs({ root: I.root, config }).filter(([, f]) => fs.existsSync(f)).map(([n, f]) => [n, fs.statSync(f).mtimeMs]);
  const newer = [...[...picks].map(([n, p]) => [`beat ${n} render ${path.basename(p.file)}`, fs.statSync(p.file).mtimeMs]), ...voiced].filter(([, m]) => m > pm + 1000);
  if (newer.length) {
    out.stale = newer.map(([n]) => n);
    flag(beats[0], 'stale-preview', 'warn', `the preview is older than ${out.stale.length} input(s) (${out.stale.slice(0, 3).join(', ')}${out.stale.length > 3 ? ', ...' : ''}); rebuild it with yt cut preview --focus`, 0);
  }
  const dur = px.durationOf(preview);
  meta.previewSec = Number(dur.toFixed(3));
  if (Math.abs(dur - total) > th.gate.lengthTolSec) flag(beats[0], 'length', 'error', `the preview is ${dur.toFixed(1)} s, the beats add up to ${total.toFixed(1)} s`, 0);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-qa-'));
  out.tmp = tmp;
  const P = th.pixels;
  // the parts both kinds of run share: the leak words, the loudness steps, the thumbnails of the flags
  const readLeak = () => {
    try {
      return px.parseLeakWords((leakWords(config, I.root) ?? []).join('\n'));
    } catch (e) {
      flag(beats[0], 'privacy-leak', 'warn', `${e.message}, so leak words were not checked`, 0);
      return [];
    }
  };
  const loudnessChecks = () => {
    const heard = readLoudness(preview);
    const mix = predictMix(integratedLufs(heard), config);
    if (mix) meta.mix = mix;
    const lufs = beatLoudness(heard, beats, { windowSec: config.loudness.windowSec });
    meta.loudness = beats.map((b, i) => ({ beat: b.n, lufs: lufs[i] }));
    for (const s of loudnessSteps(lufs, config.loudness.maxStepLu ?? null)) {
      const b = beats[s.beat - 1];
      const limit = config.loudness.maxStepLu ?? null;
      flag(b, 'loudness-step', s.severity, `${Math.abs(s.step).toFixed(1)} LU ${s.step > 0 ? 'louder' : 'quieter'} than beat ${s.beat - 1} (${s.from.toFixed(1)} to ${s.to.toFixed(1)} LUFS)${limit === null ? '; the largest step in the cut, a warning until loudness.maxStepLu is set' : `; the limit is ${limit} LU`}`);
    }
  };
  const thumbnails = (frameFiles) => {
    out.attachThumbs = (flags) => {
      out.thumbs = new Map();
      for (const f of flags) {
        const k = Math.min(frameFiles.length - 1, Math.max(0, Math.round(f.t * P.qaFps)));
        if (!out.thumbs.has(k)) out.thumbs.set(k, px.thumbDataUri(frameFiles[k]));
        f.frame = k;
      }
    };
  };
  try {
    if (I.only && !beats.some(I.sel)) {
      // no beat to check (a --changed run where nothing changed): the flags of this run are about the whole cut, and they need
      // thumbnails. Only the quarter-second jpgs are written, the same files the full pass writes, without the full-rate gray
      // read and the freeze and black scans that only beat checks use.
      out.frameFiles = xt.previewJpgs(preview, path.join(tmp, 'f'), P.qaFps);
      readLeak();
      if (I.opts.baseline) meta.baseline = 'stored 0 beats';
      loudnessChecks();
      thumbnails(out.frameFiles);
      return out;
    }
    // one pass over the preview: a jpg every quarter second for reading text, every frame small and gray for
    // near-duplicates and hard cuts inside a beat, and the frozen and black stretches (frozen only where a beat is checked)
    const ranges = I.only ? beats.filter(I.sel).map((b) => [b.start, b.end]) : null;
    const gray = xt.readPreview(preview, path.join(tmp, 'f'), { jpgFps: P.qaFps, ranges: ranges?.length ? ranges : null, freezeNoise: P.freezeNoise, freezeMin: P.freezeMin, blackMin: P.blackMin, blackPix: P.blackPix, duration: dur, cfg: th });
    const frameFiles = gray.files;
    out.frameFiles = frameFiles;
    const small = { w: gray.w, h: gray.h, frames: frameFiles.map((_, i) => xt.grayAt(gray, i / P.qaFps)) };
    // Read the first and last second at 10 Hz, including the frames that the OCR cut margins skip.
    const joins = beats.map(b => {
      const ts = new Set();
      for (const from of [b.start, Math.max(b.start, b.end - 1)]) {
        for (let t = Math.ceil(from * gray.fps) / gray.fps; t < Math.min(from + 1, b.end); t += 0.1) ts.add(t);
      }
      return { ...b, frames: [...ts].sort((a, b) => a - b).map(t => ({ t, gray: xt.grayAt(gray, t) })) };
    });
    for (const f of checkRepeatedPictures(joins, gray.w, gray.h, P)) {
      const index = beats.findIndex(b => b.n === f.beat);
      if (I.sel(beats[index]) || I.sel(beats[index - 1])) flag(beats[index], f.rule, f.severity, f.evidence, f.t);
    }
    const { freeze, black } = gray;
    // the mean colour of every frame, for the whole-frame flash rule (a few bytes a frame; a read that fails only drops that rule)
    let colours = null;
    try { colours = colourMeans(preview, th.flash); } catch { colours = null; }
    // samples per beat: index k is the frame at k / fps
    const at = (k) => k / P.qaFps;
    const perBeat = beats.map((b) => {
      const ks = [];
      for (let k = 0; k < frameFiles.length; k++) if (at(k) >= b.start + P.cutSkipStart && at(k) < b.end - P.cutSkipEnd) ks.push(k);
      if (!ks.length) {
        const k = Math.min(frameFiles.length - 1, Math.round(((b.start + b.end) / 2) * P.qaFps));
        if (k >= 0) ks.push(k);
      }
      return ks;
    });
    out.perBeat = perBeat;
    const wanted = new Set();
    beats.forEach((b, i) => I.sel(b) && perBeat[i].forEach((k) => wanted.add(k)));
    const need = [...wanted].sort((a, b) => a - b);
    const lines = await readText(I, need.map((k) => ({ file: frameFiles[k] })));
    const linesAt = (k) => lines.get(frameFiles[k]) ?? [];
    // what each checked beat shows in words, for the text view next to the report (lib/qa-transcript.mjs)
    I.beatText = {};
    beats.forEach((b, i) => {
      if (I.sel(b) && perBeat[i].length) I.beatText[b.n] = { label: b.label ?? '', lines: beatTextFromFrames(perBeat[i].map((k) => frameFiles[k]), lines, th.pixels) };
    });

    const username = os.userInfo().username;
    const leak = readLeak();
    const patterns = privatePatterns(config.privacy?.patterns ?? []);
    const privacyRule = { 'account name': 'privacy-account', 'account name (part)': 'privacy-account', 'local path': 'privacy-path', 'leak word': 'privacy-leak', 'private text': 'privacy-text' };

    const mids = new Map();
    beats.forEach((b, i) => {
      if (!perBeat[i].length) return;
      mids.set(b.n, perBeat[i].reduce((best, k) => (Math.abs(at(k) - (b.start + b.end) / 2) < Math.abs(at(best) - (b.start + b.end) / 2) ? k : best), perBeat[i][0]));
    });
    // every beat is checked at once: the ffmpeg reads inside wait for a free slot of the shared pool (lib/ffpool.mjs). A beat's
    // flags are gathered apart and added in beat order, so the report reads the same as when the beats were checked one by one.
    const outer = flag;
    const perBeatChecks = await Promise.all(beats.map(async (b, i) => {
      const mine = [];
      const flag = outer.into(mine);
      let spot = null;
      if (!perBeat[i].length || !I.sel(b)) return { flags: mine, spot };
      const plan = plans.get(b.n);
      const footage = b.type === 'footage';
      const samples = perBeat[i].map((k) => {
        const tl = at(k) - b.start;
        let check = true;
        let pane = null;
        if (footage) {
          // after the push-in has settled, only the ends of the lines around the target count; the rows come from where
          // the target line really is in the rendered frame (the plan's idea of it can lag behind the camera)
          pane = plan ? bandOnScreen(plan.samples, tl, { th, frame }) : null;
          if (pane) pane = px.bandFromRender(pane, linesAt(k), fxTargets.get(b.n) ?? [], P);
          check = !!pane && tl >= GLIDE_AT + GLIDE_DUR;
        }
        return { k, t: at(k), tl, lines: linesAt(k), check, band: pane };
      });
      for (const f of px.edgeCut(samples, P)) flag(b, 'edge-cut', footage ? 'warn' : 'error', f.evidence, f.t);
      for (const f of px.floatingPane(samples, P)) flag(b, 'floating-pane', 'error', f.evidence, f.t);
      // private text: one flag per distinct thing
      const seen = new Set();
      for (const s of samples) {
        for (const p of px.privacy(s.lines, { username, leak, patterns, th: P })) {
          const key = `${p.what}|${p.text}`;
          if (seen.has(key)) continue;
          seen.add(key);
          flag(b, privacyRule[p.what] ?? 'privacy-text', 'error', `${p.what} on screen: "${p.text}"`, s.t);
        }
      }
      if (footage) {
        const frozen = px.coverage(freeze, b.start, b.end);
        const st = px.stuckText(samples, P);
        const lineCounts = samples.map((x) => px.pictureLines(x.lines, P).length).sort((x, y) => x - y);
        const sparse = (lineCounts[Math.floor(lineCounts.length / 2)] ?? 0) <= th.inBeat.sparseMaxLines;
        if (b.len >= P.stuckMinSec && (frozen >= P.stuckFrac || st.unchanged)) {
          // sparse footage (a game, a diagram): a small figure moving is fine; stuck means no pixel changes at all
          const moving = sparse && gray ? await hiResMoves(b, picks.get(b.n), cut, th, frame) : false;
          if (!moving) {
            const why = frozen >= P.stuckFrac ? `the picture does not change for ${(frozen * 100).toFixed(0)}% of the beat` : 'the text on screen is the same in every sample';
            flag(b, 'stuck', frozen >= P.stuckFrac && st.busy ? 'error' : 'warn', `${why}${st.busy ? ` (shows "${st.busy}")` : ''}${sparse ? '; not a single pixel changes' : ''}`);
          }
        }
        // a hard change of the whole picture in the middle of the beat (a pane closing, a jump to other content)
        if (gray) {
          const explained = plan ? xt.explainedByPlan(plan.samples, { spot: !!plan.spot, glide: !!plan.camFrom, cfg: th }).concat(spotReveal(plan, th.gate)) : [{ from: 0, to: th.inBeat.startSkip }];
          const k0 = Math.ceil((b.start + th.inBeat.startSkip) * gray.fps);
          const k1 = Math.floor((b.end - th.inBeat.endSkip) * gray.fps);
          const ex = explained.map((e) => ({ ...e, from: b.start + e.from, to: b.start + e.to }));
          for (const j of xt.jumps(gray, k0, k1, { explained: ex, cfg: th })) {
            const big = j.share >= th.inBeat.jumpErrorShare;
            flag(b, 'in-beat-jump', big ? 'error' : 'warn', j.kind === 'flash' ? `the picture flashes to something else for ${j.frames} frames at ${(j.t - b.start).toFixed(1)} s into the beat (${(j.share * 100).toFixed(0)}% of it changes) and comes back` : `the picture changes by ${(j.share * 100).toFixed(0)}% at ${(j.t - b.start).toFixed(1)} s into the beat, which the camera and spotlight do not explain`, j.t);
          }
          // the whole frame flashing for a few frames, the picture jumping back to an earlier frame, and held frames in a slow-mo beat (lib/qa-flash.mjs, lib/qa-loop.mjs)
          if (colours) for (const f of checkFlash(colours.means, { fps: colours.fps, start: b.start, end: b.end, n: b.n, flashOk: b.flashOk }, th.flash)) flag(b, f.rule, f.severity, f.evidence, f.t);
          for (const f of checkLoop(gray, { start: b.start, end: b.end, n: b.n, refrain: b.refrain }, th.loopBack)) flag(b, f.rule, f.severity, f.evidence, f.t);
          for (const f of checkSlowHold(gray, { start: b.start, end: b.end, n: b.n, slowmo: b.slowmo, speed: b.speed }, th.slowHold)) flag(b, f.rule, f.severity, f.evidence, f.t);
          if (b.kind === 'clip' && b.type === 'footage') for (const f of checkRepeatedFrames(gray, { start: b.start, end: b.end, n: b.n, slowmo: b.slowmo, speed: b.speed, srcFps: sourceFps(cut.media[b.src]) }, th.repeatFrames)) flag(b, f.rule, f.severity, f.evidence, f.t);
          // something new arriving in the last half second of the beat (lateElement does this for motion shots)
          for (const f of lateFootage(gray, { start: b.start, end: b.end, guards: th.guards, inBeat: th.inBeat })) flag(b, f.rule, f.severity, f.evidence, f.t);
          if (sparse) {
            const hit = xt.choppyEvidence(await sourcePictures(b, plan?.camFrom ? th.inBeat.settleAfter : th.inBeat.startSkip, cut, th), th);
            if (hit) {
              if (!b.held) flag(b, 'source-choppy', 'error', `${hit}; if it is meant (a held result), give the beat a "held" label`);
              else if (!xt.heldOnScreen(b.held, samples)) flag(b, 'source-choppy', 'error', `${hit}; the beat says it holds "${b.held}" but that text is not on screen`);
            }
            for (const d of await frameDrops(b, picks.get(b.n), cut, plan?.camFrom ? th.inBeat.settleAfter : th.inBeat.startSkip, th, frame)) flag(b, 'frame-drops', d.severity, d.evidence);
          }
        }
        // the highlight's underline sits under its phrase (warning; lib/qa-underline.mjs)
        const color = plan?.kind ? config.look?.motion?.highlight?.[plan.kind] : null;
        const phrase = fxTargets.get(b.n)?.[0];
        if (color && phrase) {
          const U = th.underline;
          const from = (plan.kindAt ?? plan.spotAt ?? 0.3) + th.focus.drawAfterKind + U.settle;
          const hits = samples.filter((x) => x.tl >= from).map((x) => ({ x, line: phraseLine(x.lines, String(phrase), P.labelStrip) })).filter((h) => h.line);
          const got = await Promise.all(hits.map((h) => rgbFrame(frameFiles[h.x.k], { w: U.w, h: U.h })));
          const rows = hits.map((h, j) => (got[j] ? { beat: b.n, at: h.x.t, ...underlineBelow(got[j], U.w, U.h, h.line.box, hexRgb(color), U) } : null)).filter(Boolean);
          for (const f of checkUnderlineRows(rows, U)) flag(b, f.rule, f.severity, f.evidence, f.t);
        }
        if (plan?.spot) spot = { b, plan, k: perBeat[i] };
        const inks = perBeat[i].map((k) => px.inkFraction(small.frames[k] ?? new Uint8Array(small.w * small.h), small.w, small.h, P));
        if (px.isOrphan(inks, samples.map((s) => px.pictureLines(s.lines, P).length), P)) flag(b, 'orphan', 'warn', `the picture is nearly empty (${(inks.reduce((a, c) => a + c, 0) / inks.length * 100).toFixed(1)}% ink, at most ${P.orphanLines} lines of text)`);
      }
      // a picture that barely changes for seconds, on beats that are meant to show something happening
      if (gray && (b.shows === 'artifact' || b.shows === 'person' || b.shows === 'explain' || b.shows === 'card')) {
        const k0 = Math.ceil((b.start + th.inBeat.startSkip) * gray.fps);
        const k1 = Math.floor((b.end - th.inBeat.endSkip) * gray.fps);
        // measured on what is on screen (qa.stillPicture.measure), not the whole frame: see lib/still.mjs
        const st = measureStill(gray, k0, k1, th);
        const v = xt.stillVerdict(b, { ...st, t: st.t - b.start }, xt.heldOnScreen(b.held, samples), th);
        if (v) flag(b, 'still-picture', v.severity, v.evidence);
        // a repeated or held frame, shorter than the still-picture window (lib/qa-frozen.mjs)
        const fv = frozenVerdict(b, frozenRun(gray, k0, k1, { level: th.inBeat.changedLevel, maxPx: th.frozenFrame?.maxPx }), xt.heldOnScreen(b.held, samples), th);
        if (fv) flag(b, 'frozen-frame', fv.severity, fv.evidence);
      }
      // a name the video lists as cut, still on a designed shot (qa.cutNames)
      if (b.type === 'graphic') for (const f of checkCutNames(samples.map((s) => ({ t: s.t, lines: px.pictureLines(s.lines, P) })), th.cutNames)) flag(b, f.rule, f.severity, f.evidence, f.t);
      // look rules on designed scenes (lib/qa-look.mjs): a move at constant speed
      if (gray && b.type === 'graphic' && b.len > 0) {
        for (const f of linearMoves(moveSpeeds(gray, Math.ceil(b.start * gray.fps), Math.floor(b.end * gray.fps), { cfg: th }), { cfg: th, t0: b.start })) flag(b, f.rule, f.severity, f.evidence, f.t);
      }
      const blk = px.coverage(black, b.start, b.end) * b.len;
      if (blk > P.blackAllow) flag(b, 'black', 'error', `${blk.toFixed(1)} s of black frames`);
      return { flags: mine, spot };
    }));
    const spotCheck = [];
    for (const r of perBeatChecks) {
      outer.list.push(...r.flags);
      if (r.spot) spotCheck.push(r.spot);
    }

    // near-duplicates: the middle frame of each beat against every earlier beat
    const hashes = new Map();
    for (const [n, k] of mids) {
      const f = small.frames[k];
      if (f) hashes.set(n, { hash: px.dhash(f, small.w, small.h, P), frame: f });
    }
    for (const b of beats) {
      if (b.refrain || b.len < P.dupMinSec || !hashes.has(b.n)) continue;
      // a beat that did not change is compared again only against a beat that did (the flags it already has are carried)
      const bSel = I.sel(b);
      for (const a of beats) {
        if (a.n >= b.n || a.refrain || a.len < P.dupMinSec || !hashes.has(a.n)) continue;
        if (!bSel && !I.own?.has(a.n)) continue;
        const A = hashes.get(a.n);
        const B = hashes.get(b.n);
        const bits = px.hamming(A.hash, B.hash);
        if (bits > P.dupBits) continue;
        const d = px.mad(A.frame, B.frame, small.w, small.h, P);
        if (d <= P.dupMad) {
          flag(b, 'near-duplicate', 'warn', `looks like beat ${a.n} (${a.label}): ${bits} of 256 hash bits and ${d.toFixed(1)} gray levels apart`);
          break;
        }
      }
    }

    // ---- text under each lit spotlight box: read the box on the rendered frame, it must hold the target
    const crops = [];
    for (const { b, plan, k } of spotCheck) {
      const targets = fxTargets.get(b.n) ?? [];
      if (!targets.length || !k.length) continue;
      const from = plan.samples.some((x) => x.cam) ? GLIDE_AT + GLIDE_DUR + 0.2 : 0.8;
      const done = new Set();
      for (const smp of plan.samples) {
        if (smp.t < from || !smp.seen || !smp.target) continue;
        const rects = xt.spotRects(smp, frame);
        const key = rects.map((r) => [r.x0, r.y0, r.x1, r.y1].map((v) => Math.round(v * 60)).join(',')).join('|');
        if (done.has(key)) continue;
        done.add(key);
        if (done.size > th.spotText.maxBoxes) break;
        const kk = Math.min(k[k.length - 1], Math.max(k[0], Math.round((b.start + smp.t) * P.qaFps)));
        rects.forEach((r) => crops.push({ b, t: b.start + smp.t, kk, rect: r, targets }));
      }
    }
    if (crops.length) {
      await Promise.all(crops.map(async (c, j) => {
        const r = c.rect;
        const x0 = Math.max(0, r.x0);
        const y0 = Math.max(0, r.y0);
        const x1 = Math.min(1, r.x1);
        const y1 = Math.min(1, r.y1);
        c.file = path.join(tmp, `spot-${j}.png`);
        c.crop = [x0, y0, x1, y1].map((v) => v.toFixed(4)).join(',');
        await px.cropImagePooled(frameFiles[c.kk], c.file, x0, y0, x1 - x0, y1 - y0, th.spotText.zoom);
      }));
      // a box read as empty is read again with a margin around it: the OCR misses text touching the crop's edge
      const read = await px.readWithRetry(
        (files) => readText(I, files.map((file) => ({ file }))),
        crops.map((c) => c.file),
        async (f) => {
          const copy = f.replace(/\.png$/, '-pad.png');
          await px.padImagePooled(f, copy, th.spotText.retryPad);
          return copy;
        },
      );
      const said = new Set();
      for (const c of crops) {
        const text = (read.get(c.file) ?? []).map((l) => l.text).join(' ').trim();
        if (xt.spotTextOk(text, c.targets, th) || (!text && !th.spotText.flagEmpty)) continue;
        const key = `${c.b.n}|${text}`;
        if (said.has(key)) continue;
        said.add(key);
        flag(c.b, 'spot-text', 'error', text ? `the lit box at ${(c.t - c.b.start).toFixed(1)} s is around "${text.slice(0, 60)}", not the target "${c.targets[0]}"` : `the lit box at ${(c.t - c.b.start).toFixed(1)} s has no readable text in it (the target is "${c.targets[0]}")`, c.t);
      }
    }

    // ---- regression against the baseline
    const bdir = path.join(I.dir, 'baseline');
    const names = new Map();
    const baseName = (b) => {
      let s = slug(b.label);
      if (names.has(s)) s += `-${b.n}`;
      names.set(s, true);
      return s;
    };
    const refs = beats.map((b, i) => ({ b, name: baseName(b), ks: th.gate.baselineAt.map((f) => perBeat[i][Math.min(perBeat[i].length - 1, Math.floor(f * perBeat[i].length))]).filter((k) => k !== undefined) }));
    if (I.opts.baseline) {
      const keep = new Set();
      for (const r of refs) {
        if (!I.sel(r.b)) continue;
        r.ks.forEach((k, j) => {
          fs.mkdirSync(bdir, { recursive: true });
          fs.copyFileSync(frameFiles[k], path.join(bdir, `${r.name}-${j + 1}.jpg`));
        });
      }
      for (const r of refs) r.ks.forEach((_, j) => keep.add(`${r.name}-${j + 1}.jpg`));
      if (!I.only && fs.existsSync(bdir)) for (const f of fs.readdirSync(bdir)) if (f.endsWith('.jpg') && !keep.has(f)) fs.rmSync(path.join(bdir, f));
      meta.baseline = `stored ${refs.filter((r) => I.sel(r.b)).length} beats`;
    } else if (fs.existsSync(bdir) && fs.readdirSync(bdir).some((f) => f.endsWith('.jpg'))) {
      // the SSIM reads of every beat go through the pool together; the flags are added in beat order
      const scored = await Promise.all(refs.map(async (r) => {
        if (!I.sel(r.b)) return null;
        const got = await Promise.all(r.ks.map(async (k, j) => {
          const ref = path.join(bdir, `${r.name}-${j + 1}.jpg`);
          return fs.existsSync(ref) ? { k, s: await px.ssimPooled(ref, frameFiles[k], readSize({ w: 960, h: 540 }, frame)) } : null;
        }));
        return got.filter(Boolean);
      }));
      for (const [ri, r] of refs.entries()) {
        if (!I.sel(r.b)) continue;
        const scores = scored[ri];
        if (!scores.length) flag(r.b, 'changed', 'info', 'new beat: no baseline frame (run --baseline when you are happy with the cut)');
        else {
          const worst = scores.reduce((a, c) => (c.s < a.s ? c : a));
          if (worst.s < th.gate.ssimChanged) flag(r.b, 'changed', 'warn', `differs from the baseline: SSIM ${worst.s.toFixed(3)} (limit ${th.gate.ssimChanged})`, at(worst.k));
        }
      }
    }

    loudnessChecks();

    // ---- thumbnails for the flags (drawn after all flags are in)
    thumbnails(frameFiles);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    out.tmp = null;
    throw e;
  }
  return out;
}

/**
 * Designed beats (a motion graphic: type "graphic"): the picture holds still, and no content text sits where the captions land.
 * Both read the preview's quarter-second jpgs the pixel layer already wrote (the text through the content cache). A beat marked
 * as a peak (cut list "peak", or props.peak on its shot) may push in. Each flag is a warning.
 */
/** Camera kicks and bounces in designed shots, read from each render at full detail (lib/qa-kick-footage.mjs). */
async function kickChecks(I, flag) {
  const items = [];
  for (const b of I.beats) {
    if (b.kind !== 'clip' || !I.sel(b) || !(b.len > 0)) continue;
    const pick = I.picks.get(b.n);
    if (b.type !== 'graphic' && !pick) continue;
    if (!pick && (b.speed ?? 1) !== 1) continue;
    const file = pick?.file ?? I.cut.media[b.src];
    const slides = I.shotFor.get(b.n)?.props?.slides;
    items.push({ beat: b.n, file, start: pick ? 0 : (b.b?.inSec ?? 0), len: b.len, at: b.start, slides: Array.isArray(slides) ? slides : [] });
  }
  try {
    for (const f of await checkKickFootage(items, I.th.jerk, { cacheFile: path.join(I.dir, 'kick-footage-cache.json') })) flag(I.beats.find((b) => b.n === f.beat), f.rule, f.severity, f.evidence, f.t);
  } catch (e) {
    flag(I.beats[0], 'camera-kick', 'warn', `camera kicks could not be read: ${e.message}`, 0);
  }
}

async function designedChecks(I, flag, pixels) {
  const files = pixels.frameFiles ?? [];
  const beats = I.beats.filter((b) => b.kind === 'clip' && b.type === 'graphic' && I.sel(b) && b.len > 0);
  if (!files.length || !beats.length) return;
  const fps = I.th.pixels.qaFps;
  const frameOf = (b, t) => {
    const lo = Math.ceil(b.start * fps);
    const hi = Math.min(files.length - 1, Math.max(lo, Math.floor((b.end - 0.05) * fps)));
    return Math.min(hi, Math.max(lo, Math.round(t * fps)));
  };
  const C = I.th.camera;
  const moving = beats.filter((b) => b.len >= C.minBeatSec && !b.peak && I.shotFor.get(b.n)?.props?.peak !== true && !declaresCamera(I.shotFor.get(b.n)));
  const rows = await Promise.all(moving.map(async (b) => {
    const ka = frameOf(b, b.start + C.fromAt * b.len);
    const kb = frameOf(b, b.start + C.toAt * b.len);
    if (kb <= ka) return null;
    const [a, c] = await Promise.all([grayOfFile(files[ka]), grayOfFile(files[kb])]);
    return a && c ? { beat: b.n, move: fitMove(a, c), span: (kb - ka) / fps / b.len, sec: b.len } : null;
  }));
  for (const f of checkCamera(rows.filter(Boolean), C, { rate: I.config.motion?.drift ?? 0 })) flag(I.beats[f.beat - 1], f.rule, f.severity, f.evidence);
  const Z = I.th.captionZone;
  const picks = beats.flatMap((b) => [...new Set(Z.at.map((f) => frameOf(b, b.start + f * b.len - (f > 0.9 ? 0.05 : 0))))].map((k) => ({ b, k })));
  const lines = await readText(I, picks.map(({ k }) => ({ file: files[k] })));
  // with no caption slot, a Short beat whose type column draws in the shared word slot is checked by shorts-caption-type instead
  const typeBeat = (n) => skipsCaptionZone(I.shortShot, I.config.shorts?.kit, n, { block: !!I.block });
  // with the text block the zone is the block's band, and the block's own words there are not content
  const own = (n, ls) => (I.block ? notBlockText(ls, blockWordsOf(I.block, n)) : ls);
  const zoneRows = picks.filter(({ b }) => !typeBeat(b.n)).map(({ b, k }) => ({ beat: b.n, at: k / fps, lines: own(b.n, linesInCaptionZone(lines.get(files[k]) ?? [], Z, I.th.pixels.labelStrip)) })).filter((r) => r.lines.length);
  for (const f of checkCaptionZone(zoneRows, Z)) flag(I.beats[f.beat - 1], f.rule, f.severity, f.evidence, f.t);
  // each designed scene against the reference strip of its kind, when there is one (lib/ref-strip.mjs)
  const L = I.th.look;
  const portrait = I.frame.height > I.frame.width;
  // a Short's stand-in beats against the kit's own portrait strips; its footage beats are the recording, not a scene
  const footage = new Set(beats.filter((b) => b.kind === 'clip').map((b) => b.n));
  await Promise.all(beats.map(async (b) => {
    const shot = portrait ? null : I.shotFor.get(b.n);
    const scene = portrait ? pieceOf(I.shortShot, b.n, footage) : shot?.composition;
    const file = scene ? stripFile(scene, { cfg: I.th, portrait }) : null;
    const strip = file ? readStrip(file) : null;
    if (!strip || b.len < 1) return;
    const g = await xt.clipGrayPooled(I.previewFile, b.start, b.len, L.refFrames / b.len, L.refW, L.refH);
    const samples = Array.from({ length: g.count }, (_, i) => ({ at: (i + 0.5) / g.count, gray: g.buf.subarray(i * g.n, (i + 1) * g.n), w: g.w, h: g.h }));
    if (!samples.length) return;
    const f = referenceFlag(stripDistance(strip, samples, { cfg: I.th }), scene, { cfg: I.th });
    if (f) flag(b, f.rule, f.severity, f.evidence);
  }));
  // ink on the top, left and right edges, from three of the jpgs of each beat
  const E = I.th.edgeText;
  const edgeRows = await Promise.all(beats.map(async (b) => {
    const ks = [...new Set(E.at.map((f) => frameOf(b, b.start + f * b.len)))];
    const got = await Promise.all(ks.map((k) => rgbFrame(files[k], { w: E.w, h: E.h })));
    const samples = [];
    ks.forEach((k, j) => got[j] && samples.push({ at: +(k / fps).toFixed(2), ...edgeInk(got[j], E.w, E.h, E) }));
    return { beat: b.n, samples };
  }));
  for (const f of checkEdgeRows(edgeRows, E)) flag(I.beats[f.beat - 1], f.rule, f.severity, f.evidence, f.t);
  // a card that shows content from its first moments: frames straight from the preview at the start of the beat
  const S = I.th.emptyStart;
  const startRows = await Promise.all(beats.map(async (b) => {
    const ts = S.at.filter((t) => t < b.len);
    const got = await Promise.all(ts.map((t) => rgbFrame(I.previewFile, { t: b.start + t, w: S.w, h: S.h })));
    return { beat: b.n, shares: got.filter(Boolean).map((f) => contentShare(f, S.w, S.h, S)) };
  }));
  for (const f of checkEmptyStart(startRows, S)) flag(I.beats[f.beat - 1], f.rule, f.severity, f.evidence);
  // a card whose content has left before the end: frames straight from the preview, the last moment backwards
  const N = I.th.emptyEnd;
  const count = Math.ceil(N.maxSec / N.step) + 2;
  const endRows = await Promise.all(beats.map(async (b) => {
    const ts = Array.from({ length: count }, (_, i) => b.len - 0.04 - i * N.step).filter((t) => t > 0);
    const got = await Promise.all(ts.map((t) => rgbFrame(I.previewFile, { t: b.start + t, w: N.w, h: N.h })));
    return { beat: b.n, shares: got.filter(Boolean).map((f) => contentShare(f, N.w, N.h, N)) };
  }));
  for (const f of checkEmptyEnd(endRows, N)) flag(I.beats[f.beat - 1], f.rule, f.severity, f.evidence);
}

/** Motion scenes: marks drawn before their animation, two marks on one text, outlined digits with inner lines. */
async function motionChecks(I, flag) {
  const { motion, beats, cut, th } = I;
  if (!motion) return;
  const outer = flag;
  const hfDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'motion', 'hf');
  // the beats are read together through the ffmpeg pool; each one's flags are added in beat order
  const perBeat = await Promise.all(beats.map(async (b) => {
    const mine = [];
    const flag = outer.into(mine);
    const shot = I.shotFor.get(b.n);
    if (b.type === 'footage' || b.kind !== 'clip' || !I.sel(b) || !shot) return mine;
    const file = cut.media[b.src];
    if (!file || !fs.existsSync(file)) return mine;
    const len = Math.min(b.b.durSec, px.durationOf(file) - b.b.inSec);
    if (len <= 0.5) return mine;
    const fr = await mk.rgbFramesPooled(file, b.b.inSec, len, th.marks.markFps, th.marks.markW, th.marks.markH);
    for (const f of mk.checkMarks(mk.trackShapes(fr.frames, fr.w, fr.h, th.marks), th.marks.markFps, th.marks)) flag(b, f.rule, 'error', f.evidence, b.start + f.t);
    const num = { ...(motion.defaults?.[shot.composition] ?? {}), ...shot.props }.num;
    if (num !== undefined && /^\d+$/.test(String(num))) {
      const at = Math.max(b.b.inSec, b.b.inSec + len - 0.6);
      const G = readSize({ w: 1280, h: 720 }, I.frame);
      const big = await mk.rgbFramesPooled(file, at, 0.1, 10, G.w, G.h);
      const r = big.frames[0] ? gl.checkOutline(big.frames[0], G.w, G.h, num, th.glyphs, th.marks) : null;
      if (r) {
        let cause = '';
        try {
          const hits = gl.lintOutlines(gl.outlineSources(shot, { hfDir }));
          if (hits.length) cause = ` (the scene code draws outlined text with no mask: ${hits.map((h) => `${h.file}:${h.line}`).join(', ')})`;
        } catch {
          /* no scene code to point at */
        }
        flag(b, r.rule, 'error', r.evidence + cause, b.start + len - 0.6);
      }
    }
    return mine;
  }));
  for (const list of perBeat) outer.list.push(...list);
}

/** Designed shots whose siblings arrive at one equal gap (lib/qa-look.mjs). Reads the motion props, so it runs on every run. */
function staggerChecks(I, flag) {
  for (const shot of I.motion?.shots ?? []) {
    const n = [...shotsByBeat([shot], I.beats, I.raw?.media).keys()][0];
    const b = n === undefined ? null : I.beats[n - 1];
    if (!b) continue;
    const props = shotView(I.motion, shot).props;
    // the props' own sets; an F row's marks are a designed device and never one (shotStaggerSets)
    for (const set of shotStaggerSets({ ...shot, props }, { min: I.th.look.staggerMin })) {
      const f = oneStagger(set.starts, { path: set.path, cfg: I.th });
      if (f) flag(b, f.rule, f.severity, f.evidence);
    }
  }
}

/** Footage beats with a highlight: the same underline, finished in time. */
function focusPropChecks(I, flag) {
  for (const b of I.beats.filter((x) => I.sel(x) && x.fx)) {
    const props = planFor(I.shots, b, I.focus);
    if (props && props.composition === undefined) for (const f of [...checkFocusProps(props), ...lateHighlights(props, I.th.focus)]) flag(b, f.rule, f.severity, f.evidence);
  }
}

/** Resolve report sanity. */
function resolveChecks(I, flag) {
  const reportFile = I.opts.resolveReport ?? path.join(I.config.paths.output, 'resolve-report.txt');
  if (I.only) return;
  if (fs.existsSync(reportFile)) {
    const frames = I.starts[I.starts.length - 1].endFrame;
    for (const f of checkResolveReport(fs.readFileSync(reportFile, 'utf8'), { items: I.beats.length, frames, name: I.cut.name })) flag(I.beats[0], f.rule, f.severity, f.evidence, 0);
  } else {
    flag(I.beats[0], 'markers', 'info', 'no Resolve import report yet (run the import script in Resolve)', 0);
  }
}

/** Runs every layer. Returns { flags, meta, pixels } where pixels holds the frames for the report's thumbnails. */
export async function check(I) {
  const { beats, opts } = I;
  const flags = [];
  // flag.into(list) adds to another list (a beat checked on its own), flag.list is the run's own list
  const flagInto = (list) => (b, rule, severity, evidence, t = null) => list.push({ beat: b.n, label: b.label, scene: b.scene, t: t ?? b.start, rule, severity, evidence });
  const flag = Object.assign(flagInto(flags), { into: flagInto, list: flags });
  const byN = new Map(beats.map((b) => [b.n, b]));
  const scanned = I.only ? beats.filter((b) => I.only.has(b.n)).length : beats.length;
  const meta = { cut: path.basename(I.file), beats: beats.length, scanned, carriedOver: beats.length - scanned, modeLine: modeLine({ mode: opts.mode, scanned, total: beats.length, noEarlier: opts.changed && !I.last, rulesChanged: I.rulesChanged, why: opts.final ? 'the final gate reads every beat' : opts.full ? '--full' : opts.baseline ? '--baseline' : '' }), timelineSec: Number(I.tlTotal.toFixed(3)), fps: I.th.pixels.qaFps, mode: opts.changed ? (I.last ? `changed: ${I.changed.length} of ${beats.length} beats${I.rulesChanged ? ' (QA rules changed)' : ''}` : 'changed: no earlier run, all beats') : I.only ? `beats ${[...I.only].join(',')}` : 'full' };
  for (const f of artifactFlags(artifactRows(I))) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
  cutChecks(I, flag, byN);
  voiceCutChecks(I, flag, byN);
  staggerChecks(I, flag);
  const { plans, fxTargets } = planChecks(I, flag, byN);
  await shortsChecks(I, flag, plans);
  const pixels = await pixelChecks(I, flag, plans, fxTargets, meta);
  if (opts.final) {
    // a draft voice never reaches a final (not waivable); both preview names, since either can be the one the gate reads
    const previews = [...new Set([I.previewFile, path.join(I.config.paths.output, 'preview', `${I.cutBase}.mp4`), path.join(I.config.paths.output, 'preview', `${I.cutBase}-focus.mp4`)])];
    for (const evidence of draftVoiceProblems({ config: I.config, root: I.root, raw: I.raw, previews })) flag(beats[0], 'draft-voice-in-final', 'error', evidence, 0);
    // music ducking under a draft speech file is not the recorded voice: a warning, so a final never has it silently
    if (musicSettings(I.config).draftSpeech) flag(beats[0], 'draft-speech-in-final', 'warn', `audio.music.draftSpeech is set (${musicSettings(I.config).draftSpeech}): the music ducks under that file, not the recorded voice; remove it once the voice is timed`, 0);
    // a stand-in shot or a leftover placeholder never reaches a final (not waivable)
    for (const p of standinProblems({ beats, shotFor: I.shotFor, raw: I.raw })) flag(p.beat, 'standin-in-final', 'error', p.evidence);
    const scanned = await finalLeakScan(I, flag, flags.slice(), (items) => readText(I, items));
    if (scanned) meta.finalScan = scanned;
  }
  try {
    await designedChecks(I, flag, pixels);
    await kickChecks(I, flag);
    if (fs.existsSync(I.previewFile) && !I.opts.layoutOnly) {
      // frame height of designed beats, and one backdrop for every beat (lib/qa-height.mjs, lib/qa-backdrop.mjs)
      const sel = (list) => list.filter((b) => I.sel(b) && b.len > 0).map((b) => ({ ...b, n: b.n, start: b.start, end: b.end }));
      for (const f of heightFlags(I.previewFile, sel(beats.filter((b) => b.kind === 'clip' && b.type === 'graphic')), I.config)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
      // cards that hide the footage for long (lib/qa-overlay-cover.mjs): designed beats whose shot carries footage
      for (const f of coverFlags(I.previewFile, sel(beats.filter((b) => b.kind === 'clip' && b.type === 'graphic')), I.shotFor, I.config)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
      for (const f of backdropFlags(I.previewFile, sel(beats.filter((b) => b.kind === 'clip')), I.config)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence);
    }
    if (fs.existsSync(I.previewFile) && !I.opts.layoutOnly && I.cut.sfx?.length) {
      // every sound cue lands 0 to 100 ms after a visual change at its spot (a swish up to 150 ms before one): a cue under nothing is off
      const cues = cuesOnPreview(I.cut.sfx, beats, I.th.sound).filter((c) => I.sel(byN.get(c.n)));
      for (const f of checkSound(await soundRows(I.previewFile, cues, I.th.sound), I.th.sound)) flag(byN.get(f.beat), f.rule, f.severity, f.evidence, f.t);
    }
    await motionChecks(I, flag);
    focusPropChecks(I, flag);
    resolveChecks(I, flag);
  } catch (e) {
    if (pixels.tmp) fs.rmSync(pixels.tmp, { recursive: true, force: true });
    throw e;
  }
  return { flags, meta, pixels };
}

// ---- step 3: report ----

/**
 * The text view of the cut (lib/qa-transcript.mjs) and the text read in each beat's frames, kept in <base>-text.json so a
 * --changed run still shows the beats it did not read. A failure here never fails the QA run: the view says what went wrong.
 */
function writeTextView(I, result) {
  const { beats, opts } = I;
  const keep = `${I.statePathBase}-text.json`;
  try {
    const text = mergeBeatText(readJson(keep, {}), I.beatText ?? {}, beats);
    if (!opts.noState) fs.writeFileSync(keep, JSON.stringify(text));
    const shots = new Map();
    for (const [n, s] of shotsByBeat(I.motion?.shots ?? [], beats, I.raw?.media)) shots.set(n, shotView(I.motion, s, { config: I.config, cut: I.cut }));
    const w = timelineWords({ raw: I.raw, read: I.cut, config: I.config, voiceFile: voiceFile({ root: I.root, config: I.config }) });
    fs.writeFileSync(textFile(I.statePathBase), renderTranscript({ result, beats, shots, words: w.words, wordsNote: w.note, text, th: I.th }));
  } catch (e) {
    fs.writeFileSync(textFile(I.statePathBase), `Cut check text view: not written (${e.message})\n`);
  }
}

/** Carries the last flags of the beats a --changed run did not look at, applies waivers, writes the files and the state. */
export function report(I, { flags, meta, pixels }) {
  const { beats, opts } = I;
  const base = I.statePathBase;
  const byN = new Map(beats.map((b) => [b.n, b]));
  // a --changed run keeps the last flags of the beats it did not look at
  if (opts.changed && I.last && I.only) {
    try {
      const prev = JSON.parse(fs.readFileSync(`${base}.json`, 'utf8'));
      const labelOf = new Map(beats.map((b) => [b.n, b.label]));
      let carried = 0;
      for (const f of [...prev.flags, ...prev.waived]) {
        if (I.only.has(f.beat) || GLOBAL_RULES.has(f.rule) || labelOf.get(f.beat) !== f.label) continue;
        if (f.rule === 'repeated-picture' && (I.only.has(f.beat - 1) || I.beats[f.beat - 1]?.refrain)) continue;
        // a near-duplicate that names a beat that changed is worked out again
        if (f.rule === 'near-duplicate' && I.own?.has(Number(/looks like beat (\d+)/.exec(f.evidence ?? '')?.[1]))) continue;
        const { why, at, timeline, ...rest } = f;
        flags.push(rest);
        carried++;
      }
      meta.carried = carried;
    } catch {
      /* no earlier report: nothing to carry */
    }
  }
  // the gate before an import needs a current preview: a stale one is an error
  if (opts.gate) for (const f of flags) if (f.rule === 'stale-preview' && f.severity === 'warn') f.severity = 'error';

  // a draft build (yt build --draft) warns on the voice rules the owner's recording settles; it never counts as final
  const severe = applySeverity(flags, I.th.severity);
  // a still or freeze waiver lapses when its beat's picture changed since the gate that saw it (lib/qa-waivers.mjs)
  const lapsed = lapseWaivers(beats, I.last?.waivers ?? {});
  const { flags: kept, waived } = applyWaivers(opts.draft ? draftFlags(severe) : severe, lapsed.beats);
  const counts = { error: 0, warn: 0, info: 0 };
  for (const f of kept) counts[f.severity]++;
  if (pixels.attachThumbs) pixels.attachThumbs(kept);
  // the timeline moment of a flag: the beat's frame-rounded start plus how far into the beat the preview moment is
  const place = (f) => {
    const b = byN.get(f.beat);
    const off = Math.min(Math.max(0, f.t - b.start), b.len);
    const tl = b.tlStart + off;
    const source = b.kind === 'clip' ? ` (source ${b.src} ${fmtSource(b.b.inSec + off * b.speed)})` : '';
    return { ...f, timeline: Number(tl.toFixed(3)), at: fmtTimeline(tl), where: `beat ${b.n}${b.label ? ` "${b.label}"` : ''} at ${fmtTimeline(tl)}${source}` };
  };
  const clean = ({ frame, ...f }) => f;

  // waivers whose beat's source changed since the last gate; a gate run records the files it saw
  const waiversChanged = changedWaivers(beats, I.last?.waivers ?? {});
  const result = {
    meta: { ...meta, cutHash: I.stamp, previewFile: I.previewRead, previewBuiltAt: I.previewStale?.builtAt ?? (fs.existsSync(I.previewRead) ? previewBuiltAt(I.previewRead) : null), previewStale: I.previewStale ? true : undefined, counts, waived: waived.length, stale: pixels.stale ?? undefined, draft: opts.draft ? true : undefined },
    flags: kept.map(place).map(clean),
    waived: waived.map(place).map(clean),
    waiversLapsed: lapsed.lapsed.map((w) => ({ ...w, where: place({ beat: w.beat, t: byN.get(w.beat).start }).where })),
    waiversChanged: waiversChanged.map((w) => ({ ...w, where: place({ beat: w.beat, t: byN.get(w.beat).start }).where })),
  };
  const html = renderHtml(result, kept, pixels.thumbs, opts.now ?? new Date());
  fs.writeFileSync(`${base}.json`, JSON.stringify(result, null, 2) + '\n');
  fs.writeFileSync(`${base}.html`, html);
  writeTextView(I, result);
  if (pixels.tmp) fs.rmSync(pixels.tmp, { recursive: true, force: true });

  // remember what each checked beat looked like, so --changed knows what to check next time, and
  // (on a gate) the size and time of every waived beat's source, so the next gate can list the ones that changed
  const previewThere = fs.existsSync(I.previewFile);
  if (!opts.noState && !opts.layoutOnly && (previewThere || opts.gate)) {
    // a partial run keeps the beats it did not check only when they were checked by the same rules
    const state = { rules: I.rules, beats: I.only && I.last && !I.rulesChanged ? { ...I.last.beats } : {}, waivers: { ...(I.last?.waivers ?? {}) } };
    if (previewThere) {
      for (const b of beats) if (I.sel(b)) state.beats[b.n] = I.keys[b.n];
      for (const n of Object.keys(state.beats)) if (!byN.has(Number(n))) delete state.beats[n];
    }
    if (opts.gate) {
      state.waivers = {};
      for (const b of beats) if (b.allow.length) state.waivers[b.n] = { label: b.label, fp: b.fp, ...sourceSignature(b.source) };
    }
    fs.writeFileSync(I.statePath, JSON.stringify(state, null, 1) + '\n');
  }
  return { ...result, files: { html: `${base}.html`, json: `${base}.json`, text: textFile(base) }, ok: counts.error === 0 };
}

/** The whole run: collect, check, report. ctx is { root, config, file, raw } as the other steps take. */
export async function qa(ctx, opts = {}) {
  const I = collect(ctx, opts);
  const found = await check(I);
  return report(I, found);
}

/** The line about the final leak scan: what was read, what was not and why. */
export function finalScanLine({ frames, sec, beatsRead, beatsReused, why }) {
  const beats = (n) => `${n} beat${n === 1 ? '' : 's'}`;
  return `  final leak scan: ${beats(beatsRead)} read, ${beats(beatsReused)} reused from a clean scan (${frames} frames read in ${sec} s)${why ? `; every beat was read: ${why}` : ''}`;
}

/** The CLI body: prints a short summary, returns true when there are no errors. */
export async function runQa(ctx, opts = {}) {
  const t0 = Date.now();
  const r = await qa(ctx, opts);
  const c = r.meta.counts;
  const secs = ((Date.now() - t0) / 1000).toFixed(0);
  const waivedErrors = waivedErrorLines(r.waived);
  writeStepStats({ qa: { errors: c.error, warnings: c.warn, rules: errorsByRule(r.flags), mode: r.meta.mode, waivedErrors } });
  console.log(`yt cut qa${opts.gate ? ' --gate' : ''}${opts.draft ? ' --draft' : ''}: ${r.meta.modeLine ?? r.meta.mode}: ${c.error} errors, ${c.warn} warnings, ${c.info} notes, ${r.meta.waived} waived (${secs} s)`);
  for (const l of previewLines({ previewRead: r.meta.previewFile, previewStale: r.meta.previewStale ? { builtAt: r.meta.previewBuiltAt ? new Date(r.meta.previewBuiltAt) : null } : null })) console.log(l);
  const listWaivers = () => {
    for (const w of r.waiversLapsed ?? []) console.log(`  waiver lapsed: ${w.where}: "${w.rules.join('", "')}" (${w.why}); ${w.reason}; the rule counts again`);
    for (const w of r.waiversChanged) console.log(`  waiver to re-check: ${w.where}: "${w.allow.join('", "')}" (${w.why}); ${w.reason}`);
  };
  if (r.meta.mix) console.log(`  ${r.meta.mix.text}`);
  if (r.meta.finalScan) console.log(finalScanLine(r.meta.finalScan));
  if (opts.gate) {
    // the gate before a Resolve import: just what blocks it
    for (const f of r.flags.filter((x) => x.severity === 'error')) console.log(`  ${f.where}: ${f.rule}: ${f.evidence}`);
    for (const l of waivedErrors) console.log(`  ${l}`);
    listWaivers();
    console.log(r.ok ? '  gate open: no errors' : '  gate closed: fix the errors above (or waive a real exception in the cut list), rebuild the preview, run again');
    console.log(`  ${r.files.html}`);
    return r.ok;
  }
  const worst = r.flags.filter((f) => f.severity !== 'info');
  const rules = {};
  for (const f of worst) (rules[f.rule] ??= []).push(`${f.beat} (${f.at})`);
  for (const [rule, ns] of Object.entries(rules).sort()) console.log(`  ${rule.padEnd(18)} beats ${[...new Set(ns)].join(', ')}`);
  listWaivers();
  if (r.meta.baseline) console.log(`  baseline: ${r.meta.baseline}`);
  console.log(`  ${r.files.html}\n  ${r.files.json}\n  ${r.files.text} (text view: read this before asking for frames)`);
  return r.ok;
}

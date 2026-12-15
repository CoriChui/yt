// Waivers in the cut list: a beat can say "qa": { "allow": ["floating-pane"], "why": "..." } to let a rule
// through on that beat. The rules for a waiver:
//   - privacy rules (privacy, privacy-*) are never waivable
//   - a waiver needs a written reason (why)
//   - every name in allow must be a known rule, or a family (the part of a rule before its first dash
//     that other rules share, such as "spot" for spot-flicker)
// A waiver that breaks one of these is an error of its own (rule "waiver", itself not waivable). The report
// also lists waivers whose beat's source file changed since the last gate, because the reason may no longer hold.

import fs from 'node:fs';

/** Every rule the gate can raise. A waiver may name one of these or a family of them. */
export const RULES = [
  // plan checks
  'target-missing', 'spot-flicker', 'spot-boxes', 'spot-scroll-lag', 'spot-jump', 'spot-short', 'spot-slide', 'spot-text',
  'camera-drift', 'camera-reversal', 'camera-scale', 'camera-pump', 'small-panel', 'pane-flicker', 'glide-off-target', 'plan-missing',
  // pixel checks
  'edge-cut', 'floating-pane', 'stuck', 'in-beat-jump', 'source-choppy', 'frame-drops', 'orphan', 'still-picture', 'frozen-frame', 'black', 'near-duplicate', 'changed',
  'privacy-account', 'privacy-path', 'privacy-leak', 'privacy-text', 'privacy-props', 'privacy-final',
  // the cut as a whole
  'gap', 'offline', 'no-render', 'stale-preview', 'preview-stale', 'length', 'markers', 'structure', 'continuity', 'hook-audio', 'highlight-voice', 'voice-approved',
  // motion scenes and focus props
  'premature-mark', 'mark-order', 'glyph-artifact', 'highlight-late', 'highlight-style',
  // guards
  'late-element', 'same-graphic', 'loudness-step',
  // the video's own rules (rules/video-rules.json)
  'video-rule',
  // a note: a HyperFrames shot's props could not be resolved for QA
  'shot-props',
  // the beat overlay track (kinetic type cards with alpha)
  'overlay-blank', 'overlay-clipped', 'overlay-outside-safe', 'overlay-timing', 'overlay-size',
  // highlights
  'underline-offset',
  // raw ids and highlights that miss their object
  'raw-id-on-screen', 'highlight-off-object',
  // layout
  'card-row', 'real-footage-count', 'design-overflow', 'design-voice-end', 'repeated-picture',
  // designed beats
  'camera-move', 'camera-reversal', 'camera-no-cause', 'camera-budget', 'loss-mark-pile', 'loss-mark-on-building', 'mark-off-sprite', 'caption-overlap', 'edge-text', 'empty-start', 'empty-end',
  // look of designed scenes (provisional)
  'frame-height', 'overlay-covers-footage', 'backdrop-mismatch', 'heading-overlap', 'one-stagger', 'linear-move', 'reference-distance',
  // sound cues (provisional)
  'sound-off', 'artifact-silent', 'reply-card-silent',
  // repeated footage
  'replayed-footage', 'replayed-footage-family', 'same-moment-zoom', 'frozen-tail', 'same-game-moment', 'clock-step-back', 'backdrop-before-event', 'footage-push', 'colour-mix', 'preview-unfocused', 'inner-source-cut',
  // jerks in one recording and camera kicks in designed shots (lib/qa-jerk.mjs)
  'recording-rewind', 'recording-skip', 'recording-flash', 'recording-cut-edge', 'camera-kick', 'camera-bounce',
  // a whole-frame flash, the picture looping back inside a beat, held frames in slow-mo
  'full-frame-flash', 'picture-loops-back', 'slow-mo-held-frames', 'footage-repeated-frames',
  // a speed that yt audio tighten or retime set (a note)
  'speed-note',
  // the picture shows a later chapter of its film than the voice names
  'chapter-ahead',
  // a designed shot still shows a name the video lists as cut
  'cut-name-on-screen',
  // words
  'banned-design-word', 'banned-voice-word', 'illustration-label', 'quote-source', 'unexplained-code',
  // a draft voice in a final (never waivable)
  'draft-voice-in-final',
  // music that ducks under a draft speech file in a final (a warning)
  'draft-speech-in-final',
  // a stand-in or a placeholder in a final (never waivable)
  'standin-in-final',
  // a Short: only original recordings; a line in the owner's clone is marked synthetic (never waivable)
  'shorts-no-watermark', 'shorts-synthetic-unmarked',
  'shorts-safe-zone', 'shorts-caption-type', 'shorts-text-block', 'shorts-block-over-ui', 'shorts-label-offset', 'shorts-label-zone', 'shorts-length', 'shorts-voice-start', 'shorts-first-frame', 'shorts-ends-on-result', 'shorts-crop-scale',
  'shorts-text-size', 'shorts-follow-moves', 'shorts-edge-text', 'shorts-white-flash', 'shorts-inset-text',
  'shorts-illustration-run', 'shorts-footage-share', 'shorts-panel-fill', 'shorts-hold-motion', 'shorts-encode', 'shorts-render',
  // lines of shot-requirements.md the data can answer (lib/qa-shotreq.mjs)
  'footage-full-width', 'repeat-mark', 'label-repeat',
  // the word-frame judge (yt cut wordframes)
  'word-not-shown',
  // the waiver rules themselves
  'waiver',
];

/** Rules that no longer exist: an old waiver naming one is accepted and does nothing. */
// shorts-no-synthetic went when a Short could be read by the clone (owner, 2026-11-25)
const RETIRED = ['dead-stretch', 'hf-props', 'shorts-no-synthetic'];
const waives = (allow, rule) => allow.some((a) => rule === a || rule.startsWith(`${a}-`));
const isPrivacy = (name) => name === 'privacy' || name.startsWith('privacy-');
/** Rules that can never be waived, by exact name or by a family that covers them ("draft", "draft-voice", "standin"). */
export const NEVER_WAIVABLE = ['draft-voice-in-final', 'standin-in-final', 'shorts-synthetic-unmarked'];
export const isNeverWaivable = (name) => isPrivacy(name) || NEVER_WAIVABLE.some((r) => r === name || r.startsWith(`${name}-`));
const isKnown = (name) => RETIRED.includes(name) || RULES.some((r) => r === name || r.startsWith(`${name}-`));

/** Waiver problems for the beats: [{ beat, label, rule: 'waiver', severity: 'error', evidence }]. beats carry { n, label, allow, why }. */
export function checkWaivers(beats) {
  const out = [];
  const err = (b, evidence) => out.push({ beat: b.n, label: b.label, rule: 'waiver', severity: 'error', evidence });
  for (const b of beats) {
    if (!b.allow?.length) continue;
    if (!String(b.why ?? '').trim()) err(b, `waives ${b.allow.map((a) => `"${a}"`).join(', ')} with no "why": a waiver needs a written reason in qa.why`);
    for (const a of b.allow) {
      if (isPrivacy(a)) err(b, `waives "${a}": privacy rules cannot be waived; fix what is on screen`);
      else if (isNeverWaivable(a) && a.startsWith('shorts')) err(b, `waives "${a}": a line in the cloned voice is always marked synthetic; run yt voice clone mark --write`);
      else if (isNeverWaivable(a)) err(b, `waives "${a}": a draft voice or stand-in cannot be waived into a final; use the real voice and real shots`);
      else if (!isKnown(a)) err(b, `waives "${a}", which is no known rule or family (a typo?)`);
    }
  }
  return out;
}

/** Sorts the flags and moves waived ones to `waived`. A privacy flag and a waiver error are never waived. */
export function applyWaivers(flags, beats) {
  const byN = new Map(beats.map((b) => [b.n, b]));
  const kept = [];
  const waived = [];
  for (const f of flags) {
    const b = byN.get(f.beat);
    if (b && !isNeverWaivable(f.rule) && f.rule !== 'waiver' && waives(b.allow ?? [], f.rule)) waived.push({ ...f, why: b.why });
    else kept.push(f);
  }
  const order = (a, b) => a.t - b.t || a.beat - b.beat || a.rule.localeCompare(b.rule) || a.evidence.localeCompare(b.evidence);
  return { flags: kept.sort(order), waived: waived.sort(order) };
}

/** One line per waived error, for the owner: where, the rule, what it found and the reason given. Takes waived flags with `where`. */
export function waivedErrorLines(waived) {
  return waived.filter((f) => f.severity === 'error').map((f) => `waived error: ${f.where}: ${f.rule}: ${f.evidence} (reason: ${f.why})`);
}

/** What identifies a source file for the gate state: its size and modification time, null when it is gone. */
export function sourceSignature(file) {
  try {
    const s = fs.statSync(file);
    return { size: s.size, mtimeMs: Math.round(s.mtimeMs) };
  } catch {
    return { size: null, mtimeMs: null };
  }
}

/**
 * Waivers whose beat's source file is not the one the last gate saw. beats carry { n, label, allow, why, source };
 * last: the gate state's record, { [n]: { label, size, mtimeMs } }. A beat the last gate did not record is not
 * listed (nothing to compare). Returns [{ beat, label, allow, why, reason }].
 */
export function changedWaivers(beats, last) {
  const out = [];
  for (const b of beats) {
    const was = last?.[b.n];
    if (!b.allow?.length || !was || was.label !== b.label) continue;
    const now = sourceSignature(b.source);
    let reason = null;
    if (was.size === now.size && was.mtimeMs === now.mtimeMs) continue;
    if (now.size === null) reason = 'the source file is missing now';
    else if (was.size === null) reason = 'the source file was missing at the last gate';
    else if (was.size !== now.size) reason = `the source file changed size (${was.size} to ${now.size} bytes)`;
    else reason = 'the source file was modified (same size, new modification time)';
    out.push({ beat: b.n, label: b.label, allow: b.allow, why: b.why, reason });
  }
  return out;
}

/** Rules whose waiver is about how a picture looks over time: a stale reason is not a reason (owner C395). */
export const LAPSING = ['still-picture', 'frozen-frame', 'stuck', 'slow-mo-held-frames', 'footage-repeated-frames'];

/** What a still or freeze waiver was given for: the beat's src, in, dur, speed and the render of its source. */
export function beatFingerprint(r, b) {
  return [b.src ?? r?.src ?? '', r?.in ?? '', r?.dur ?? '', r?.speed ?? '', b.speed ?? ''].join('|');
}

/**
 * A waiver of a still or freeze rule lapses when its beat's fingerprint (src, in, dur, speed) or the source file's
 * size or time is not the one the last gate recorded. A beat the last gate did not record keeps its waiver (it is
 * recorded at the next gate). Returns { beats: beats with the lapsed rules taken out of `allow`, lapsed:
 * [{ beat, label, rules, why, reason }] }.
 */
export function lapseWaivers(beats, last) {
  const lapsed = [];
  const out = beats.map((b) => {
    const was = last?.[b.n];
    const rules = (b.allow ?? []).filter((a) => LAPSING.some((l) => l === a || l.startsWith(`${a}-`)));
    if (!rules.length || !was || was.label !== b.label) return b;
    const now = sourceSignature(b.source);
    let reason = null;
    if (was.fp !== undefined && was.fp !== b.fp) reason = 'the beat changed (src, in, dur or speed)';
    else if (b.source && (was.size !== now.size || was.mtimeMs !== now.mtimeMs)) reason = 'the beat\'s picture was rendered again (source file changed)';
    if (!reason) return b;
    lapsed.push({ beat: b.n, label: b.label, rules, why: b.why, reason });
    return { ...b, allow: b.allow.filter((a) => !rules.includes(a)) };
  });
  return { beats: out, lapsed };
}

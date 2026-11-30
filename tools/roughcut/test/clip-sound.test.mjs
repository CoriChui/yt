// The clip's own sound under the voice (W9): one envelope (the music's, at audio.duckDb), the beats it applies to, and
// the curve the preview plays.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dbAt } from '../../audio/lib/music-duck.mjs';
import { loadConfig } from '../../core/lib/project.mjs';
import { validate } from '../../core/lib/validate.mjs';
import { addCurves, clipDuck, clipEnvelope, clipSoundOn, duckedBeats, maskedPoints, playsOwnFile, pointsIn, shapeCurve, shapedBeat, shapePoints } from '../lib/clip-sound.mjs';
import { voiceMixArgs } from '../lib/voice-mix.mjs';

const { config } = loadConfig(null);
const duck = clipDuck(config);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} is not ${b}`);

test('the duck is the music timing at audio.duckDb, and clip sound is on by default', () => {
  assert.equal(duck.depthDb, -12);
  assert.equal(duck.leadSec, 0.08);
  assert.equal(duck.attackSec, 0.15);
  assert.equal(duck.releaseSec, 0.6);
  assert.equal(clipDuck({ ...config, audio: { ...config.audio, duckDb: -9 } }).depthDb, -9);
  assert.equal(clipSoundOn(config), true);
  assert.equal(clipSoundOn({ ...config, audio: { ...config.audio, clipSound: { enabled: false } } }), false);
  assert.equal(typeof config.audio.clipSound.why.enabled, 'string');
  assert.equal(typeof config.audio.why.duckDb, 'string');
  const base = { slug: 's', title: 'S', pitch: { id: 'p' } };
  assert.deepEqual(validate('video', { ...base, audio: { clipSound: { enabled: false } } }), []);
  assert.notDeepEqual(validate('video', { ...base, audio: { clipSound: { enabled: 'no' } } }), []);
});

test('a clip under one 2 s line is at 0 dB before the lead, -12 dB under the words, back after the release', () => {
  const pts = clipEnvelope([{ start: 2, end: 4 }], 8, duck);
  near(dbAt(pts, 1.5), 0, 'before the lead');
  near(dbAt(pts, 2), -12, 'at the first word');
  near(dbAt(pts, 3.9), -12, 'under the words');
  near(dbAt(pts, 4.7), 0, 'after the release');
  near(dbAt(pts, 2 - 0.08 - 0.15), 0, 'the ramp starts lead plus attack before the word');
  assert.ok(dbAt(pts, 4.3) < 0 && dbAt(pts, 4.3) > -12, 'the release is a ramp');
});

test('a short pause between two words keeps the dip, as for music', () => {
  const pts = clipEnvelope([{ start: 2, end: 3 }, { start: 3.5, end: 4 }], 8, duck);
  near(dbAt(pts, 3.25), -12, 'in the pause');
});

const spans = [{ start: 0, end: 2 }, { start: 2, end: 4 }, { start: 4, end: 6 }, { start: 6, end: 8 }];
const clip = (o = {}) => ({ kind: 'clip', src: 'A', inSec: 0, durSec: 2, ...o });

test('pointsIn gives the curve inside one span in its own time', () => {
  const pts = clipEnvelope([{ start: 2.5, end: 3.5 }], 8, duck);
  const inner = pointsIn(pts, 2, 4);
  near(inner[0].t, 0, 'starts at 0');
  near(inner.at(-1).t, 2, 'ends at the span length');
  for (const t of [0, 0.3, 0.5, 1, 1.5, 1.9, 2]) near(dbAt(inner, t), dbAt(pts, 2 + t), `at ${t}`);
});

test('muted, ownSound, meme, placeholder and silent beats are left alone; an untouched beat keeps its sound', () => {
  // the words from 2.5 to 5 s: the ramps stay inside beats 2 and 3 (down from 2.27 s, back by 5.6 s)
  const pts = clipEnvelope([{ start: 2.5, end: 5 }], 8, duck);
  const pick = (beats, hasSound) => duckedBeats(beats, spans, pts, hasSound);
  assert.deepEqual(pick([clip(), clip(), clip(), clip()]), [1, 2], 'beat 1 ends before the ramp, beat 4 starts after the release');
  assert.deepEqual(pick([clip(), clip({ mute: true }), clip({ ownSound: true }), clip()]), []);
  assert.deepEqual(pick([clip(), clip({ meme: 'm1' }), clip({ placeholder: true }), clip()]), []);
  assert.deepEqual(pick([clip(), { kind: 'placeholder', durSec: 2 }, clip(), clip()]), [2]);
  assert.deepEqual(pick([clip(), clip(), clip(), clip()], (i) => i !== 1), [2], 'a beat with no audio stream');
});

test('a beat with only the release tail of the line before is ducked too', () => {
  const pts = clipEnvelope([{ start: 2.5, end: 3.9 }], 8, duck);
  assert.deepEqual(duckedBeats([clip(), clip(), clip(), clip()], spans, pts), [1, 2]);
});

test('maskedPoints follows the envelope on ducked beats and stays at 0 dB on every other beat', () => {
  const pts = clipEnvelope([{ start: 2.5, end: 5 }], 8, duck);
  const beats = [clip(), clip(), clip({ ownSound: true }), clip()];
  const ducked = duckedBeats(beats, spans, pts);
  assert.deepEqual(ducked, [1]);
  const m = maskedPoints(pts, spans, ducked);
  near(dbAt(m, 1), 0, 'beat 1');
  near(dbAt(m, 3), -12, 'beat 2 ducked');
  near(dbAt(m, 3.999), -12, 'to the end of beat 2');
  near(dbAt(m, 4.5), 0, 'the ownSound beat');
  near(dbAt(m, 7), 0, 'beat 4');
});

/** envelopeExpr's ffmpeg expression as a JS function of t, to compare with dbAt. */
function exprFn(expr) {
  const js = expr.replace(/lte\(/g, 'LTE(').replace(/gte\(/g, 'GTE(').replace(/lt\(/g, 'LT(').replace(/clip\(/g, 'CLIP(').replace(/pow\(/g, 'Math.pow(');
  return new Function('t', `const GTE=(a,b)=>+(a>=b), LT=(a,b)=>+(a<b), LTE=(a,b)=>+(a<=b), CLIP=(x,a,b)=>Math.min(b,Math.max(a,x)); return ${js};`);
}

test('the preview expression gives the same level as dbAt at 20 sample times', () => {
  const pts = clipEnvelope([{ start: 2.5, end: 3.4 }, { start: 3.6, end: 5 }], 8, duck);
  const beats = [clip(), clip(), clip({ ownSound: true }), clip()];
  const m = maskedPoints(pts, spans, duckedBeats(beats, spans, pts));
  const args = voiceMixArgs({ joined: 'j.mov', voice: 'v.wav', pieces: [{ beat: 2, startFrame: 60, srcFrame: 0, durFrames: 60 }], fps: 30, previewStarts: [0, 2, 4, 6], timelineStarts: [0, 60, 120, 180], duckDb: -12, out: 'o.mp4', clipPoints: m });
  const fc = args[args.indexOf('-filter_complex') + 1];
  const expr = /^\[0:a\]volume=eval=frame:volume='([^']+)'\[art\]/.exec(fc)?.[1];
  assert.ok(expr, fc);
  assert.doesNotMatch(fc, /enable=/, 'no on/off switch');
  const f = exprFn(expr);
  for (let k = 0; k < 20; k++) {
    // off the beat edges: at an edge the level steps, and dbAt takes the beat before while ffmpeg takes the beat after
    const t = 0.07 + k * 0.39;
    near(20 * Math.log10(f(t)), dbAt(m, t), `at ${t.toFixed(2)} s`);
  }
});

test('voiceMixArgs leaves the clips untouched when the curve is flat, and keeps the old switch without a curve', () => {
  const base = { joined: 'j.mov', voice: 'v.wav', pieces: [{ beat: 1, startFrame: 0, srcFrame: 0, durFrames: 30 }], fps: 30, previewStarts: [0], timelineStarts: [0], duckDb: -12, out: 'o.mp4' };
  const flat = voiceMixArgs({ ...base, clipPoints: [{ t: 0, db: 0 }, { t: 1, db: 0 }] });
  assert.match(flat[flat.indexOf('-filter_complex') + 1], /^\[0:a\]anull\[art\]/);
  const old = voiceMixArgs(base);
  assert.match(old[old.indexOf('-filter_complex') + 1], /^\[0:a\]volume=-12dB:enable=/);
});

test('a beat with a gain and fades has its own level; the others stay at 0 dB right up to the join', () => {
  const beats = [clip(), clip({ ownSound: true, gain: -18, fadeIn: 0.5, fadeOut: 1 }), clip()];
  const curve = shapeCurve(beats, spans.slice(0, 3), duck);
  near(dbAt(curve, 1.999), 0, 'before the shaped beat');
  near(dbAt(curve, 2.75), -18, 'inside it');
  assert.ok(dbAt(curve, 2.1) < -30, 'the fade in');
  assert.ok(dbAt(curve, 3.95) < -50, 'the fade out');
  near(dbAt(curve, 4.01), 0, 'after it');
  assert.equal(shapeCurve([clip(), clip()], spans.slice(0, 2), duck), null, 'no beat sets one');
  assert.equal(shapedBeat(clip({ gain: -6, mute: true })), false);
  assert.equal(shapedBeat(clip({ gain: -6, meme: 'm' })), false);
  assert.equal(shapedBeat(clip({ gain: 0 })), false);
  assert.ok(shapePoints(clip({ gain: -60, fadeIn: 1 }), 2, duck).every((p) => p.db <= -60 + 1e-9), 'a fade never starts above the level');
});

test('a level under the voice comes on top of the duck', () => {
  const dip = clipEnvelope([{ start: 0.5, end: 1.5 }], 2, duck);
  const sum = addCurves(dip, shapePoints(clip({ gain: -6 }), 2, duck));
  near(dbAt(sum, 1), -18, 'the duck and the gain');
  near(dbAt(sum, 0), -6, 'the gain alone');
});

test('the preview mixes the beats own levels before the duck, with or without a voice', () => {
  const shape = shapeCurve([clip({ gain: -9 })], [{ start: 0, end: 2 }], duck);
  const g = (o) => { const a = voiceMixArgs({ joined: 'j', pieces: [], fps: 30, previewStarts: [0], timelineStarts: [0], duckDb: -12, out: 'o', ...o }); return a[a.indexOf('-filter_complex') + 1]; };
  assert.match(g({ shapePoints: shape }), /volume=eval=frame/);
  assert.ok(!/volume/.test(g({}).split('[art]')[0]));
});

test('an ownSound beat plays its own file over a silent render, unless muted or already a music cue', () => {
  const b = clip({ ownSound: true });
  assert.equal(playsOwnFile({ beats: [b] }, 0), true);
  assert.equal(playsOwnFile({ beats: [clip()] }, 0), false);
  assert.equal(playsOwnFile({ beats: [{ ...b, mute: true }] }, 0), false);
  assert.equal(playsOwnFile({ beats: [b], music: [{ src: 'A', from: 1 }] }, 0), false);
  assert.equal(playsOwnFile({ beats: [b], music: [{ src: 'B', from: 1 }] }, 0), true);
  assert.equal(playsOwnFile({ beats: [clip(), b], music: [{ src: 'A', from: 1 }] }, 1), true, 'a cue on another beat');
});

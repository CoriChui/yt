// The clip's own sound under the voice (W9): one envelope (the music's, at audio.duckDb), the beats it applies to, and
// the curve the preview plays.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dbAt } from '../../audio/lib/music-duck.mjs';
import { loadConfig } from '../../core/lib/project.mjs';
import { validate } from '../../core/lib/validate.mjs';
import { clipDuck, clipEnvelope, clipSoundOn, duckedBeats, maskedPoints, pointsIn } from '../lib/clip-sound.mjs';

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

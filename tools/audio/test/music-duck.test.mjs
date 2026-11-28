// The music envelope: one curve per cue from the voice's word times. Pure functions, no files.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { spawnSync } from 'node:child_process';

import { dbAt, envelopeExpr, envelopeVolume, mergeSpeech, musicEnvelope } from '../lib/music-duck.mjs';
import { speechIntervals } from '../lib/speech.mjs';

const duck = { depthDb: -10, attackSec: 0.15, releaseSec: 0.6, minPauseSec: 1, floorDb: -60 };
const cue = { startSec: 100, durSec: 20, gain: -8, fadeIn: 1, fadeOut: 2, underVoice: true };
// speech 5 to 9 and 12 to 13 inside the cue, as timeline seconds
const speech = [{ start: 105, end: 109 }, { start: 112, end: 113 }];
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

test('mergeSpeech: a 0.4 s gap is merged at minPauseSec 1, a 2 s gap is kept, the result is sorted', () => {
  assert.deepEqual(mergeSpeech([{ start: 10, end: 12 }, { start: 1, end: 2 }, { start: 2.4, end: 3 }], 1), [{ start: 1, end: 3 }, { start: 10, end: 12 }]);
  assert.deepEqual(mergeSpeech([{ start: 1, end: 2 }, { start: 4, end: 5 }], 1), [{ start: 1, end: 2 }, { start: 4, end: 5 }]);
  assert.deepEqual(mergeSpeech([], 1), []);
});

test('musicEnvelope with underVoice: down 10 dB under speech, back to gain in the pause, fades from the floor', () => {
  const p = musicEnvelope(cue, speech, duck);
  near(dbAt(p, 107), -18);
  near(dbAt(p, 110.5), -8);
  near(dbAt(p, 100.5), (-60 + -8) / 2);
  near(dbAt(p, 100), -60);
  near(dbAt(p, 120), -60);
  const rising = dbAt(p, 109.3);
  assert.ok(rising > -18 && rising < -8, `9.3 s into the cue should be rising, got ${rising}`);
  near(dbAt(p, 109.3), -18 + 10 * 0.5);
  // down ramp ends at the first word, up ramp starts at the last word's end
  near(dbAt(p, 105 - 0.15), -8);
  near(dbAt(p, 105), -18);
  near(dbAt(p, 109), -18);
  near(dbAt(p, 109.6), -8);
});

test('musicEnvelope without underVoice: silent under speech', () => {
  const p = musicEnvelope({ ...cue, underVoice: false }, speech, duck);
  near(dbAt(p, 107), -60);
  near(dbAt(p, 110.5), -8);
  near(dbAt(p, 112.5), -60);
});

test('musicEnvelope: a cue that starts inside speech starts down; no speech is fades only; points are sorted and inside the cue', () => {
  const inside = musicEnvelope({ ...cue, fadeIn: 0 }, [{ start: 95, end: 103 }], duck);
  near(dbAt(inside, 100), -18);
  near(dbAt(inside, 104), -8);
  const none = musicEnvelope(cue, [], duck);
  assert.deepEqual(none.map((x) => x.t), [100, 101, 118, 120]);
  assert.deepEqual(none.map((x) => x.db), [-60, -8, -8, -60]);
  for (const pts of [musicEnvelope(cue, speech, duck), inside, none, musicEnvelope(cue, [{ start: 50, end: 90 }, { start: 130, end: 140 }], duck)]) {
    assert.equal(pts[0].t, 100);
    assert.equal(pts[pts.length - 1].t, 120);
    for (let i = 1; i < pts.length; i++) assert.ok(pts[i].t >= pts[i - 1].t);
  }
});

test('musicEnvelope: a fade and a duck at once take the lower level at every point', () => {
  // speech 117 to 118.2 ends inside the fade-out (which starts at 118 and falls 26 dB a second); the up ramp climbs from -18
  // at 118.2 at 16.667 dB a second, and meets the fade at 118.3125 s, -16.125 dB
  const p = musicEnvelope({ ...cue, underVoice: true }, [{ start: 117, end: 118.2 }], duck);
  near(dbAt(p, 117.5), -18);
  near(dbAt(p, 118), -18, 1e-6); // the duck is lower than the fade, which has only just begun
  near(dbAt(p, 118.2), -18);
  near(dbAt(p, 118.3125), -16.125, 1e-6);
  assert.ok(p.some((x) => Math.abs(x.t - 118.3125) < 1e-6), 'the crossing is a point');
  near(dbAt(p, 118.5), -21); // after the crossing the fade is lower
  near(dbAt(p, 119), -34);
  for (let t = 100; t <= 120; t += 0.05) {
    const fade = Math.min(t < 101 ? -60 + 52 * (t - 100) : -8, t > 118 ? -8 - 26 * (t - 118) : -8);
    assert.ok(dbAt(p, t) <= fade + 1e-6, `at ${t}: ${dbAt(p, t)} should not be above the fade ${fade}`);
  }
  // merged pauses: with minPauseSec 3.5 the 3 s gap closes and the level stays down
  const merged = musicEnvelope(cue, speech, { ...duck, minPauseSec: 3.5 });
  near(dbAt(merged, 110.5), -18);
});

test('musicEnvelope: fades longer than the cue are scaled down in proportion, so the curve stays in order', () => {
  // 1 s cue, fadeIn 0.5 and fadeOut 1 (the defaults): scaled by 2/3 to 1/3 s in and 2/3 s out
  const p = musicEnvelope({ startSec: 10, durSec: 1, gain: -8, fadeIn: 0.5, fadeOut: 1, underVoice: false }, [], duck);
  assert.equal(p.length, 3);
  near(p[0].t, 10); near(p[0].db, -60);
  near(p[1].t, 10 + 1 / 3); near(p[1].db, -8);
  near(p[2].t, 11); near(p[2].db, -60);
  near(dbAt(p, 10.5), -21, 1e-4);
  for (let i = 1; i < p.length; i++) assert.ok(p[i].t >= p[i - 1].t);
});

test('dbAt: linear in dB between points, the end values outside', () => {
  const pts = [{ t: 0, db: -60 }, { t: 2, db: -20 }];
  near(dbAt(pts, 1), -40);
  near(dbAt(pts, -5), -60);
  near(dbAt(pts, 9), -20);
});

// A tiny evaluator: the expression uses only ffmpeg's gte(), lt(), lte(), between(), clip(), +, *, - and pow(), so JS can
// run it as it is.
const evalExpr = (expr, t) =>
  new Function('t', 'between', 'pow', 'clip', 'gte', 'lt', 'lte', `return ${expr};`)(
    t,
    (x, a, b) => (x >= a && x <= b ? 1 : 0),
    Math.pow,
    (x, a, b) => Math.min(b, Math.max(a, x)),
    (x, a) => (x >= a ? 1 : 0),
    (x, a) => (x < a ? 1 : 0),
    (x, a) => (x <= a ? 1 : 0),
  );

test('envelopeExpr: a flat sum of gte()*lt() segments that matches dbAt at 50 times', () => {
  const pts = musicEnvelope(cue, speech, duck);
  const expr = envelopeExpr(pts, 100);
  assert.ok(!/if\(/.test(expr), 'no nested if');
  for (let k = 0; k < 50; k++) {
    const rel = 0.137 + k * 0.397; // seconds from the cue start, off the breakpoints
    near(evalExpr(expr, rel), 10 ** (dbAt(pts, 100 + rel) / 20), 1e-4);
  }
});

test('envelopeExpr: finite at every time, even far from a steep ramp (a segment off its range must be exactly 0, never 0 * infinity)', () => {
  const pts = musicEnvelope({ startSec: 0, durSec: 41, gain: -6, fadeIn: 0, fadeOut: 0, underVoice: false }, [{ start: 37.6, end: 38.7 }], duck);
  const expr = envelopeExpr(pts, 0);
  for (const t of [0, 1, 10, 20.5, 30, 37.4, 37.55, 38, 39, 41]) assert.ok(Number.isFinite(evalExpr(expr, t)), `finite at ${t}`);
  near(evalExpr(expr, 5), 10 ** (-6 / 20), 1e-6);
});

test('envelopeExpr: at and around every segment boundary the gain is the envelope, never a 0 dropout', () => {
  const pts = musicEnvelope(cue, speech, duck);
  const expr = envelopeExpr(pts, 100);
  assert.ok(pts.length > 3);
  for (const p of pts) {
    const rel = Math.round((p.t - 100) * 1e6) / 1e6;
    for (const d of [-1e-6, -5e-7, -1e-7, 0, 1e-7, 5e-7, 1e-6]) {
      const t = rel + d;
      if (t < 0 || t > 20) continue;
      const want = 10 ** (dbAt(pts, 100 + t) / 20);
      const got = evalExpr(expr, t);
      assert.ok(got > 0, `gain 0 at ${t}`);
      near(got, want, 1e-4);
    }
  }
});

test('speechIntervals: each heard word inside a piece moves with the piece; words outside any piece are dropped', () => {
  const pieces = [
    { from: 1, to: 3, toTimeline: (s) => s + 10 },
    { from: 5, to: 6, toTimeline: (s) => s + 20 },
  ];
  const words = [
    { word: 'a', start: 0.2, end: 0.5 }, // before the first piece
    { word: 'b', start: 1.1, end: 1.6 },
    { word: 'c', start: 2.0, end: 2.9 },
    { word: 'd', start: 3.5, end: 4.0 }, // between pieces
    { word: 'e', start: 5.1, end: 5.5 },
  ];
  const got = speechIntervals({ pieces, words });
  assert.equal(got.length, 3);
  near(got[0].start, 11.1); near(got[0].end, 11.6);
  near(got[1].start, 12); near(got[1].end, 12.9);
  near(got[2].start, 25.1); near(got[2].end, 25.5);
});

// owner 2026-11-23: the gta6 cut's music curve had 119 segments in one expression and ffmpeg 8.1 refused it
// ("Cannot allocate memory"); it reads about 90. A long curve is split into several volume filters in a chain.
const manyPts = () => {
  const talk = [];
  for (let s = 2; s < 290; s += 2.4) talk.push({ start: s, end: s + 1.1 });
  return musicEnvelope({ startSec: 0, durSec: 300, gain: -8, fadeIn: 1, fadeOut: 2, underVoice: true }, talk, { ...duck, minPauseSec: 0.5 });
};
const volumes = (chain) => [...chain.matchAll(/volume=eval=frame:volume='([^']*)'/g)].map((m) => m[1]);

test('envelopeVolume: a short curve is one volume filter with envelopeExpr', () => {
  const pts = musicEnvelope(cue, speech, duck);
  assert.equal(envelopeVolume(pts, 100), `volume=eval=frame:volume='${envelopeExpr(pts, 100)}'`);
});

test('envelopeVolume: a long curve is a chain of filters, each at most 60 segments, whose product is the envelope', () => {
  const pts = manyPts();
  assert.ok(pts.length > 200, `${pts.length} points`);
  const exprs = volumes(envelopeVolume(pts, 0));
  assert.ok(exprs.length > 1);
  for (const e of exprs) assert.ok((e.match(/\*pow\(10/g) ?? []).length <= 60, 'at most 60 segments');
  for (let k = 0; k < 400; k++) {
    const t = 0.0137 + k * 0.7493;
    if (t > 300) break;
    near(exprs.reduce((g, e) => g * evalExpr(e, t), 1), 10 ** (dbAt(pts, t) / 20), 1e-4);
  }
  for (const p of pts) near(exprs.reduce((g, e) => g * evalExpr(e, p.t), 1), 10 ** (dbAt(pts, p.t) / 20), 1e-4);
});

test('envelopeVolume: ffmpeg runs the long chain', () => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=d=1', '-af', envelopeVolume(manyPts(), 0), '-f', 'null', '-'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

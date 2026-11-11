// frame-height and backdrop-mismatch: every shot uses the frame height, and every shot sits on the one backdrop.
// Pure functions of made-up frames; the rules are registered in qa.mjs by the lead.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { backdropOf } from '../../motion/src/backdrop.mjs';
import { backdropModel, checkHeights, contentBox, heightVerdict, unionBox } from '../lib/qa-height.mjs';
import { beatEdge, checkBackdropEdges, commonColour, cornerColours } from '../lib/qa-backdrop.mjs';
import { DEFAULT_MOTION, DEFAULT_QA } from '../lib/qa-config.mjs';
import { checkCamera, cameraProblem, driftAllowance, declaresCamera } from '../lib/qa-camera.mjs';

const W = 96;
const H = 54;
const B = backdropOf();
const frame = (paint) => {
  const model = backdropModel(W, H, B);
  const out = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H * 3; i++) out[i] = Math.round(model[i]);
  paint?.(out);
  return out;
};
const box = (out, x0, y0, x1, y1, rgb) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgb.forEach((v, j) => { out[(y * W + x) * 3 + j] = v; });
};

test('config has the keys for both rules', () => {
  assert.equal(DEFAULT_QA.height.minShare, 0.85);
  assert.ok(DEFAULT_QA.backdrop.tolerance > 0);
});

test('an empty backdrop frame has no content, a window on it has a box', () => {
  assert.equal(contentBox(frame(), W, H, { model: backdropModel(W, H, B) }), null);
  const f = frame((o) => box(o, 10, 4, 86, 50, [200, 60, 60]));
  const c = contentBox(f, W, H, { model: backdropModel(W, H, B) });
  assert.ok(Math.abs(c.h - 46 / 54) < 0.03 && Math.abs(c.w - 76 / 96) < 0.03);
  assert.equal(c.full, false);
});

test('frame-height: a half height shot is flagged, a 92 percent one passes, and a full bleed picture passes', () => {
  const m = backdropModel(W, H, B);
  const half = contentBox(frame((o) => box(o, 20, 14, 76, 40, [200, 60, 60])), W, H, { model: m });
  const tall = contentBox(frame((o) => box(o, 10, 2, 86, 52, [200, 60, 60])), W, H, { model: m });
  const bleed = contentBox(frame((o) => box(o, 0, 0, W, H, [200, 60, 60])), W, H, { model: m });
  assert.equal(heightVerdict([half]).pass, false);
  assert.equal(heightVerdict([tall]).pass, true);
  assert.equal(heightVerdict([bleed]).pass, true);
  assert.equal(heightVerdict([half, tall]).pass, true, 'the fullest frame of the beat counts: a scene builds up');
  const u = unionBox([half, tall]);
  assert.ok(u.h + 1e-9 >= tall.h);
  const flags = checkHeights([{ n: 3, ...heightVerdict([half]) }, { n: 4, ...heightVerdict([tall]) }]);
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity]), [[3, 'frame-height', 'warn']]);
  assert.match(flags[0].evidence, /spans \d+% of the frame height \(at least 85%/);
});

test('backdrop-mismatch: the corner colours of a frame on the backdrop are the edge colour', () => {
  const c = cornerColours(frame(), W, H);
  assert.equal(c.length, 4);
  for (const col of c) col.forEach((v, j) => assert.ok(Math.abs(v - B.edgeRgb[j]) <= 2));
});

test('backdrop-mismatch: the most common edge colour is the video\'s backdrop, and a beat on another colour is flagged', () => {
  const on = (b) => beatEdge([frame(), frame()].map((f) => f), W, H, b);
  const other = beatEdge([(() => { const o = new Uint8Array(W * H * 3); for (let i = 0; i < o.length; i += 3) { o[i] = 13; o[i + 1] = 15; o[i + 2] = 27; } return o; })()], W, H);
  const rows = [1, 2, 3, 4].map((n) => ({ beat: n, ...on() })).concat([{ beat: 5, ...other }]);
  commonColour(rows.filter((r) => r.colour).map((r) => r.colour), 6).forEach((v, j) => assert.ok(Math.abs(v - B.edgeRgb[j]) <= 1));
  const flags = checkBackdropEdges(rows);
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity]), [[5, 'backdrop-mismatch', 'warn']]);
  assert.match(flags[0].evidence, /edge colour/);
});

test('backdrop-mismatch: a full bleed footage beat is skipped, and a video of one or two beats has nothing to compare', () => {
  const footage = beatEdge([(() => { const o = frame(); box(o, 0, 0, 4, 4, [250, 250, 250]); box(o, W - 4, 0, W, 4, [10, 90, 10]); box(o, 0, H - 4, 4, H, [200, 30, 30]); return o; })()], W, H);
  assert.equal(footage.full, true);
  const base = [1, 2, 3].map((n) => ({ beat: n, ...beatEdge([frame()], W, H) }));
  assert.deepEqual(checkBackdropEdges([...base, { beat: 4, ...footage }]), []);
  assert.deepEqual(checkBackdropEdges([base[0], { beat: 2, colour: [200, 0, 0], full: false }]), []);
});

test('camera-move: the kit drift is allowed up to the config rate, and more than that is still a camera move', () => {
  const cfg = DEFAULT_QA.camera;
  const m = { scale: 1.034, dx: 0, dy: 0, gain: 0.1, base: 5 };
  assert.match(cameraProblem(m, 0.65, cfg), /camera move/);
  const allow = driftAllowance({ rate: 0.005 }, 8, 0.65);
  assert.ok(Math.abs(allow - 0.026) < 1e-9);
  assert.equal(cameraProblem(m, 0.65, cfg, allow), null);
  assert.match(cameraProblem({ ...m, scale: 1.06 }, 0.65, cfg, allow), /camera move/);
  assert.deepEqual(checkCamera([{ beat: 2, move: m, span: 0.65, sec: 8 }], cfg, { rate: 0.005 }), []);
  assert.equal(checkCamera([{ beat: 2, move: m, span: 0.65 }], cfg, { rate: 0.005 }).length, 1, 'no length given: no allowance');
});

test('camera-move: a still hold passes with the default config, and the default allowance is zero', () => {
  const still = { scale: 1.001, dx: 0, dy: 0, gain: 0.1, base: 5 };
  assert.deepEqual(checkCamera([{ beat: 1, move: still, span: 0.65, sec: 8 }]), []);
  assert.equal(driftAllowance({ rate: DEFAULT_MOTION.drift }, 8, 0.65), 0);
  assert.equal(DEFAULT_MOTION.drift, 0);
  assert.equal(DEFAULT_MOTION.peakDrift, 0);
});

test('camera-move: a shot that declares a camera transition (with its cause) may move, any other shot may not', () => {
  assert.equal(declaresCamera({ transition: { type: 'camera', cause: 'the focus moves from the file to the test' } }), true);
  assert.equal(declaresCamera({ transition: 'camera' }), false, 'no cause, no allowance');
  assert.equal(declaresCamera({ transition: { type: 'iris', cause: 'x' } }), false);
  assert.equal(declaresCamera({}), false);
  assert.equal(declaresCamera(undefined), false);
});

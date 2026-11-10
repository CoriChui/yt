// camera-move and caption-overlap on designed beats: the picture holds still, and content text stays out of the caption zone.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cameraProblem, checkCamera, checkCaptionZone, fitMove, linesInCaptionZone } from '../lib/qa-camera.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { gate, only, project, skip, writePreview } from './qa-rules-helpers.mjs';

const W = 240;
const H = 135;
/** A textured gray frame: sums of a few sines, so every region differs. */
const texture = () => {
  const g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = 128 + 60 * Math.sin(x / 7 + y / 11) + 40 * Math.sin(x / 3.1 - y / 5.3);
  return g;
};
/** The frame seen scaled by s about its centre (a camera push-in). */
const scaled = (g, s) => {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = (x - W / 2) / s + W / 2;
    const sy = (y - H / 2) / s + H / 2;
    const x0 = Math.min(W - 2, Math.max(0, Math.floor(sx)));
    const y0 = Math.min(H - 2, Math.max(0, Math.floor(sy)));
    const fx = sx - x0;
    const fy = sy - y0;
    out[y * W + x] = (g[y0 * W + x0] * (1 - fx) + g[y0 * W + x0 + 1] * fx) * (1 - fy) + (g[(y0 + 1) * W + x0] * (1 - fx) + g[(y0 + 1) * W + x0 + 1] * fx) * fy;
  }
  return out;
};
const cfg = { maxMove: 0.015, minDiff: 0.6, maxGain: 0.75 };

test('a picture that is scaled between two frames is a camera move; one that stays put is not', () => {
  const a = texture();
  assert.equal(cameraProblem(fitMove(a, a), 0.65, cfg), null);
  const push = fitMove(a, scaled(a, 1.04));
  assert.ok(Math.abs(push.scale - 1.04) < 0.015, `scale ${push.scale}`);
  assert.match(cameraProblem(push, 0.65, cfg), /scales by .*% over the beat .*a camera move/);
});

test('a shift of the whole picture is a camera move too, and a change that no move explains is not', () => {
  const a = texture();
  const shifted = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) shifted[y * W + x] = a[y * W + Math.max(0, x - 8)];
  assert.match(cameraProblem(fitMove(a, shifted), 0.65, cfg), /moves by .*% of the frame/);
  const other = new Uint8Array(W * H);
  for (let i = 0; i < other.length; i++) other[i] = (i * 7919) % 251;
  assert.equal(cameraProblem(fitMove(a, other), 0.65, cfg), null);
});

test('checkCamera gives one warning per beat that moves', () => {
  const a = texture();
  const flags = checkCamera([{ beat: 3, move: fitMove(a, scaled(a, 1.05)), span: 0.65 }, { beat: 4, move: fitMove(a, a), span: 0.65 }], cfg);
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity]), [[3, 'camera-move', 'warn']]);
});

test('lines in the caption zone: below the line, long enough to be text, not in the label strip', () => {
  const th = { top: 0.78, minChars: 3 };
  const lines = [
    { text: 'Heading', box: [0.1, 0.1, 0.3, 0.06] },
    { text: 'low line', box: [0.1, 0.8, 0.3, 0.05] },
    { text: 'edge', box: [0.1, 0.74, 0.3, 0.06] },
    { text: 'ab', box: [0.1, 0.85, 0.1, 0.05] },
    { text: 'strip label', box: [0.1, 0.95, 0.3, 0.04] },
  ];
  assert.deepEqual(linesInCaptionZone(lines, th, 0.93).map((l) => l.text), ['low line', 'edge']);
});

test('checkCaptionZone says it once per beat, with the time and the line', () => {
  const rows = [{ beat: 2, at: 1.5, lines: [{ text: 'a line of content' }] }, { beat: 2, at: 2.5, lines: [{ text: 'again' }] }];
  const flags = checkCaptionZone(rows, { top: 0.78 });
  assert.equal(flags.length, 1);
  assert.deepEqual([flags[0].beat, flags[0].rule, flags[0].severity, flags[0].t], [2, 'caption-overlap', 'warn', 1.5]);
  assert.match(flags[0].evidence, /a line of content.*below 78% of the frame/);
});

test('the rule names are known to the waiver check', () => {
  for (const r of ['camera-move', 'caption-overlap']) assert.ok(RULES.includes(r), r);
});

const graphicBeats = () => [
  { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 },
  { scene: 'S2', label: 'Card', src: 'G', in: 0, dur: 3, type: 'graphic', evidence: 'render' },
];

test('a designed beat whose picture pushes in is flagged camera-move (warning); a still one and a peak beat are not', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: graphicBeats() });
  writePreview(p, "zoompan=z='1+0.0012*on':d=1:s=640x360:fps=30");
  const r = await gate(p);
  const hit = only(r, 'camera-move');
  assert.deepEqual(hit.map((f) => [f.beat, f.severity]), [[2, 'warn']]);
  assert.equal(r.ok, true);
  // the same picture standing still
  writePreview(p, 'null');
  assert.deepEqual(only(await gate(p), 'camera-move'), []);
  // a story peak may push in
  writePreview(p, "zoompan=z='1+0.0012*on':d=1:s=640x360:fps=30");
  p.raw.beats[1].peak = 'reveal';
  p.write(p.raw);
  assert.deepEqual(only(await gate(p), 'camera-move'), []);
  // a waiver by rule
  delete p.raw.beats[1].peak;
  p.raw.beats[1].qa = { allow: ['camera-move'], why: 'a slow push is the idea' };
  p.write(p.raw);
  const w = await gate(p);
  assert.deepEqual(only(w, 'camera-move'), []);
  assert.ok(w.waived.some((f) => f.rule === 'camera-move'));
});

test('content text in the lowest part of a designed beat is flagged caption-overlap (warning); footage beats are not checked', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: graphicBeats() });
  writePreview(p);
  const low = await gate(p, {}, 'SOME CONTENT TEXT', '0.1,0.82,0.5,0.06');
  assert.deepEqual(only(low, 'caption-overlap').map((f) => [f.beat, f.severity]), [[2, 'warn']]);
  assert.ok(only(low, 'caption-overlap')[0].t >= 3, 'placed inside beat 2 on the preview');
  const high = await gate(p, {}, 'SOME CONTENT TEXT', '0.1,0.3,0.5,0.06');
  assert.deepEqual(only(high, 'caption-overlap'), []);
});

test('a --changed run keeps a designed beat flag it did not look at', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: graphicBeats() });
  writePreview(p);
  await gate(p, { gate: false }, 'SOME CONTENT TEXT', '0.1,0.82,0.5,0.06');
  const idle = await gate(p, { gate: false, changed: true }, 'SOME CONTENT TEXT', '0.1,0.82,0.5,0.06');
  assert.match(idle.meta.mode, /changed: 0 of 2 beats/);
  assert.equal(only(idle, 'caption-overlap').length, 1);
});

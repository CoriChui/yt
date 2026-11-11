// edge-text and empty-start on designed beats, read from frames of the preview.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkEdgeRows, checkEmptyEnd, checkEmptyStart, contentShare, edgeInk } from '../lib/qa-designed.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { gate, only, project, skip, writeCardPreview } from './qa-rules-helpers.mjs';

const W = 48;
const H = 27;
/** A flat frame of one gray level, with boxes of another drawn on it: [x, y, w, h, level]. */
const frame = (bg, ...boxes) => {
  const f = new Uint8Array(W * H * 3).fill(bg);
  for (const [x0, y0, w, h, v] of boxes) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) f.fill(v, (y * W + x) * 3, (y * W + x) * 3 + 3);
  return f;
};
const th = { band: 3, contrast: 90, limit: 0.03, at: [0.15, 0.5, 0.9] };

test('ink on the top, left and right edges is measured against the edge colour, so a light card works as well as a dark one', () => {
  assert.deepEqual(edgeInk(frame(30), W, H, th), { top: 0, left: 0, right: 0 });
  assert.deepEqual(edgeInk(frame(230), W, H, th), { top: 0, left: 0, right: 0 });
  const cut = edgeInk(frame(30, [10, 0, 20, 3, 240]), W, H, th);
  assert.ok(cut.top > 0.3 && cut.left === 0 && cut.right === 0, JSON.stringify(cut));
  const lightCut = edgeInk(frame(230, [0, 5, 3, 10, 20]), W, H, th);
  assert.ok(lightCut.left > 0.3, JSON.stringify(lightCut));
  // content well inside the frame is not an edge problem
  assert.deepEqual(edgeInk(frame(30, [10, 10, 20, 5, 240]), W, H, th), { top: 0, left: 0, right: 0 });
});

test('checkEdgeRows warns once per beat, with the time and the sides', () => {
  const rows = [
    { beat: 2, samples: [{ at: 3.5, top: 0, left: 0, right: 0 }, { at: 4.5, top: 0.4, left: 0, right: 0.1 }] },
    { beat: 3, samples: [{ at: 6, top: 0.01, left: 0, right: 0 }] },
  ];
  const flags = checkEdgeRows(rows, th);
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity, f.t]), [[2, 'edge-text', 'warn', 4.5]]);
  assert.match(flags[0].evidence, /touches the picture's edge at 4\.5 s \(40% of the top edge, 0% left, 10% right\)/);
});

test('content share: how much of the frame differs from its own edge colour', () => {
  const e = { contrast: 40, minShare: 0.005 };
  assert.equal(contentShare(frame(30), W, H, e), 0);
  assert.ok(contentShare(frame(30, [10, 10, 20, 5, 240]), W, H, e) > 0.07);
  assert.ok(contentShare(frame(230, [10, 10, 20, 5, 20]), W, H, e) > 0.07);
});

test('a designed beat is flagged empty-start only when every early sample is empty', () => {
  const e = { at: [0.1, 0.2, 0.3, 0.4], minShare: 0.005 };
  assert.deepEqual(checkEmptyStart([{ beat: 2, shares: [0, 0, 0, 0] }], e).map((f) => [f.beat, f.rule, f.severity]), [[2, 'empty-start', 'warn']]);
  assert.deepEqual(checkEmptyStart([{ beat: 2, shares: [0, 0, 0.2, 0.3] }], e), []);
  assert.deepEqual(checkEmptyStart([{ beat: 2, shares: [0, 0] }], e), [], 'too few frames read to say');
  assert.match(checkEmptyStart([{ beat: 2, shares: [0, 0, 0, 0] }], e)[0].evidence, /first 0\.4 s/);
});

test('a designed beat is flagged empty-end only when the last samples are empty for longer than the limit', () => {
  const e = { maxSec: 0.5, step: 0.1, minShare: 0.005 };
  // shares run from the last moment backwards, one per step
  assert.deepEqual(checkEmptyEnd([{ beat: 2, shares: [0, 0, 0, 0, 0, 0, 0.3, 0.3] }], e).map((f) => [f.beat, f.rule, f.severity]), [[2, 'empty-end', 'warn']]);
  assert.match(checkEmptyEnd([{ beat: 2, shares: [0, 0, 0, 0, 0, 0, 0.3, 0.3] }], e)[0].evidence, /last 0\.6 s/);
  assert.deepEqual(checkEmptyEnd([{ beat: 2, shares: [0, 0, 0, 0, 0, 0.3, 0.3] }], e), [], 'a tail of exactly the limit is fine');
  assert.deepEqual(checkEmptyEnd([{ beat: 2, shares: [0.2, 0, 0, 0, 0, 0, 0] }], e), [], 'content at the very end');
  assert.deepEqual(checkEmptyEnd([{ beat: 2, shares: [0, 0] }], e), [], 'too few frames read to say');
});

test('the rule names are known to the waiver check', () => {
  for (const r of ['edge-text', 'empty-start', 'empty-end']) assert.ok(RULES.includes(r), r);
});

const beatsList = () => [
  { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 },
  { scene: 'S2', label: 'Card', src: 'G', in: 0, dur: 3, type: 'graphic', evidence: 'render' },
];

test('a designed beat whose text runs into the top edge is flagged edge-text (warning); text inside the frame is not', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: beatsList() });
  writeCardPreview(p, "drawbox=x=100:y=0:w=120:h=8:color=white:t=fill");
  const r = await gate(p);
  assert.deepEqual(only(r, 'edge-text').map((f) => [f.beat, f.severity]), [[2, 'warn']]);
  assert.equal(r.ok, true);
  writeCardPreview(p, "drawbox=x=100:y=80:w=120:h=20:color=white:t=fill");
  assert.deepEqual(only(await gate(p), 'edge-text'), []);
  // the same edge in a footage beat is the footage's own business
  writeCardPreview(p, "drawbox=x=100:y=0:w=120:h=8:color=white:t=fill");
  p.raw.beats[1].type = 'footage';
  p.write(p.raw);
  assert.deepEqual(only(await gate(p), 'edge-text'), []);
});

test('a designed beat with nothing on it for its first 0.4 s is flagged empty-start (warning); one that starts at once is not', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: beatsList() });
  writeCardPreview(p, "drawbox=x=40:y=60:w=240:h=60:color=white:t=fill:enable='gte(t,3.6)'");
  const r = await gate(p);
  assert.deepEqual(only(r, 'empty-start').map((f) => [f.beat, f.severity]), [[2, 'warn']]);
  writeCardPreview(p, "drawbox=x=40:y=60:w=240:h=60:color=white:t=fill:enable='gte(t,3.05)'");
  assert.deepEqual(only(await gate(p), 'empty-start'), []);
  writeCardPreview(p, "drawbox=x=40:y=60:w=240:h=60:color=white:t=fill:enable='gte(t,3.6)'");
  p.raw.beats[1].qa = { allow: ['empty-start'], why: 'it fades in from the dark on purpose' };
  p.write(p.raw);
  assert.deepEqual(only(await gate(p), 'empty-start'), []);
});

test('a designed beat whose content has left before its end is flagged empty-end (warning); one that holds to the end is not', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: beatsList() });
  writeCardPreview(p, "drawbox=x=40:y=60:w=240:h=60:color=white:t=fill:enable='between(t,3.05,4.6)'");
  const r = await gate(p);
  assert.deepEqual(only(r, 'empty-end').map((f) => [f.beat, f.severity]), [[2, 'warn']]);
  writeCardPreview(p, "drawbox=x=40:y=60:w=240:h=60:color=white:t=fill:enable='gte(t,3.05)'");
  assert.deepEqual(only(await gate(p), 'empty-end'), []);
  writeCardPreview(p, "drawbox=x=40:y=60:w=240:h=60:color=white:t=fill:enable='between(t,3.05,4.6)'");
  p.raw.beats[1].qa = { allow: ['empty-end'], why: 'it leaves on purpose' };
  p.write(p.raw);
  assert.deepEqual(only(await gate(p), 'empty-end'), []);
});

test('a --changed run keeps these flags for a beat it did not look at', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: beatsList() });
  writeCardPreview(p, "drawbox=x=100:y=0:w=120:h=8:color=white:t=fill");
  await gate(p, { gate: false });
  const idle = await gate(p, { gate: false, changed: true });
  assert.match(idle.meta.mode, /changed: 0 of 2 beats/);
  assert.equal(only(idle, 'edge-text').length, 1);
});

// underline-offset: the highlight underline of a footage beat sits within one row of its phrase on the frames where the phrase is on screen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { focusDir, focusFile } from '../focus.mjs';
import { checkUnderlineRows, hexRgb, phraseLine, underlineBelow } from '../lib/qa-underline.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { layout } from '../qa.mjs';
import { gate, only, project, skip, writeCardPreview } from './qa-rules-helpers.mjs';

const W = 96;
const H = 54;
const amber = [242, 179, 61];
const th = { tol: 60, minShare: 0.04, minPx: 6, maxRows: 1, settle: 0.15, w: 960, h: 540 };
/** A dark frame with a bar of `rgb` at rows y0..y1 across x0..x1. */
const frame = (rgb, y0, y1, x0 = 10, x1 = 60) => {
  const f = new Uint8Array(W * H * 3).fill(30);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) f.set(rgb, (y * W + x) * 3);
  return f;
};
// a line of text from x 10 to 60, y 20 to 26 (box in 0..1)
const box = [10 / W, 20 / H, 50 / W, 6 / H];

test('hexRgb reads a colour of the theme', () => {
  assert.deepEqual(hexRgb('#f2b33d'), [242, 179, 61]);
  assert.deepEqual(hexRgb('f87171'), [248, 113, 113]);
});

test('an underline right under the line is found with a small offset; one two rows down is far off; none is not found', () => {
  const near = underlineBelow(frame(amber, 27, 29), W, H, box, amber, th);
  assert.equal(near.found, true);
  assert.ok(Math.abs(near.offsetRows) <= 1, JSON.stringify(near));
  const far = underlineBelow(frame(amber, 35, 37), W, H, box, amber, th);
  assert.equal(far.found, true);
  assert.ok(far.offsetRows > 1, JSON.stringify(far));
  assert.equal(underlineBelow(frame([30, 30, 30], 27, 29), W, H, box, amber, th).found, false);
  // another colour is not the underline
  assert.equal(underlineBelow(frame([79, 210, 122], 27, 29), W, H, box, amber, th).found, false);
});

test('the phrase line is the line that holds the first words of the target, never the label strip', () => {
  const lines = [{ text: 'ERROR: build failed', box: [0.1, 0.2, 0.5, 0.05] }, { text: 'build failed here', box: [0.1, 0.96, 0.5, 0.03] }];
  assert.equal(phraseLine(lines, 'build failed', 0.93).box[1], 0.2);
  assert.equal(phraseLine(lines, 'build failed with more words after', 0.93).box[1], 0.2, 'a wrapped phrase: its first words');
  assert.equal(phraseLine(lines, 'nothing like it', 0.93), null);
});

test('one warning per beat, at the first frame where the underline is missing or off', () => {
  const rows = [
    { beat: 1, at: 1.5, found: true, offsetRows: 0.2 },
    { beat: 1, at: 2, found: true, offsetRows: 2.1 },
    { beat: 1, at: 2.5, found: false, offsetRows: null },
    { beat: 2, at: 4, found: true, offsetRows: -0.5 },
  ];
  const flags = checkUnderlineRows(rows, th);
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity, f.t]), [[1, 'underline-offset', 'warn', 2]]);
  assert.match(flags[0].evidence, /2\.1 rows from its phrase: it must sit within one row/);
  assert.match(checkUnderlineRows([{ beat: 3, at: 1, found: false, offsetRows: null }], th)[0].evidence, /no underline within a row of its phrase at 1 s/);
});

test('underline-offset is a known rule name', () => assert.ok(RULES.includes('underline-offset')));

/** A footage beat with a highlight (kind "point" on the target the stand-in OCR reads), its plan in the focus folder, a preview with a bar. */
async function highlighted(barRows) {
  const beats = [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, fx: { target: 'TIMER 10', kind: 'point' }, verify: 'TIMER 10' },
    { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3 },
  ];
  const p = project({ beats });
  const ctx = p.ctx();
  const lay = layout({ raw: ctx.raw, config: ctx.config });
  const dir = focusDir(ctx.config);
  fs.mkdirSync(dir, { recursive: true });
  const name = path.basename(focusFile(dir, lay.beats[0].b), '.mp4');
  fs.writeFileSync(path.join(dir, 'shots-all.json'), JSON.stringify({ shots: [{ name, props: { kind: 'point', kindAt: 0.3, seconds: 3, samples: [{ t: 0, seen: true, target: { x: 400, y: 200, w: 800, h: 80 } }, { t: 1, seen: true, target: { x: 400, y: 200, w: 800, h: 80 } }] } }] }));
  writeCardPreview(p, barRows ? `drawbox=x=32:y=${barRows}:w=160:h=4:color=0xf2b33d:t=fill:enable='between(t,0,3)'` : 'null');
  return p;
}

test('the gate finds a highlight underline under its phrase fine, and warns when it is far off or missing', { skip, timeout: 180000 }, async () => {
  // the stand-in OCR reads "TIMER 10" in a box whose bottom is at 15% of the frame (27 px of 180)
  const ok = await highlighted(29);
  assert.deepEqual(only(await gate(ok), 'underline-offset'), []);
  const far = await highlighted(40);
  const r = await gate(far);
  assert.deepEqual(only(r, 'underline-offset').map((f) => [f.beat, f.severity]), [[1, 'warn']]);
  assert.equal(r.ok, true);
  const none = await highlighted(0);
  assert.equal(only(await gate(none), 'underline-offset').length, 1);
  // a waiver
  none.raw.beats[0].qa = { allow: ['underline'], why: 'the mark is drawn by the recording itself' };
  none.write(none.raw);
  assert.deepEqual(only(await gate(none), 'underline-offset'), []);
});

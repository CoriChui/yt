import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

import { camera, fitRect, grow, readFx, targetBox, toFrame } from '../lib/focus.mjs';
import { loadConfig } from '../../core/lib/project.mjs';

const blurWords = loadConfig(null).config.privacy.blurWords;

const lines = [
  { text: 'Config read: port at 8094. Next I am rewriting the', box: [0.01, 0.34, 0.48, 0.02] },
  { text: 'parser and retry code with care.', box: [0.02, 0.37, 0.2, 0.02] },
  { text: 'Judge: PASS, 6 of 6 recordings match', box: [0.55, 0.6, 0.3, 0.02] },
];

test('readFx defaults the target to the first verify text and checks kinds', () => {
  const fx = readFx({ zoom: true }, ['6 of 6', 'x']);
  assert.deepEqual(fx.targets, ['6 of 6']);
  // label chips are not drawn any more (AGENTS.md: no on-screen label chips)
  assert.throws(() => readFx({ chips: [['OWNER', 'owner']] }), /no on-screen label chips/);
  assert.throws(() => readFx({ zoom: true }), /target/);
  assert.throws(() => readFx({ isolate: 'blue', target: 'x' }), /isolate/);
  assert.equal(readFx({ isolate: 'fail', target: 'x', lit: true }).lit, true);
  assert.equal(readFx({ isolate: 'fail', target: 'x' }).lit, false);
  assert.throws(() => readFx({ zoom: true, target: 'x', lit: true }), /lit needs isolate/);
});

test('targetBox finds a line, and a target that wraps onto the next line', () => {
  const one = targetBox(lines, '6 OF 6');
  // narrowed to the characters of "6 of 6" inside the line (monospaced)
  const line = lines[2].text;
  const i = line.toLowerCase().indexOf('6 of 6');
  [0.55 + (0.3 * i) / line.length, 0.6, (0.3 * 6) / line.length, 0.02].forEach((v, k) => assert.ok(Math.abs(one[k] - v) < 1e-9));
  const wrapped = targetBox(lines, 'rewriting the parser');
  assert.ok(wrapped);
  assert.ok(Math.abs(wrapped[1] - 0.34) < 1e-9 && Math.abs(wrapped[1] + wrapped[3] - 0.39) < 1e-9);
  assert.equal(targetBox(lines, 'not on screen'), null);
});

test('grow stays inside the picture', () => {
  assert.deepEqual(grow([0, 0.5, 0.2, 0.1], 0.05), [0, 0.45, 0.25, 0.2]);
});

test('camera centers a small target and never uncovers an edge', () => {
  const fit = fitRect(4112, 2308, 3840, 2160);
  const mid = camera(toFrame([0.45, 0.48, 0.1, 0.02], fit), fit, 3840, 2160);
  assert.equal(mid.s, 2.4);
  // the target's center lands on the frame's center
  const r = toFrame([0.45, 0.48, 0.1, 0.02], fit);
  assert.ok(Math.abs((r.x + r.w / 2) * mid.s + mid.tx - 1920) < 1e-6);
  // a target in the corner: the picture's top left stays at the frame's top left
  const corner = camera(toFrame([0.0, 0.0, 0.1, 0.02], fit), fit, 3840, 2160);
  assert.ok(fit.x * corner.s + corner.tx <= 1e-6);
  assert.ok(fit.y * corner.s + corner.ty <= 1e-6);
  assert.ok((fit.x + fit.w) * corner.s + corner.tx >= 3840 - 1e-6);
});

test('camera keeps a narrow picture centered across', () => {
  const fit = fitRect(2012, 1968, 3840, 2160);
  const c = camera(toFrame([0.9, 0.5, 0.05, 0.02], fit), fit, 3840, 2160, { scale: 1.3 });
  // 2196 px wide at 1.3 is under 3840: stays centered
  assert.ok(Math.abs(fit.x * c.s + c.tx + (fit.w * c.s) / 2 - 1920) < 1e-6);
});

test('preview reads a slowed-down focus render for its timeline length, not the source length', async () => {
  const { previewInput } = await import('../preview.mjs');
  const beat = { inSec: 3956.6, durSec: 5.25, speed: 0.75 };
  assert.deepEqual(previewInput(beat, true), { inSec: 0, readSec: 7, speed: 1 });
  assert.deepEqual(previewInput(beat, false), { inSec: 3956.6, readSec: 5.25, speed: 0.75 });
  assert.deepEqual(previewInput({ inSec: 25, durSec: 12, speed: 2 }, true), { inSec: 0, readSec: 6, speed: 1 });
});

test('preview atempo chains filters outside 0.5..2', async () => {
  const { atempo, drawtextEscape } = await import('../preview.mjs');
  assert.equal(atempo(0.5), 'atempo=0.5000');
  assert.equal(atempo(0.25), 'atempo=0.5,atempo=0.5000');
  assert.equal(atempo(3), 'atempo=2,atempo=1.5000');
  assert.equal(drawtextEscape("a:b 5% it's"), 'a\\:b 5\\% it’s');
});

test('plan follows a target that scrolls and fills samples before it appears', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const fx = readFx({ zoom: true, isolate: 'fail', target: 'still fail' });
  const at = (y) => [{ text: 'the 7 traces still fail at frame 0', box: [0.5, y, 0.3, 0.02] }];
  const p = plan(fx, [{ t: 0, lines: [] }, { t: 0.5, lines: at(0.6) }, { t: 1, lines: at(0.55) }], fit, 3840, 2160);
  assert.equal(p.found, 1);
  assert.deepEqual(p.samples[0].target, p.samples[1].target);
  assert.ok(p.samples[2].target.y < p.samples[1].target.y);
  assert.equal(p.samples[1].cam.s, p.samples[2].cam.s);
});

test('plan blurs the app banner per pane and private paths', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const lines = [
    { text: 'Tool v2.1.316', box: [0.07, 0.03, 0.1, 0.01] },
    { text: 'Model with high effort', box: [0.07, 0.045, 0.2, 0.01] },
    { text: 'Tool v2.1.316', box: [0.57, 0.03, 0.1, 0.01] },
    { text: 'see /private/tmp/x/scratchpad/kin.png', box: [0.6, 0.5, 0.3, 0.01] },
    { text: 'nothing to see', box: [0.1, 0.5, 0.2, 0.01] },
  ];
  const p = plan(readFx({}), [{ t: 0, lines }], fit, 3840, 2160);
  assert.equal(p.samples[0].blur.length, 3);
});

test('joinRows glues pieces of one line but keeps panes apart', async () => {
  const { joinRows } = await import('../lib/focus.mjs');
  const j = joinRows([
    { text: 'That was my', box: [0.1, 0.5, 0.2, 0.02] },
    { text: 'guess and', box: [0.305, 0.501, 0.05, 0.02] },
    { text: 'right pane', box: [0.52, 0.5, 0.1, 0.02] },
  ]);
  assert.equal(j.length, 2);
  assert.equal(j[0].text, 'That was my guess and');
});

test('plan gives each target, and each line a target sits on, its own spotlight box', async () => {
  const { plan, targetBoxes } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const judge = [
    { text: 'passed: 7 of 7', box: [0.3, 0.2, 0.1, 0.02] },
    { text: 'report: handoff/reports/x.txt', box: [0.3, 0.25, 0.2, 0.02] },
    { text: 'passed: 8 of 8', box: [0.3, 0.5, 0.1, 0.02] },
  ];
  const seen = [];
  const refine = (k, b) => (seen.push(k), b);
  const p = plan(readFx({ isolate: 'match', target: ['7 of 7', '8 of 8'] }), [{ t: 0, lines: judge }], fit, 3840, 2160, { refine });
  assert.equal(p.found, 2);
  assert.equal(p.samples[0].spots.length, 2);
  assert.ok(p.samples[0].spots[1].y > p.samples[0].spots[0].y + 300);
  assert.deepEqual(seen, [0, 0]);
  // a target that wraps gets a box on each of its two lines
  assert.equal(targetBoxes(lines, 'rewriting the parser').length, 2);
});

test('the push-in keeps every line of the target pane in frame, and leaves the other pane out', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  // a left pane with a short target line and long lines around it, a right pane beside it
  const lines = [
    { text: 'Files (all in research/, nothing committed):', box: [0.03, 0.40, 0.2, 0.02] },
    { text: '- overlay/overlay.lua: tick count, frames without a tick, how long the', box: [0.03, 0.43, 0.44, 0.02] },
    { text: 'Next for slice 01 is picking the published fields and recording the traces', box: [0.03, 0.46, 0.45, 0.02] },
    { text: 'a line in the other pane', box: [0.52, 0.43, 0.4, 0.02] },
  ];
  const p = plan(readFx({ zoom: true, target: 'nothing committed' }), [{ t: 0, lines }], fit, 3840, 2160);
  const { cam } = p.samples[0];
  const onScreen = (b) => {
    const r = toFrame(b, fit);
    return r.x * cam.s + cam.tx >= 0 && (r.x + r.w) * cam.s + cam.tx <= 3840;
  };
  assert.ok(onScreen(lines[1].box) && onScreen(lines[2].box), 'the long lines of the pane fit');
  assert.ok(cam.s > 1.8, `still a push-in (${cam.s})`);
});

test('a target OCR misses for one sample stays lit (no flicker)', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const line = [{ text: 'That was my guess and it was wrong', box: [0.5, 0.5, 0.3, 0.02] }];
  const p = plan(readFx({ isolate: 'fail', target: 'my guess' }), [{ t: 0, lines: line }, { t: 0.5, lines: [] }, { t: 1, lines: line }], fit, 3840, 2160);
  assert.deepEqual(p.samples.map((x) => x.seen), [true, true, true]);
});

test('a status bar across both panes does not widen the push-in', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const lines = [
    { text: 'two of my own wrong expectations', box: [0.6, 0.40, 0.2, 0.02] },
    { text: 'the build pane text runs to here', box: [0.52, 0.43, 0.45, 0.02] },
    { text: 'status bar across the whole screen', box: [0.01, 0.48, 0.98, 0.02] },
  ];
  const pane = () => [0.51, 0.99];
  const p = plan(readFx({ zoom: true, target: 'wrong expectations' }), [{ t: 0, lines }], fit, 3840, 2160, { pane });
  assert.ok(p.samples[0].cam.s > 1.8, `zoomed into the pane (${p.samples[0].cam.s})`);
});

test('a target OCR read with a word or two missing from the middle is still found', async () => {
  const { targetBoxes } = await import('../lib/focus.mjs');
  const lines = [
    { text: 'counter (it stays at 1). That was my guess', box: [0.151, 0.615, 0.24, 0.021] },
    { text: 'was wrong,', box: [0.43, 0.62, 0.06, 0.016] },
  ];
  const [b] = targetBoxes(lines, 'That was my guess and it was wrong');
  assert.ok(b, 'found');
  assert.ok(Math.abs(b[0] + b[2] - 0.49) < 0.01, 'runs to the end of "was wrong"');
  assert.deepEqual(targetBoxes(lines, 'That was my guess and it was not here and more'), []);
});

test('a spotlight ignores a one-sample jump when the terminal redraws', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const at = (y) => [{ text: 'That was my guess and it was wrong', box: [0.5, y, 0.3, 0.02] }];
  const p = plan(readFx({ isolate: 'fail', target: 'my guess' }), [{ t: 0, lines: at(0.5) }, { t: 0.5, lines: at(0.55) }, { t: 1, lines: at(0.5) }], fit, 3840, 2160);
  assert.deepEqual(p.samples[1].target, p.samples[0].target);
});

test('the camera holds still across a shot when OCR jitters', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const at = (x, w, y) => [{ text: 'frames without tick 1059', box: [x, y, w, 0.02] }];
  const p = plan(readFx({ zoom: true, target: 'without tick' }), [{ t: 0, lines: at(0.3, 0.2, 0.2) }, { t: 0.5, lines: at(0.31, 0.25, 0.201) }, { t: 1, lines: at(0.29, 0.22, 0.199) }], fit, 3840, 2160);
  const cams = p.samples.map((x) => x.cam);
  assert.ok(cams.every((c) => c.tx === cams[0].tx && c.ty === cams[0].ty && c.s === cams[0].s), JSON.stringify(cams));
});


test('private lines are covered, not blurred, and OCR misreads still count', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const lines = [{ text: '$ D=/pravate/tmp/x-501/-Users-someone-Desktop', box: [0.1, 0.5, 0.4, 0.02] }];
  const cover = (k, box) => ({ box, color: '#1e1f2e' });
  const p = plan(readFx({}), [{ t: 0, lines }], fit, 3840, 2160, { cover });
  assert.equal(p.samples[0].blur.length, 0);
  assert.equal(p.samples[0].hide.length, 1);
  assert.equal(p.samples[0].hide[0].color, '#1e1f2e');
});

test('a short target is never found from a head and a tail of one word each', async () => {
  const { targetBoxes } = await import('../lib/focus.mjs');
  // "7" ends one piece and "7" starts the next one on the same row: not "7 of 7"
  const lines = [
    { text: 'handoff/03-hor 7', box: [0.1, 0.5, 0.2, 0.02] },
    { text: '7 files changed', box: [0.31, 0.5, 0.15, 0.02] },
  ];
  assert.deepEqual(targetBoxes(lines, '7 of 7'), []);
  // a four-word target with a word missing from the middle is not rescued either
  assert.deepEqual(targetBoxes([{ text: 'it was a', box: [0.1, 0.5, 0.1, 0.02] }, { text: 'good one', box: [0.205, 0.5, 0.1, 0.02] }], 'it was a very good one'.split(' ').slice(0, 4).join(' ')), []);
  // a long target with a word dropped still works (head and tail of two words or more)
  const long = [
    { text: 'Research said that was my guess', box: [0.1, 0.5, 0.3, 0.02] },
    { text: 'was wrong, it turns out', box: [0.405, 0.5, 0.2, 0.02] },
  ];
  assert.equal(targetBoxes(long, 'that was my guess and it was wrong, it turns out').length, 1);
});

test('with several targets a sample lights nothing until every target is on screen', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const both = [
    { text: 'passed: 7 of 7', box: [0.3, 0.2, 0.1, 0.02] },
    { text: 'passed: 8 of 8', box: [0.3, 0.5, 0.1, 0.02] },
  ];
  const one = [{ text: 'passed: 7 of 7', box: [0.3, 0.2, 0.1, 0.02] }];
  const p = plan(readFx({ isolate: 'match', target: ['7 of 7', '8 of 8'] }), [{ t: 0, lines: one }, { t: 0.5, lines: both }, { t: 1, lines: one }], fit, 3840, 2160);
  assert.deepEqual(p.samples.map((s) => s.seen), [false, true, false]);
  // the dark samples take the boxes of the full one: always two boxes, never one tall union
  for (const s of p.samples) assert.equal(s.spots.length, 2);
  assert.ok(p.samples[0].spots[0].h < 100);
});

test('a target OCR splits into two pieces on one row gets one box', async () => {
  const { targetBoxes } = await import('../lib/focus.mjs');
  const lines = [
    { text: 'counter (it stays at 1). That was my guess', box: [0.15, 0.615, 0.24, 0.021] },
    { text: 'and it was wrong,', box: [0.392, 0.617, 0.1, 0.018] },
  ];
  assert.equal(targetBoxes(lines, 'That was my guess and it was wrong').length, 1);
  // a real wrap (next row) still gives two
  const wrapped = [lines[0], { ...lines[1], box: [0.03, 0.64, 0.1, 0.018] }];
  assert.equal(targetBoxes(wrapped, 'That was my guess and it was wrong').length, 2);
});

// ---- a shot that follows another shot of the same recording ----

const glideLines = [{ text: 'match with no differences', box: [0.6, 0.5, 0.2, 0.02] }];
const smallPane = () => [0.55, 0.45, 0.85, 0.6]; // a small floating pane, 0..1 of the picture

test('plan: a shot after another one of the same recording glides from its camera, a first shot does not', async () => {
  const { plan, GLIDE_AT, GLIDE_DUR } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const fx = readFx({ zoom: true, target: 'no differences' });
  // the earlier camera already shows the target (right half, middle of the picture)
  const prev = { s: 1.8, tx: -3000, ty: -1500 };
  const first = plan(fx, [{ t: 0, lines: glideLines }], fit, 3840, 2160);
  assert.equal(first.camFrom, undefined);
  const next = plan(fx, [{ t: 0, lines: glideLines }], fit, 3840, 2160, { prevCam: prev });
  assert.deepEqual(next.camFrom, prev);
  assert.equal(next.camAt, GLIDE_AT);
  assert.equal(next.camDur, GLIDE_DUR);
  // no camera in this shot (nothing found): nothing to glide
  const none = plan(fx, [{ t: 0, lines: [] }], fit, 3840, 2160, { prevCam: prev });
  assert.equal(none.camFrom, undefined);
});

test('plan: no glide from an earlier camera that does not show the target (it would pan over the wrong part of the screen)', async () => {
  const { plan, glideShows } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const fx = readFx({ zoom: true, target: 'no differences' });
  // the earlier shot ended pushed in on the top left; the target is in the middle right
  const topLeft = { s: 1.9, tx: 0, ty: 0 };
  const p = plan(fx, [{ t: 0, lines: glideLines }], fit, 3840, 2160, { prevCam: topLeft });
  assert.equal(p.camFrom, undefined);
  assert.equal(glideShows(topLeft, p.samples[0].target, 3840, 2160), 0);
  assert.ok(p.samples[0].cam, 'still opens on its own framing');
});

test('plan: a pushed-in shot has its camera from the first sample, so it opens framed', async () => {
  const { plan } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const fx = readFx({ zoom: true, target: 'no differences' });
  // the target is not on screen in the first samples: they take the camera of the nearest sample that has it
  const p = plan(fx, [{ t: 0, lines: [] }, { t: 0.5, lines: [] }, { t: 1, lines: glideLines }], fit, 3840, 2160);
  assert.ok(p.samples.every((x) => x.cam));
  assert.equal(p.samples[0].cam.s, p.samples[2].cam.s);
  assert.equal(p.camFrom, undefined);
});

test('plan: a small framed pane gets the strong dim, a big one the base dim', async () => {
  const { plan, DIM_BASE, DIM_STRONG } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const fx = readFx({ zoom: true, target: 'no differences' });
  const small = plan(fx, [{ t: 0, lines: glideLines }], fit, 3840, 2160, { region: smallPane });
  assert.equal(small.samples[0].frameDim, DIM_STRONG);
  const big = plan(fx, [{ t: 0, lines: glideLines }], fit, 3840, 2160, { region: () => [0.02, 0.02, 0.98, 0.98] });
  assert.equal(big.samples[0].frameDim, DIM_BASE);
});

test('plan: the strong dim is for the whole shot or not at all (a pane that is small for a moment keeps the base dim)', async () => {
  const { plan, DIM_BASE } = await import('../lib/focus.mjs');
  const fit = fitRect(4112, 2308, 3840, 2160);
  const fx = readFx({ zoom: true, target: 'no differences' });
  const region = (k) => (k === 0 ? [0.55, 0.45, 0.85, 0.6] : [0.02, 0.02, 0.98, 0.98]);
  const p = plan(fx, [{ t: 0, lines: glideLines }, { t: 0.5, lines: glideLines }], fit, 3840, 2160, { region });
  assert.deepEqual(p.samples.map((s) => s.frameDim), [DIM_BASE, DIM_BASE]);
});

test('readFx takes a drift between 0 and 0.1 and refuses the rest', () => {
  assert.equal(readFx({}).drift, 0);
  assert.equal(readFx({ drift: 0.05 }).drift, 0.05);
  assert.throws(() => readFx({ drift: 0.5 }), /drift/);
  assert.throws(() => readFx({ drift: -1 }), /drift/);
  assert.throws(() => readFx({ drift: 'a' }), /drift/);
});

test('readFx keeps blurText as a list of words to blur, and adds no model names (owner, 2026-11-23: "drop it")', () => {
  assert.deepEqual(readFx({ blurText: 'secret' }, []).blurText, ['secret']);
  assert.deepEqual(readFx({ blurText: ['a', 'b', 'a'] }, []).blurText, ['a', 'b']);
  assert.deepEqual(readFx({}, []).blurText, []);
  assert.deepEqual(readFx({}, [], { blurWords }).blurText, []);
});

test('readFx checks a pop card and keeps it', () => {
  const pop = { image: '/x/card.png', at: 0.5, hold: 1.2, x: 0.7, y: 0.5, h: 0.33, tilt: 5 };
  assert.deepEqual(readFx({ pop }, []).pop, pop);
  assert.equal(readFx({}, []).pop, null);
  assert.throws(() => readFx({ pop: { ...pop, hold: 0 } }, []), /hold/);
  assert.throws(() => readFx({ pop: { ...pop, image: '' } }, []), /image/);
});

test('the focus planner keeps a target readable when it ends a line that also holds a private path', async () => {
  const { plan, readFx } = await import('../lib/focus.mjs');
  const fx = readFx({ zoom: false, isolate: 'ink', target: 'python3 dis.py' }, []);
  const text = 'secret.bin && python3 dis.py';
  const lines = [{ text, box: [0.1, 0.5, 0.5, 0.03] }];
  const samples = [{ t: 0, lines }];
  const p = plan(fx, samples, { x: 0, y: 0, w: 1000, h: 1000 }, 1000, 1000, { privateWords: ['secret.bin'], refine: null });
  const b = p.samples[0].blur;
  assert.ok(b.length >= 1);
  const target = p.samples[0].target;
  assert.ok(target, 'the target is found');
  for (const r of b) assert.ok(r.x + r.w <= target.x + 1, 'the blur stops where the target starts');
});

test('the account name tail is blurred, but a tail of a leak word does not blur ordinary words', async () => {
  const { plan, readFx } = await import('../lib/focus.mjs');
  const fx = readFx({ zoom: false, isolate: 'ink', target: 'height' }, []);
  const line = (text, y) => ({ text, box: [0.1, y, 0.3, 0.03] });
  const samples = [{ t: 0, lines: [line('height 147', 0.2), line('ount9/Desktop/x', 0.4), line('right now', 0.6)] }];
  const p = plan(fx, samples, { x: 0, y: 0, w: 1000, h: 1000 }, 1000, 1000, { privateWords: ['secret project'], account: 'sampleaccount9', refine: null });
  assert.equal(p.samples[0].blur.length, 1, 'only the line with the name piece is blurred');
});

test('a pop card can rise in and leave by fade or slide; the springy pop stays the default', async () => {
  const pop = { image: '/x/card.png', at: 2.5, hold: 1.2, x: 0.5, y: 0.611, h: 0.46, tilt: 0, enter: 'rise', exit: 'fade' };
  assert.deepEqual(readFx({ pop }, []).pop, pop);
  assert.deepEqual(readFx({ pop: { ...pop, enter: 'pop', exit: 'slide-right' } }, []).pop.exit, 'slide-right');
  assert.throws(() => readFx({ pop: { ...pop, enter: 'spin' } }, []), /enter/);
  assert.throws(() => readFx({ pop: { ...pop, exit: 'drop' } }, []), /exit/);
  const m = await import('../../motion/lib/popMotion.mjs');
  // the rise: invisible and low at its start (dy is a fraction of the frame height), eased, in place after RISE_SEC
  assert.deepEqual(m.riseIn(pop, 2.5), { opacity: 0, dy: m.RISE_FRAC });
  assert.ok(Math.abs(m.RISE_FRAC * 1080 - 24) < 1e-9);
  assert.ok(m.riseIn(pop, 2.6).opacity > 0.5);
  assert.deepEqual(m.riseIn(pop, 2.5 + m.RISE_SEC), { opacity: 1, dy: 0 });
  // the fade: whole until at + hold, gone FADE_OUT_SEC later
  assert.equal(m.fadeOut(pop, 3.69), 1);
  assert.ok(Math.abs(m.fadeOut(pop, 3.7 + m.FADE_OUT_SEC / 2) - 0.5) < 1e-9);
  assert.equal(m.fadeOut(pop, 3.95), 0);
  assert.ok(Math.abs(m.fadeGoneAt(pop) - 3.95) < 1e-9);
  // the slide: far enough right that the whole card has left the frame, whatever the frame size
  const far = m.slideGone({ ...pop, x: 0.5, h: 0.46 }, 1920, 1080);
  assert.ok(far >= 1920 / 2 + 0.46 * 1080 * 1.2 - 1e-9);
  assert.equal(m.SLIDE_SEC, 0.4);
  // the scene keeps the springy pop and the spin-off when neither is set: lib/focus-move.mjs reads enter and exit
  // (test/focus-move.test.mjs checks every combination frame by frame against the pinned frames)
  const fm = await import('../../motion/lib/focus-move.mjs');
  const base = { image: 'a.png', at: 0.5, hold: 1, x: 0.5, y: 0.5, h: 0.4, tilt: 3 };
  const at = (pop, t) => fm.popAt(pop, t, { width: 1920, height: 1080, fps: 30 });
  assert.ok(at(base, 0.6).scale < 0.8 && at(base, 0.6).opacity === 1, 'a pop with no enter springs in from a small size');
  assert.equal(at({ ...base, enter: 'rise' }, 0.6).scale, 1, 'rise has no spring: full size, fading in');
  assert.ok(at({ ...base, enter: 'rise' }, 0.6).opacity < 1);
  assert.ok(at({ ...base, exit: 'fade' }, 1.6).opacity < 1, 'fade leaves by fading');
  assert.equal(at({ ...base, exit: 'slide-right' }, 1.6).opacity, 1, 'slide-right leaves by sliding, not fading');
});

test('a Focus render has its own file name, the engine in its hash; fx.engine remotion names the same file; the work clip is shared', async () => {
  const { focusFile, workKey } = await import('../focus.mjs')
  const beat = { scene: 'S02', src: '/m/rec.mov', inSec: 4, durSec: 3, speed: 1, fx: { zoom: true, target: 'npm test' } }
  // the name this beat's render had before the engine joined the hash: a Resolve timeline may point at it
  const OLD = '/d/S02-12c38a89.mp4'
  const hf = focusFile('/d', beat)
  assert.notEqual(hf, OLD)
  assert.match(path.basename(hf), /^S02-[0-9a-f]{8}\.mp4$/)
  const rem = { ...beat, fx: { ...beat.fx, engine: 'remotion' } }
  assert.equal(focusFile('/d', rem), hf, 'fx.engine remotion is drawn by HyperFrames, so it names the same file')
  assert.equal(workKey(beat), 'S02-12c38a89')
  assert.equal(workKey(rem), 'S02-12c38a89', 'one cut clip and one OCR cache whatever fx.engine says')
})

test('readFx takes engine hyperframes, reads remotion as hyperframes, defaults to hyperframes, and refuses the rest', () => {
  assert.equal(readFx({ zoom: true, target: 'x' }).engine, 'hyperframes')
  assert.equal(readFx({ zoom: true, target: 'x', engine: 'hyperframes' }).engine, 'hyperframes')
  assert.equal(readFx({ zoom: true, target: 'x', engine: 'remotion' }).engine, 'hyperframes')
  assert.throws(() => readFx({ zoom: true, target: 'x', engine: 'blender' }), /fx.engine is "hyperframes" or "remotion"/)
})

test('a Focus shot is planned on the 06 stage, an fx that says remotion included: engine on the shot, the stage edge for the fades and the shot box', async () => {
  const { focusStage } = await import('../focus.mjs')
  const { loadConfig } = await import('../../core/lib/project.mjs')
  const { config } = loadConfig(null)
  for (const fx of [{ zoom: true }, { zoom: true, engine: 'remotion' }]) {
    const hf = focusStage(config, fx)
    assert.equal(hf.engine, 'hyperframes')
    assert.equal(hf.shot.engine, 'hyperframes')
    assert.equal(hf.edge, config.look.motion.hf.backdrop.edge)
    assert.equal(hf.backdrop.shotHeight, config.look.motion.backdrop.shotHeight)
  }
})

test('before a beat has a render, the timeline and preview keep an older render under its work name, marked not current', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const { pickFocus, focusFile } = await import('../focus.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-focus-pick-'));
  try {
    const beat = { scene: 'S02', src: '/m/rec.mov', inSec: 4, durSec: 3, speed: 1, fx: { zoom: true, target: 'npm test' } };
    assert.equal(pickFocus(dir, beat), null, 'nothing rendered at all');
    fs.writeFileSync(path.join(dir, 'S02-12c38a89.mp4'), 'old');
    assert.deepEqual(pickFocus(dir, beat), { file: path.join(dir, 'S02-12c38a89.mp4'), profile: 'final', stale: true });
    fs.writeFileSync(focusFile(dir, beat), 'new');
    assert.equal(pickFocus(dir, beat).file, focusFile(dir, beat), 'the HyperFrames render wins once it exists');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('look.footage.fit: the default keeps the source aspect, fill covers the 16:9 frame and crops top and bottom', async () => {
  const { coverRect } = await import('../lib/focus.mjs')
  const { config } = loadConfig(null)
  assert.equal(config.look.footage.fit, 'fit')
  const c = coverRect(1440, 1080, 3840, 2160)
  assert.equal(c.w, 3840)
  assert.equal(c.h, 2880)
  assert.equal(c.y, -360)
  assert.equal(c.x, 0)
  const f = fitRect(1440, 1080, 3840, 2160)
  assert.equal(f.h, 2160)
  assert.ok(f.w < 3840)
  assert.deepEqual(coverRect(1920, 1080, 3840, 2160), { x: 0, y: 0, w: 3840, h: 2160 })
})

test('video.json accepts look.footage.fit fit or fill only', async () => {
  const schema = JSON.parse((await import('node:fs')).readFileSync(new URL('../../../schema/video.schema.json', import.meta.url), 'utf8'))
  const f = schema.properties.look.properties.footage.properties.fit
  assert.deepEqual(f.enum, ['fit', 'fill'])
})

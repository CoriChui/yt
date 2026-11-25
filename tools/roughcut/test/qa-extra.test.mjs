// Tests for the checks added to `yt cut qa`: marks drawn too early, outlined digits, numbered
// sequences, hard cuts inside a beat, dropped frames, spotlight text, incremental runs. All on made-up data.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import * as P from '../lib/qa-plan.mjs';
import * as X from '../lib/qa-pixels.mjs';
import * as E from '../lib/qa-extra.mjs';
import { DEFAULT_QA } from '../lib/qa-config.mjs';
import * as G from '../lib/qa-glyphs.mjs';
import * as M from '../lib/qa-marks.mjs';
import { bandOnScreen } from '../qa.mjs';

// ---- a tiny picture painter ----

const W = 160;
const H = 90;
const BG = [20, 20, 30];
const RED = [255, 90, 80];
const ORANGE = [98, 67, 43];
const newFrame = (w = W, h = H) => {
  const f = new Uint8Array(w * h * 3);
  for (let p = 0; p < w * h; p++) f.set(BG, p * 3);
  return f;
};
const dot = (f, x, y, c, w = W) => f.set(c, (y * w + x) * 3);
const rect = (f, x0, y0, x1, y1, c, w = W) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) dot(f, x, y, c, w);
};
/** n frames; paint(f, k) draws frame k. */
const movie = (n, paint, w = W, h = H) => Array.from({ length: n }, (_, k) => {
  const f = newFrame(w, h);
  paint(f, k);
  return f;
});
const rulesOf = (fl) => fl.map((f) => f.rule);

// ---- marks ----

/** A red dot at (10, 40) from frame 5; a line grows from it from frame `lineAt`, over `over` frames. */
const strike = (lineAt, over, dotAt = 5) => movie(40, (f, k) => {
  if (k >= dotAt) rect(f, 10, 40, 11, 41, RED);
  if (k >= lineAt) {
    const len = Math.min(120, Math.round((120 * (k - lineAt + 1)) / over));
    rect(f, 12, 40, 12 + len - 1, 41, RED);
  }
});

test('premature-mark: a dot that sits still for a second before the strike is drawn from it', () => {
  const frames = strike(15, 4);
  const found = M.checkMarks(M.trackShapes(frames, W, H));
  assert.deepEqual(rulesOf(found), ['premature-mark']);
  assert.equal(found[0].t, 0.5);
});

test('premature-mark: a dot and its line that start together, or a line that pops in whole, are fine', () => {
  assert.deepEqual(M.checkMarks(M.trackShapes(strike(5, 4), W, H)), []);
  assert.deepEqual(M.checkMarks(M.trackShapes(strike(15, 1), W, H)), []);
});

test('premature-mark: a dot beside a coloured word is part of the word, not a waiting mark', () => {
  const frames = movie(40, (f, k) => {
    if (k >= 5) rect(f, 10, 40, 11, 41, RED);
    if (k >= 5) rect(f, 14, 36, 40, 46, RED); // the word, right beside the dot
    if (k >= 20) rect(f, 41, 40, 120, 41, RED);
  });
  assert.deepEqual(M.checkMarks(M.trackShapes(frames, W, H)), []);
});

test('mark-order: an underline that sits there and is then circled by a loop', () => {
  const frames = movie(40, (f, k) => {
    rect(f, 50, 50, 79, 50, ORANGE); // the underline, there from the start
    if (k >= 12) {
      const part = k - 11; // the loop is drawn in four steps, the second one reaching the underline
      if (part >= 1) {
        rect(f, 40, 38, 100, 38, RED);
        rect(f, 100, 38, 100, 51, RED);
      }
      if (part >= 2) rect(f, 40, 51, 100, 51, RED);
      if (part >= 3) rect(f, 40, 38, 40, 51, RED);
      if (part >= 4) rect(f, 101, 38, 150, 38, RED);
    }
  });
  const found = M.checkMarks(M.trackShapes(frames, W, H));
  assert.ok(rulesOf(found).includes('mark-order'), JSON.stringify(found));
  assert.equal(found.find((f) => f.rule === 'mark-order').t, 0);
});

test('mark-order: an underline drawn longer is the same mark continuing', () => {
  const frames = movie(40, (f, k) => {
    rect(f, 50, 50, 79, 50, ORANGE);
    if (k >= 12) rect(f, 80, 50, 80 + Math.min(60, (k - 11) * 15), 50, ORANGE);
  });
  assert.deepEqual(M.checkMarks(M.trackShapes(frames, W, H)), []);
});

test('vivid pixels: text grey and background are not marks, a red pixel is', () => {
  const f = newFrame();
  dot(f, 5, 5, [230, 230, 230]);
  dot(f, 6, 5, RED);
  const m = M.vividMask(f, W, H);
  assert.equal(m[5 * W + 5], 0);
  assert.equal(m[5 * W + 6], 1);
});

// ---- glyphs ----

test('expectedHoles: one region per digit plus its counters', () => {
  assert.equal(G.expectedHoles('02'), 3);
  assert.equal(G.expectedHoles('04'), 4);
  assert.equal(G.expectedHoles('8'), 3);
  assert.equal(G.expectedHoles('17'), 2);
});

const box = (f, x0, y0, x1, y1, w) => {
  for (let x = x0; x <= x1; x++) {
    dot(f, x, y0, RED, w);
    dot(f, x, y1, RED, w);
  }
  for (let y = y0; y <= y1; y++) {
    dot(f, x0, y, RED, w);
    dot(f, x1, y, RED, w);
  }
};

test('glyph-artifact: an outline with a line inside it has more closed regions than a clean one', () => {
  const w = 300;
  const h = 200;
  const clean = newFrame(w, h);
  box(clean, 40, 30, 140, 170, w); // one digit, no counter, like a 7
  assert.equal(G.outlineHoles(clean, w, h).holes, 1);
  assert.equal(G.checkOutline(clean, w, h, '7'), null);
  const messy = newFrame(w, h);
  box(messy, 40, 30, 140, 170, w);
  for (let y = 30; y <= 170; y++) dot(messy, 90, y, RED, w); // the overlap line down the middle
  assert.equal(G.outlineHoles(messy, w, h).holes, 2);
  assert.equal(G.checkOutline(messy, w, h, '7').rule, 'glyph-artifact');
  // an open outline has fewer regions: not an artifact
  assert.equal(G.checkOutline(newFrame(w, h), w, h, '7'), null);
});

test('lintOutlines finds outlined text with no mask', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-lint-'));
  const bad = path.join(dir, 'bad.mjs');
  const good = path.join(dir, 'good.mjs');
  fs.writeFileSync(bad, '<svg>\n<text x={0} fill="none" stroke="red" strokeWidth={12}>04</text>\n</svg>\n<span style={{ color: "transparent", WebkitTextStroke: "8px red" }}>x</span>\n');
  fs.writeFileSync(good, '<text x={0} fill="none" stroke="red" mask="url(#cut)">04</text>\n<text fill="black">x</text>\n');
  const hits = G.lintOutlines([bad, good]);
  assert.deepEqual(hits.map((h) => `${h.file}:${h.line}`), ['bad.mjs:2', 'bad.mjs:4']);
  fs.rmSync(dir, { recursive: true });
});

// ---- cut list: numbered sequences, continuity ----

test('structure: a chapter card missing from the middle, duplicated or out of order', () => {
  const gap = E.checkSequence([{ n: 18, num: '02' }, { n: 29, num: '04' }]);
  assert.equal(gap.length, 1);
  assert.equal(gap[0].beat, 29);
  assert.match(gap[0].evidence, /03/);
  assert.deepEqual(E.checkSequence([{ n: 1, num: '01' }, { n: 2, num: '02' }, { n: 3, num: '03' }]), []);
  assert.match(E.checkSequence([{ n: 1, num: '02' }, { n: 2, num: '02' }])[0].evidence, /twice/);
  assert.match(E.checkSequence([{ n: 1, num: '03' }, { n: 2, num: '02' }])[0].evidence, /out of order/);
  assert.deepEqual(E.checkSequence([]), []);
});

test('chapterCards reads the number off the motion shot of each beat', () => {
  const shotFor = new Map([[1, { composition: 'Chapter', props: { num: '02' } }], [2, { composition: 'Ring', props: {} }], [3, { composition: 'Chapter', props: {} }]]);
  const beats = [{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }];
  assert.deepEqual(E.chapterCards(beats, shotFor, { Chapter: { num: '' } }), [{ n: 1, num: '02' }]);
  assert.deepEqual(E.chapterCards(beats, shotFor, { Chapter: { num: '07' } }).map((c) => c.num), ['02', '07']);
});

test('continuity: footage that jumps recordings or far through one recording, with no graphic between', () => {
  const f = (n, src, inSec, durSec, type = 'footage') => ({ n, type, src, label: `b${n}`, b: { inSec, durSec } });
  const out = E.continuity([f(1, 'A', 0, 10), f(2, 'A', 12, 5), f(3, 'B', 0, 5), f(4, 'g', 0, 4, 'graphic'), f(5, 'B', 10, 5), f(6, 'B', 9000, 5)]);
  assert.deepEqual(out.map((x) => x.beat), [3, 6]);
  assert.ok(out.every((x) => x.severity === 'warn' && x.rule === 'continuity'));
});

// ---- hard cuts inside a beat ----

const gray = (levels, fps = 30) => {
  const n = 100;
  const buf = new Uint8Array(levels.length * n);
  levels.forEach((l, k) => buf.fill(l, k * n, (k + 1) * n));
  return { buf, n, count: levels.length, w: 10, h: 10, fps };
};
const run = (v, k) => Array(k).fill(v);

test('jumps: calm, a hard change, calm again', () => {
  const g = gray([...run(50, 40), ...run(200, 40)]);
  const j = E.jumps(g, 10, 70);
  assert.equal(j.length, 1);
  assert.equal(j[0].kind, 'jump');
  assert.equal(j[0].k, 40);
});

test('jumps: a few frames of something else and back is a flash', () => {
  const g = gray([...run(50, 40), ...run(200, 3), ...run(50, 40)]);
  const j = E.jumps(g, 10, 70);
  assert.equal(j.length, 1);
  assert.equal(j[0].kind, 'flash');
});

// 2026-11-25, gta6 Shorts: a preview shorter than its beats gave a beat's end frame past the last frame read, and
// jumps spun there forever (100% CPU, no output). Run in a child so a hang fails in seconds instead of blocking the suite.
test('jumps: a beat running past the frames read ends, and still finds the jump in the frames there are', () => {
  const code = `import * as E from ${JSON.stringify(new URL('../lib/qa-extra.mjs', import.meta.url).href)};
const n = 100, levels = [...Array(20).fill(50), ...Array(20).fill(200)];
const buf = new Uint8Array(levels.length * n);
levels.forEach((l, k) => buf.fill(l, k * n, (k + 1) * n));
console.log(JSON.stringify(E.jumps({ buf, n, count: levels.length, w: 10, h: 10, fps: 30 }, 10, 70)));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 10000 });
  assert.equal(r.signal, null, 'jumps did not return within 10 s');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.length, 1);
  assert.equal(j[0].k, 20);
});

test('jumps: a slow fade or a steady scroll is not a jump', () => {
  const fade = gray(Array.from({ length: 80 }, (_, k) => 50 + k * 2));
  assert.deepEqual(E.jumps(fade, 10, 70), []);
});

test('jumps: the plan explains the push-in, and a later camera move only if the change is gradual', () => {
  const g = gray([...run(50, 40), ...run(200, 40)]);
  assert.deepEqual(E.jumps(g, 10, 70, { explained: [{ from: 1, to: 1.5 }] }), []);
  assert.equal(E.jumps(g, 10, 70, { explained: [{ from: 1, to: 1.5, soft: true }] }).length, 1);
  const cam = (t, s) => ({ t, cam: s ? { s, tx: 0, ty: 0 } : null, target: null, hide: [], blur: [] });
  const ex = E.explainedByPlan([cam(0, 2), cam(0.5, 2), cam(1, 2), cam(1.5, 2.4)], { glide: true });
  assert.equal(ex[0].to, DEFAULT_QA.inBeat.settleAfter);
  // a shot that opens framed (no glide) has no camera move at the start
  assert.equal(E.explainedByPlan([cam(0, 2), cam(0.5, 2)])[0].to, DEFAULT_QA.inBeat.startSkip);
  assert.ok(ex.some((e) => e.soft && e.from < 1.5 && e.to > 1.5));
  // with a spotlight, the target coming into view lights the picture: explained; without one it is not
  const seen = (t, v) => ({ ...cam(t, 2), seen: v });
  const sp = [seen(0, false), seen(0.5, false), seen(1, false), seen(1.5, true)];
  assert.ok(E.explainedByPlan(sp, { spot: true }).some((e) => e.from < 1.5 && e.to > 1.5 && !e.soft));
  assert.ok(!E.explainedByPlan(sp).some((e) => e.from > 1 && e.from < 1.5));
  // no camera in the plan: only the first moments are skipped
  assert.equal(E.explainedByPlan([cam(0, 0), cam(0.5, 0)])[0].to, DEFAULT_QA.inBeat.startSkip);
});

// ---- dropped frames ----

test('repeatStats: every other frame repeated is 50%, an animation that never repeats is 0%', () => {
  const alt = gray(Array.from({ length: 41 }, (_, k) => 50 + (Math.floor(k / 2) % 2) * 100));
  const s = E.repeatStats(alt);
  assert.ok(Math.abs(s.share - 0.5) < 0.05, JSON.stringify(s));
  const every = gray(Array.from({ length: 41 }, (_, k) => 20 + (k % 2 ? 100 : 0) + k));
  assert.equal(E.repeatStats(every).share, 0);
  // a still picture has no changes at all
  assert.equal(E.repeatStats(gray(run(80, 30))).changes, 0);
});

test('anyChange: a still picture has none, one moving pixel is enough', () => {
  assert.equal(E.anyChange(gray(run(80, 30))), false);
  const g = gray(run(80, 30));
  g.buf.fill(200, 10 * 100, 10 * 100 + 5);
  assert.equal(E.anyChange(g), true);
});

// ---- spotlight text ----

test('spotTextOk: the target words in any order, a part of a wrapped target, not another line', () => {
  assert.ok(E.spotTextOk('guess and That was my it was wrong', ['That was my guess and it was wrong']));
  assert.ok(E.spotTextOk('of 7 7', ['7 of 7']));
  assert.ok(E.spotTextOk('tailed at : exactly that tick.', ['failed at exactly that tick']));
  assert.ok(E.spotTextOk('That was my guess', ['That was my guess and it was wrong']));
  assert.ok(!E.spotTextOk('03-hor', ['7 of 7', '8 of 8']));
  assert.ok(!E.spotTextOk('part 02 side r2 attempt', ['7 of 7']));
  assert.ok(E.spotTextOk('anything', []));
});

test('spotRects puts the lit box where the camera shows it, with the scene padding', () => {
  const [r] = E.spotRects({ target: { x: 100, y: 200, w: 400, h: 40 }, cam: { s: 2, tx: -100, ty: -200 } });
  assert.ok(Math.abs(r.x0 - ((100 - 12) * 2 - 100) / 3840) < 1e-9);
  assert.ok(Math.abs(r.y1 - ((200 + 40 + 7.2) * 2 - 200) / 2160) < 1e-9);
  assert.equal(E.spotRects({ spots: [{ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 50, w: 10, h: 10 }], cam: null }).length, 2);
  assert.deepEqual(E.spotRects({ target: null }), []);
});

test('spot-boxes: boxes that merge into one tall box are an error, a box count change otherwise a warning', () => {
  const lines = [{ x: 600, y: 500, w: 400, h: 40 }, { x: 600, y: 700, w: 400, h: 40 }];
  const tall = { x: 600, y: 500, w: 400, h: 240 };
  assert.ok(P.unionMorph(lines, [tall]) > 100);
  assert.ok(P.unionMorph([tall], lines) > 100);
  assert.equal(P.unionMorph(lines, [{ x: 600, y: 500, w: 400, h: 44 }]), 0);
  assert.equal(P.unionMorph(lines, lines), 0);
  const base = { target: tall, seen: true, cam: null, blur: [], hide: [] };
  const s = Array.from({ length: 6 }, (_, k) => ({ ...base, t: k * 0.5, spots: k < 3 ? lines : [tall] }));
  const f = P.checkSpot(s, { spot: 'match', targets: 2 }).filter((x) => x.rule === 'spot-boxes');
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, 'error');
  assert.match(f[0].evidence, /merge/);
});

test('spot-slide: the spotlight lit while its box is still sliding over from another line', () => {
  const base = { seen: true, cam: null, blur: [], hide: [] };
  const line1 = { x: 600, y: 943, w: 400, h: 40 };
  const line2 = { x: 600, y: 731, w: 400, h: 40 };
  // the box moves to the next line in the 0.2 s before the sample at 1 s; the spotlight starts fading in at 0.72 s (as it does after a push-in)
  const slides = [{ ...base, t: 0, target: line1 }, { ...base, t: 0.5, target: line1 }, { ...base, t: 1, target: line2 }, { ...base, t: 1.5, target: line2 }];
  const f = P.checkSpotSlide(slides, { spot: 'match', spotAt: 0.72 });
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'spot-slide');
  assert.equal(f[0].severity, 'error');
  // the same move after the spotlight is fully lit is just the box following the text
  assert.deepEqual(P.checkSpotSlide(slides, { spot: 'match', spotAt: 0 }).length, 0);
  // a box that stays put, or no spotlight at all
  const still = slides.map((x) => ({ ...x, target: line2 }));
  assert.deepEqual(P.checkSpotSlide(still, { spot: 'match', spotAt: 0.72 }), []);
  assert.deepEqual(P.checkSpotSlide(slides, {}), []);
  assert.ok(P.checkPlan(slides, { spot: 'match', spotAt: 0.72, targets: 1 }).some((x) => x.rule === 'spot-slide'));
});

test('bandOnScreen with several targets covers all their lines', () => {
  const a = { x: 100, y: 600, w: 300, h: 30 };
  const b = { x: 100, y: 900, w: 300, h: 30 };
  const smp = [{ t: 0, cam: { s: 2, tx: 0, ty: -500 }, target: { x: 100, y: 600, w: 300, h: 330 }, spots: [a, b] }];
  const r = bandOnScreen(smp, 1.2);
  assert.ok(Math.abs(r.y0 - (700 - 3 * 60) / 2160) < 1e-9);
  assert.ok(Math.abs(r.y1 - (((600 + 330) * 2 - 500) + 3 * 60) / 2160) < 1e-9);
});

// ---- tuned rules ----

test('bandFromRender moves the band to where the target line is in the frame, and gives up when it is not there', () => {
  const band = { x0: 0.1, y0: 0.3, x1: 0.9, y1: 0.6 };
  const lines = [{ text: 'passed: 7 of 7', box: [0.2, 0.5, 0.2, 0.03] }];
  const r = X.bandFromRender(band, lines, ['7 of 7']);
  assert.ok(Math.abs((r.y0 + r.y1) / 2 - 0.515) < 1e-9);
  assert.equal(r.x0, 0.1);
  assert.equal(X.bandFromRender(band, [{ text: 'nothing here', box: [0.2, 0.5, 0.2, 0.03] }], ['7 of 7']), null);
  assert.equal(X.bandFromRender(band, lines, []), band);
});

test('edge-cut: a line cut at the frame edge in another pane is not the target pane', () => {
  const lines = [line('text running off the left', 0, 0.4)];
  const s = (band) => [{ t: 1, tl: 1, lines, check: true, band }, { t: 1.25, tl: 1.25, lines, check: true, band }];
  assert.equal(X.edgeCut(s({ x0: 0, x1: 1, y0: 0.3, y1: 0.6 })).length, 1);
  assert.equal(X.edgeCut(s({ x0: 0.15, x1: 0.85, y0: 0.3, y1: 0.6 })).length, 0);
});
function line(text, x, y, w = 0.2, h = 0.03) {
  return { text, box: [x, y, w, h] };
}

// ---- incremental runs ----

test('renderKey and changedBeats: a key file, else size and time; a new or renamed beat counts as changed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-key-'));
  const f = path.join(dir, 'a.mp4');
  fs.writeFileSync(f, 'video');
  assert.match(E.renderKey(f), /^file:5:/);
  fs.writeFileSync(`${f}.key`, 'abc123\n');
  assert.equal(E.renderKey(f), 'key:abc123');
  assert.equal(E.renderKey(path.join(dir, 'none.mp4')), 'missing');
  const keys = { 1: { label: 'one', key: 'k1' }, 2: { label: 'two', key: 'k2' }, 3: { label: 'three', key: 'k3' }, 4: { label: 'four', key: 'k4' } };
  const last = { 1: { label: 'one', key: 'k1' }, 2: { label: 'two', key: 'OLD' }, 3: { label: 'was three', key: 'k3' } };
  assert.deepEqual(E.changedBeats(keys, last), [2, 3, 4]);
  assert.deepEqual(E.changedBeats(keys, keys), []);
  fs.rmSync(dir, { recursive: true });
});

// ---- consecutive pushed-in footage beats from one recording ----

test('camera-pump: beats in a row from one recording, both pushed in, the second without a glide', () => {
  const f = (n, src, type = 'footage') => ({ n, type, src, label: `b${n}` });
  const cam = { s: 1.5, tx: -100, ty: -50 };
  // the target sits where the camera looks (its view is x 67..2627, y 33..1473)
  const target = { x: 600, y: 700, w: 400, h: 40 };
  const plan = (camFrom, t = target) => ({ samples: [{ t: 0, cam, target: t }], ...(camFrom ? { camFrom } : {}) });
  const beats = [f(1, 'B'), f(2, 'B'), f(3, 'B'), f(4, 'A'), f(5, 'g', 'graphic'), f(6, 'C'), f(7, 'C')];
  // beat 7's target is far right, out of beat 6's view: a glide would pan over other text, so a cut is right
  const plans = new Map([[1, plan()], [2, plan()], [3, plan(cam)], [4, plan()], [6, plan()], [7, plan(null, { x: 3300, y: 1800, w: 400, h: 40 })]]);
  const out = E.cameraPump(beats, plans);
  assert.deepEqual(out.map((x) => x.beat), [2]);
  assert.ok(out.every((x) => x.rule === 'camera-pump' && x.severity === 'warn'));
});

test('glide-off-target: a shot that glided in from a floating pane opened on an empty, dimmed screen', () => {
  // as planned before the fix: the shot before ended on a floating pane in the middle of the screen; this one
  // frames a pane top right, where the floating pane had closed. Numbers from its render's plan.
  const camFrom = { s: 1.933606803401701, tx: -1957.746873436719, ty: -1479.5837918959483 };
  const samples = [{ t: 0, cam: { s: 1.9336068034017009, tx: -3585.050125062531, ty: -4.514257128564431 }, target: { x: 3231.128404669261, y: 468.3268482490273, w: 549.105058365759, h: 28.949416342412444 }, seen: true }];
  const flags = P.checkGlide(samples, camFrom);
  assert.deepEqual(flags.map((x) => [x.rule, x.severity]), [['glide-off-target', 'error']]);
  assert.ok(P.checkPlan(samples, { camFrom }).some((x) => x.rule === 'glide-off-target'));
  // a glide that starts with the target in view (a zoom out in the same pane) passes
  const inView = [{ t: 0, cam: { s: 1.6, tx: -1000, ty: -800 }, target: { x: 1000, y: 900, w: 500, h: 36 } }];
  assert.deepEqual(P.checkGlide(inView, { s: 1.95, tx: -1300, ty: -1000 }), []);
  // no glide, nothing to check
  assert.deepEqual(P.checkGlide(samples, undefined), []);
});

test('small-panel: a small framed pane with only the base dim around it', () => {
  const s = (frameDim) => [{ t: 0, cam: { s: 2, tx: 0, ty: 0 }, target: { x: 0, y: 0, w: 10, h: 10 }, frame: { x: 0, y: 0, w: 1000, h: 600 }, ...(frameDim ? { frameDim } : {}) }];
  assert.deepEqual(P.checkPanel(s()).map((x) => x.rule), ['small-panel']);
  assert.deepEqual(P.checkPanel(s(0.9)), []);
  // a pane that fills most of the view is fine with the base dim
  const big = [{ t: 0, cam: { s: 1, tx: 0, ty: 0 }, target: { x: 0, y: 0, w: 10, h: 10 }, frame: { x: 0, y: 0, w: 3600, h: 2000 } }];
  assert.deepEqual(P.checkPanel(big), []);
});

// ---- choppy source ----

test('picturesPerSec: counts distinct pictures, choppyEvidence flags under one a second', () => {
  // 90 frames at 30 fps = 3 s; a new picture every 45 frames (1.5 s) = 1 change at 1.5 s; use 2 changes
  const slow = gray(Array.from({ length: 90 }, (_, k) => 30 + Math.floor(k / 30) * 100));
  const r = E.picturesPerSec(slow, 3);
  assert.equal(r.changes, 2);
  assert.ok(Math.abs(r.perSec - 2 / 3) < 1e-9);
  assert.match(E.choppyEvidence(r), /0\.67 distinct pictures a second/);
  // a picture that changes every frame is fine
  const fast = gray(Array.from({ length: 90 }, (_, k) => 20 + (k % 2 ? 100 : 0) + k));
  assert.equal(E.choppyEvidence(E.picturesPerSec(fast, 3)), null);
  // exactly the threshold passes
  assert.equal(E.choppyEvidence({ changes: 3, seconds: 3, perSec: DEFAULT_QA.source.minPicturesPerSec }), null);
});

test('choppyEvidence leaves out still beats (stuck covers them) and beats too short to count', () => {
  assert.equal(E.choppyEvidence(E.picturesPerSec(gray(run(90, 30)), 3)), null);
  assert.equal(E.choppyEvidence({ changes: 1, seconds: DEFAULT_QA.source.choppyMinSec - 0.1, perSec: 0.5 }), null);
  assert.ok(E.choppyEvidence({ changes: 1, seconds: DEFAULT_QA.source.choppyMinSec, perSec: 0.5 }));
});

test('heldOnScreen finds the held label in the OCR lines, ignoring case and punctuation', () => {
  const samples = [{ lines: [{ text: 'COUNT 000' }] }, { lines: [{ text: 'Round done!' }] }];
  assert.equal(E.heldOnScreen('round done', samples), true);
  assert.equal(E.heldOnScreen('Run failed', samples), false);
  assert.equal(E.heldOnScreen('', samples), false);
  assert.equal(E.heldOnScreen(undefined, samples), false);
});

// ---- still pictures ----

/** 10x10 frames; `moving(k)` says how many pixels (of 100) are lit in frame k, so a blinking figure is a few pixels toggling. */
const spriteClip = (frames, lit, fps = 30) => {
  const n = 100;
  const buf = new Uint8Array(frames * n);
  for (let k = 0; k < frames; k++) buf.fill(200, k * n, k * n + lit(k));
  return { buf, n, count: frames, w: 10, h: 10, fps };
};
const blinking = (frames) => spriteClip(frames, (k) => (k % 2 ? 3 : 0)); // 3% of the picture toggles
const scrolling = (frames) => spriteClip(frames, (k) => (k * 7) % 100); // the whole picture changes

test('stillStretch: a blinking figure in place is still, a changing picture is not', () => {
  const still = E.stillStretch(blinking(300), 0, 300);
  assert.ok(still.sec > 8, `still for ${still.sec}`);
  assert.ok(still.share <= DEFAULT_QA.stillPicture.area);
  assert.equal(E.stillStretch(scrolling(300), 0, 300).sec, 0);
});

test('stillVerdict: a moving artifact beat passes, a still one is an error', () => {
  const beat = { len: 10, shows: 'artifact' };
  assert.equal(E.stillVerdict(beat, E.stillStretch(scrolling(300), 0, 300), false), null);
  const v = E.stillVerdict(beat, E.stillStretch(blinking(300), 0, 300), false);
  assert.equal(v.severity, 'error');
  assert.match(v.evidence, /still for/);
  assert.equal(E.stillVerdict({ len: 10, shows: 'person' }, E.stillStretch(blinking(300), 0, 300), false).severity, 'error');
  // a still stretch of exactly the limit is let through
  assert.equal(E.stillVerdict(beat, { sec: DEFAULT_QA.stillPicture.maxSec, t: 0, share: 0 }, false), null);
});

test('stillVerdict: a held beat passes when its label is on screen, fails when it is not', () => {
  const still = E.stillStretch(blinking(300), 0, 300);
  const beat = { len: 10, shows: 'artifact', held: 'Room cleared' };
  assert.equal(E.stillVerdict(beat, still, true), null);
  const v = E.stillVerdict(beat, still, false);
  assert.equal(v.severity, 'error');
  assert.match(v.evidence, /Room cleared/);
});

test('stillVerdict: a short silent reveal may hold, a long or voiced one may not', () => {
  const still = { sec: 3.6, t: 0, share: 0 };
  assert.equal(E.stillVerdict({ len: 4, shows: 'artifact', peak: 'reveal', voice: '' }, still, false), null);
  assert.equal(E.stillVerdict({ len: 4, shows: 'artifact', peak: 'reveal', voice: 'Look.' }, still, false).severity, 'error');
  assert.equal(E.stillVerdict({ len: DEFAULT_QA.stillPicture.revealHoldMaxSec + 1, shows: 'artifact', peak: 'reveal' }, still, false).severity, 'error');
  assert.equal(E.stillVerdict({ len: 4, shows: 'artifact', peak: 'joke' }, still, false).severity, 'error');
});

test('stillVerdict: a long still card is a warning, a short one or a moving one is fine', () => {
  const longStill = E.stillStretch(blinking(300), 0, 300);
  const w = E.stillVerdict({ len: 10, shows: 'card' }, longStill, false);
  assert.equal(w.severity, 'warn');
  assert.match(w.evidence, /long still card/);
  assert.equal(E.stillVerdict({ len: 10, shows: 'explain' }, longStill, false).severity, 'warn');
  assert.equal(E.stillVerdict({ len: 5, shows: 'card' }, E.stillStretch(blinking(150), 0, 150), false), null);
  assert.equal(E.stillVerdict({ len: 10, shows: 'card' }, E.stillStretch(scrolling(300), 0, 300), false), null);
  // untagged and process beats are not judged
  assert.equal(E.stillVerdict({ len: 10, shows: 'process' }, longStill, false), null);
  assert.equal(E.stillVerdict({ len: 10 }, longStill, false), null);
});

test('pane-flicker: a pane frame that is in some samples of a shot and not in others', () => {
  const frame = { x: 0, y: 0, w: 1155, h: 1080 };
  const at = (t, f) => ({ t, cam: { s: 1.41, tx: -787, ty: -222 }, target: { x: 723, y: 478, w: 337, h: 126 }, ...(f ? { frame: f, frameDim: 0.7 } : {}) });
  // the real glitch: the last sample alone has a frame, and the rest of the picture goes flat dark
  const popped = [at(0), at(0.5), at(1), at(1.5), at(2), at(2.5), at(3), at(3.5, frame)];
  const flags = P.checkPaneFlicker(popped);
  assert.deepEqual(flags.map((x) => [x.rule, x.severity, x.t]), [['pane-flicker', 'error', 3.5]]);
  assert.ok(P.checkPlan(popped).some((x) => x.rule === 'pane-flicker'));
  // a pane that is there the whole shot, or never, is fine
  assert.deepEqual(P.checkPaneFlicker([at(0, frame), at(0.5, frame), at(1, frame)]), []);
  assert.deepEqual(P.checkPaneFlicker([at(0), at(0.5), at(1)]), []);
});

test('lintOutlines on HyperFrames scene sources: an outlined <text> and a text stroke are found, a masked one is not, and the real scenes are clean', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-lint-hf-'));
  const mk = (name, code) => {
    fs.mkdirSync(path.join(dir, name), { recursive: true });
    fs.writeFileSync(path.join(dir, name, 'scene.mjs'), code);
  };
  mk('Bad', 'export const html = `<svg>\n<text x="0" fill="none" stroke="red" stroke-width="12">04</text></svg>\n<span style="color:transparent;-webkit-text-stroke:8px red">x</span>`\n');
  mk('Good', 'export const html = `<text x="0" fill="none" stroke="red" mask="url(#cut)">04</text>`\n');
  const hfDir = dir;
  const bad = G.lintOutlines(G.outlineSources({ composition: 'Bad', engine: 'hyperframes' }, { hfDir }));
  assert.deepEqual(bad.map((h) => `${h.file}:${h.line}`), ['scene.mjs:2', 'scene.mjs:3']);
  assert.deepEqual(G.lintOutlines(G.outlineSources({ composition: 'Good', engine: 'hyperframes' }, { hfDir })), []);
  fs.rmSync(dir, { recursive: true });
  const real = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'motion', 'hf');
  for (const comp of ['Card', 'Lines', 'Quote', 'Picture', 'Doodle', 'Deck', 'Notes', 'StandIn']) {
    const files = G.outlineSources({ composition: comp, engine: 'hyperframes' }, { hfDir: real });
    assert.ok(files.some((f) => f.endsWith('scene.mjs')) && !files.some((f) => f.endsWith('.woff2')), comp);
    assert.deepEqual(G.lintOutlines(files), [], comp);
  }
});

test('outlineSources: a shot reads its scene folder, whatever engine it names', () => {
  const real = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'motion');
  const hf = G.outlineSources({ composition: 'Quote' }, { hfDir: path.join(real, 'hf') });
  assert.ok(hf.some((f) => f.endsWith(path.join('hf', 'Quote', 'scene.mjs'))));
  const old = G.outlineSources({ composition: 'Quote', engine: 'remotion' }, { hfDir: path.join(real, 'hf') });
  assert.deepEqual(old, hf);
});

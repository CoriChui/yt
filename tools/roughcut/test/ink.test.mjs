import assert from 'node:assert/strict';
import test from 'node:test';

import { runs, snapToInk } from '../lib/ink.mjs';

// A 400 x 100 frame: dark background, a one-pixel pane border at x 90, and three words on one line
// (glyph rows 44-55): "ab" at 100-116, "cd" at 130-146, "ef" at 160-176. Letters are 7 px wide with a
// 3 px gap; words are 13 px apart. A second line sits below at rows 62-73.
function frame() {
  const W = 400;
  const H = 100;
  const g = new Uint8Array(W * H).fill(20);
  const fill = (x0, x1, y0, y1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * W + x] = 200;
  };
  fill(90, 91, 0, 100);
  for (const w of [100, 130, 160]) {
    fill(w, w + 7, 44, 56);
    fill(w + 10, w + 17, 44, 56);
    fill(w, w + 7, 62, 74);
    fill(w + 10, w + 17, 62, 74);
  }
  return { g, W, H };
}

test('runs joins short gaps', () => {
  assert.deepEqual(runs([1, 1, 0, 1, 0, 0, 0, 1].map(Boolean), 1), [
    [0, 3],
    [7, 7],
  ]);
});

test('snapToInk moves loose edges to the word boundaries and keeps the pane border out', () => {
  const { g, W, H } = frame();
  // OCR said "cd" starts a little left (inside the gap) and the box runs into "ef"
  const b = snapToInk(g, W, H, [124 / W, 42 / H, 41 / W, 20 / H]);
  assert.deepEqual(
    b.map((v, i) => Math.round(v * (i % 2 ? H : W))),
    [130, 44, 17, 12],
  );
  // a box that starts at the border: the border is too thin to count as a word
  const a = snapToInk(g, W, H, [89 / W, 42 / H, 30 / W, 20 / H]);
  assert.equal(Math.round(a[0] * W), 100);
});

test('snapToInk leaves the box alone where there is no text', () => {
  const { g, W, H } = frame();
  const box = [300 / W, 10 / H, 40 / W, 20 / H];
  assert.deepEqual(snapToInk(g, W, H, box), box);
});


test('coverOf takes the background color and stops at a pane border', async () => {
  const { coverOf } = await import('../lib/ink.mjs');
  const W = 300;
  const H = 60;
  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) rgb.set([30, 31, 46], i * 3);
  for (let y = 0; y < H; y++) rgb.set([160, 220, 160], (y * W + 20) * 3); // a pane border at x 20
  for (let y = 20; y < 30; y++) for (let x = 60; x < 200; x++) rgb.set([200, 200, 200], (y * W + x) * 3); // text
  const { box, color } = coverOf(rgb, W, H, [0, 10 / H, 250 / W, 30 / H]);
  assert.equal(color, '#1e1f2e');
  assert.equal(Math.round(box[0] * W), 24);
  assert.equal(Math.round((box[0] + box[2]) * W), 250);
});

test('inkSpan follows the words past the box and stops at a pane border', async () => {
  const { inkSpan } = await import('../lib/ink.mjs');
  const W = 400;
  const H = 40;
  const g = new Uint8Array(W * H).fill(20);
  // letters: 7 px of ink, 3 px apart
  const fill = (x0, x1) => { for (let y = 10; y < 30; y++) for (let x = x0; x < x1; x++) if (x1 - x0 < 3 || (x - x0) % 10 < 7) g[y * W + x] = 200; };
  fill(20, 97); // the words OCR saw
  fill(115, 157); // the words it dropped, one space on
  for (let y = 0; y < H; y++) g[y * W + 175] = 200; // a pane border, top to bottom
  fill(185, 230); // the next pane's text
  const [a, b] = inkSpan(g, W, H, [20 / W, 6 / H, 77 / W, 28 / H]);
  assert.equal(Math.round(a * W), 20);
  assert.equal(Math.round(b * W), 157);
});

test('inkSpan does not follow a horizontal frame line', async () => {
  const { inkSpan } = await import('../lib/ink.mjs');
  const W = 400;
  const H = 40;
  const g = new Uint8Array(W * H).fill(20);
  for (let x = 0; x < W; x++) for (let y = 19; y < 21; y++) g[y * W + x] = 200; // the pane's top line
  for (let y = 10; y < 30; y++) for (let x = 100; x < 160; x++) if ((x - 100) % 10 < 7) g[y * W + x] = 200; // its title
  const [a, b] = inkSpan(g, W, H, [100 / W, 6 / H, 60 / W, 28 / H]);
  assert.deepEqual([Math.round(a * W), Math.round(b * W)], [100, 160]);
});

test('paneOf finds the borders on both sides of the text', async () => {
  const { paneOf } = await import('../lib/ink.mjs');
  const W = 400;
  const H = 100;
  const g = new Uint8Array(W * H).fill(20);
  for (let y = 0; y < H; y++) { g[y * W + 50] = 200; g[y * W + 300] = 200; } // two borders
  for (let x = 0; x < W; x++) g[90 * W + x] = 200; // a status bar line across everything
  for (let y = 40; y < 50; y++) for (let x = 100; x < 160; x++) if ((x - 100) % 10 < 7) g[y * W + x] = 200;
  const [a, b] = paneOf(g, W, H, [100 / W, 40 / H, 60 / W, 10 / H], 0.2);
  assert.deepEqual([Math.round(a * W), Math.round(b * W)], [51, 300]);
  // another pane covers the right border above the line: the rows below still show it
  for (let y = 0; y < 38; y++) for (let x = 280; x < 330; x++) g[y * W + x] = 20;
  assert.deepEqual(paneOf(g, W, H, [100 / W, 40 / H, 60 / W, 10 / H], 0.2).map((v) => Math.round(v * W)), [51, 300]);
});

test('regionOf finds the floating pane around the text', async () => {
  const { regionOf } = await import('../lib/ink.mjs');
  const W = 400;
  const H = 200;
  const g = new Uint8Array(W * H).fill(20);
  // a floating pane: x 50..300, y 60..150 (one-pixel lines), with a line of text inside
  for (let x = 50; x <= 300; x++) { g[60 * W + x] = 200; g[150 * W + x] = 200; }
  for (let y = 60; y <= 150; y++) { g[y * W + 50] = 200; g[y * W + 300] = 200; }
  for (let y = 100; y < 110; y++) for (let x = 80; x < 160; x++) if ((x - 80) % 10 < 7) g[y * W + x] = 200;
  const r = regionOf(g, W, H, [80 / W, 100 / H, 80 / W, 10 / H]);
  assert.deepEqual([Math.round(r[0] * W), Math.round(r[1] * H), Math.round(r[2] * W), Math.round(r[3] * H)], [51, 61, 300, 150]);
});

test('paneOf finds no pane in a busy picture (bars of colour, no quiet background)', async () => {
  const { paneOf, regionOf } = await import('../lib/ink.mjs');
  const W = 600;
  const H = 300;
  // six bars of different grays, no one of them a background; text-like stems on top of them
  const bars = [76, 150, 226, 29, 105, 179];
  const g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = bars[Math.floor(x / 100)];
  for (let y = 100; y < 180; y++) for (let x = 200; x < 400; x++) g[y * W + x] = (x - 200) % 9 < 3 ? 255 : 90; // lettering on a label
  for (let y = 100; y < 180; y++) { g[y * W + 411] = 255; g[y * W + 412] = 255; } // a stem just right of the box
  const box = [200 / W, 100 / H, 190 / W, 80 / H];
  assert.deepEqual(paneOf(g, W, H, box), [0, 1], 'no pane border in a picture with no background');
  assert.deepEqual(regionOf(g, W, H, box), [0, 0, 1, 1]);
});

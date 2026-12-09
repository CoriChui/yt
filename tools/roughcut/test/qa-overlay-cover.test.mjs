// overlay-covers-footage: text cards that cover a big share of the frame for long, over footage. Read from the rendered
// picture. Fixtures are 10 s clips (320x180) cut from the owner's round 2 test of the RA2 video: cards-old (the rejected
// cards, each up 4 to 7 s) and quick (the accepted direction: a camera push and short labels).
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { checkCover, coverShare, coverVerdict, hasFootage, videoCover } from '../lib/qa-overlay-cover.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (n) => path.join(here, 'fixtures', 'overlay-cover', n);
const th = DEFAULT_QA.overlayCover;
const W = 320;
const H = 180;
const footage = () => { const g = new Uint8Array(W * H); for (let i = 0; i < g.length; i++) g[i] = 120 + ((i * 7) % 90); return g; };
const card = (g, x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) g[y * W + x] = 32; return g; };

test('the settings are in config and the rule is a known one', () => {
  assert.equal(typeof th, 'object');
  assert.ok(RULES.includes('overlay-covers-footage'));
});

test('coverShare: bright footage is 0, a flat dark card counts by its area, a speck does not', () => {
  assert.equal(coverShare(footage(), W, H, th), 0);
  // 100 x 90 card is 15.6% of the frame (a 10 px grid snaps to 100 x 90)
  const one = coverShare(card(footage(), 20, 90, 100, 90), W, H, th);
  assert.ok(Math.abs(one - 0.15625) < 0.01, String(one));
  // two cards
  const two = coverShare(card(card(footage(), 10, 70, 150, 110), 170, 70, 150, 110), W, H, th);
  assert.ok(two > 0.5 && two < 0.6, String(two));
  // a dark tree-sized patch under the minimum block is footage, not a card
  assert.equal(coverShare(card(footage(), 100, 100, 30, 20), W, H, th), 0);
});

test('a card with a few lines of bright text still counts as a card', () => {
  const g = card(footage(), 20, 60, 140, 120);
  for (let y = 70; y < 170; y += 20) for (let x = 30; x < 120; x++) for (let k = 0; k < 4; k++) g[(y + k) * W + x] = 230;
  assert.ok(coverShare(g, W, H, th) > 0.25);
});

test('coverVerdict: how long a stretch covers, and how much of the shot', () => {
  const at4 = (list) => list.map((c) => ({ cover: c }));
  const v = coverVerdict(at4([...Array(8).fill(0.05), ...Array(16).fill(0.4), ...Array(8).fill(0.05)]), 4, th);
  assert.equal(v.longestSec, 4);
  assert.equal(v.coveredShare, 0.5);
  assert.equal(v.clearShare, 0.5);
});

test('checkCover: a long hold, or most of the shot, is a warning; short labels pass', () => {
  const rows = (cover, fps = 4) => cover.map((c) => ({ cover: c }));
  const hold = checkCover({ beat: 3, sec: 10, ...coverVerdict(rows([...Array(8).fill(0), ...Array(16).fill(0.4), ...Array(16).fill(0)]), 4, th) }, th);
  assert.deepEqual(hold.map((f) => [f.rule, f.severity, f.beat]), [['overlay-covers-footage', 'warn', 3]]);
  assert.match(hold[0].evidence, /4\.0 s/);
  // three labels of 1 s each in 10 s
  const labels = [];
  for (let i = 0; i < 3; i++) labels.push(...Array(4).fill(0.4), ...Array(8).fill(0.02));
  assert.deepEqual(checkCover({ beat: 3, sec: 9, ...coverVerdict(rows(labels), 4, th) }, th), []);
  // up most of the shot in short pieces
  const most = [];
  for (let i = 0; i < 4; i++) most.push(...Array(8).fill(0.4), ...Array(4).fill(0));
  const f = checkCover({ beat: 2, sec: 12, ...coverVerdict(rows(most), 4, th) }, th);
  assert.equal(f.length, 1);
  assert.match(f[0].evidence, /67%/);
});

test('a shot shorter than the minimum is not judged', () => {
  const v = coverVerdict(Array(8).fill({ cover: 0.5 }), 4, th);
  assert.deepEqual(checkCover({ ...v, beat: 1, sec: 1.5 }, th), []);
});

test('fixture: the rejected cards draft flags, the camera push with labels passes', () => {
  const old = videoCover(fx('cards-old-10s.mp4'), th);
  const flags = checkCover({ beat: 1, ...old }, th);
  assert.equal(flags.length, 1, JSON.stringify(old));
  assert.ok(old.longestSec >= 6, `longest ${old.longestSec}`);
  assert.ok(old.coveredShare > 0.6, `covered ${old.coveredShare}`);
  const quick = videoCover(fx('quick-10s.mp4'), th);
  assert.deepEqual(checkCover({ beat: 1, ...quick }, th), []);
  assert.equal(quick.coveredShare, 0);
  assert.ok(quick.maxCover < 0.15, `max ${quick.maxCover}`);
});

test('only a shot that carries footage is read', () => {
  assert.equal(hasFootage({ props: { video: 'file:/x/r1.mp4' } }), true);
  assert.equal(hasFootage({ props: { rows: [{ media: 'file:/x/a.mov' }] } }), true);
  assert.equal(hasFootage({ props: { text: 'hello', image: 'file:/x/a.png' } }), false);
  assert.equal(hasFootage(null), false);
});

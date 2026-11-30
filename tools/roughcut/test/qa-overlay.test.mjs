// The beat overlay track (kinetic type cards, ProRes 4444 with alpha): blank stretches, clipping, title-safe area and timing
// against the beat. The sampler reads the alpha plane with ffmpeg's bbox filter on a tiny generated card.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { boxesFromLog, checkOverlay, sampleOverlay, typeBoxInFrame } from '../lib/qa-overlay.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { DEFAULT_QA } from '../lib/qa-config.mjs';

const th = { ...DEFAULT_QA.overlay };
const W = 1000;
const H = 500;
const mid = { x1: 300, x2: 700, y1: 200, y2: 300 };
// one sample every 0.25 s from t = 0, each with a box or null
const run = (boxes) => boxes.map((box, i) => ({ t: i * 0.25, box }));
const rulesOf = (flags) => flags.map((f) => f.rule);
const base = { width: W, height: H, at: 1, beatSec: 6, cardSec: 2 };

test('the settings are in config and every rule name is a known one', () => {
  assert.equal(typeof DEFAULT_QA.overlay, 'object');
  for (const r of ['overlay-blank', 'overlay-clipped', 'overlay-outside-safe', 'overlay-timing', 'overlay-size']) assert.ok(RULES.includes(r), r);
});

test('a card that shows type inside the safe area, within its beat, has no flags', () => {
  assert.deepEqual(checkOverlay({ ...base, samples: run(Array(8).fill(mid)) }, th), []);
});

test('a card with no alpha anywhere is a blank error', () => {
  const f = checkOverlay({ ...base, samples: run(Array(8).fill(null)) }, th);
  assert.deepEqual(f.map((x) => [x.rule, x.severity]), [['overlay-blank', 'error']]);
  assert.match(f[0].evidence, /nothing at all/);
});

test('a blank stretch in the middle of a card is an error, with its timeline time', () => {
  const s = run([mid, mid, null, null, null, null, mid, mid]);
  const f = checkOverlay({ ...base, samples: s }, th);
  assert.deepEqual(rulesOf(f), ['overlay-blank']);
  assert.match(f[0].evidence, /blank for 1\.0 s/);
  // timeline time = beat start + at + t; the card starts 1 s into the beat, the blank 0.5 s into the card
  assert.equal(f[0].t, 1.5);
});

test('a short blank dip is not a flag', () => {
  assert.deepEqual(checkOverlay({ ...base, samples: run([mid, mid, null, mid, mid, mid, mid, mid]) }, th), []);
});

test('type that touches the frame edge on many samples is clipped; one passing touch is not', () => {
  const edge = { x1: 0, x2: 400, y1: 200, y2: 300 };
  const many = checkOverlay({ ...base, samples: run([edge, edge, edge, mid, mid, mid, mid, mid]) }, th);
  assert.deepEqual(rulesOf(many), ['overlay-clipped']);
  assert.equal(many[0].severity, 'error');
  assert.match(many[0].evidence, /left/);
  const once = checkOverlay({ ...base, samples: run([edge, mid, mid, mid, mid, mid, mid, mid]) }, th);
  assert.deepEqual(once, []);
  const right = { x1: 600, x2: W - 1, y1: 200, y2: 300 };
  assert.match(checkOverlay({ ...base, samples: run(Array(8).fill(right)) }, th)[0].evidence, /right/);
});

test('type outside the title-safe margin but off the edge is a warning, not a clipping error', () => {
  const out = { x1: 20, x2: 400, y1: 200, y2: 300 };
  const f = checkOverlay({ ...base, samples: run(Array(8).fill(out)) }, th);
  assert.deepEqual(f.map((x) => [x.rule, x.severity]), [['overlay-outside-safe', 'warn']]);
  assert.match(f[0].evidence, /left/);
});

test('a card that starts after its beat ends, or runs past it, is a timing flag', () => {
  const s = run(Array(8).fill(mid));
  const late = checkOverlay({ ...base, at: 7, samples: s }, th);
  assert.deepEqual(rulesOf(late), ['overlay-timing']);
  assert.match(late[0].evidence, /starts at 7\.0 s, after the beat ends/);
  const past = checkOverlay({ ...base, at: 5, samples: s }, th);
  assert.deepEqual(rulesOf(past), ['overlay-timing']);
  assert.match(past[0].evidence, /runs 1\.0 s past the beat/);
});

test('type that appears long after the card starts, or leaves long before it ends, is a timing flag', () => {
  const lead = checkOverlay({ ...base, samples: run([null, null, null, null, mid, mid, mid, mid]) }, th);
  assert.deepEqual(rulesOf(lead), ['overlay-timing']);
  assert.match(lead[0].evidence, /first shows 1\.0 s into the card/);
  const tail = checkOverlay({ ...base, samples: run([mid, mid, mid, mid, null, null, null, null]) }, th);
  assert.deepEqual(rulesOf(tail), ['overlay-timing']);
  assert.match(tail[0].evidence, /gone for the last/);
});

test('a card whose picture size differs from the frame is a size warning', () => {
  const f = checkOverlay({ ...base, width: 1920, height: 1080, frameWidth: 3840, frameHeight: 2160, samples: run(Array(8).fill(mid)) }, th);
  assert.deepEqual(rulesOf(f), ['overlay-size']);
  assert.match(f[0].evidence, /1920x1080.*3840x2160/);
});

test('boxesFromLog reads one box per frame, null where bbox found nothing', () => {
  const log = [
    '[Parsed_bbox_1 @ 0x1] n:0 pts:0 pts_time:0',
    '[Parsed_bbox_1 @ 0x1] n:1 pts:1 pts_time:0.25 x1:100 x2:299 y1:50 y2:149 w:200 h:100 crop=200:100:100:50 drawbox=100:50:200:100',
    'noise line',
  ].join('\n');
  assert.deepEqual(boxesFromLog(log), [{ t: 0, box: null }, { t: 0.25, box: { x1: 100, x2: 299, y1: 50, y2: 149 } }]);
});

const has = (b) => spawnSync(b, ['-version']).status === 0;
test('sampleOverlay reads a real alpha card: size, length and where the type is', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 60000 }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-qa-overlay-')));
  const card = path.join(dir, 'card.mov');
  const g = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', "color=c=black@0:s=320x180:r=10:d=2,format=rgba,drawbox=x=100:y=60:w=120:h=40:color=white@1:t=fill:replace=1:enable='between(t,0.5,1.5)'", '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', card]);
  assert.equal(g.status, 0, String(g.stderr));
  const r = sampleOverlay(card, { fps: 10, alpha: 16 });
  assert.equal(r.width, 320);
  assert.equal(r.height, 180);
  assert.ok(Math.abs(r.sec - 2) < 0.15, `sec ${r.sec}`);
  assert.equal(r.samples.length, 20);
  const shown = r.samples.filter((s) => s.box);
  assert.ok(shown.length >= 9 && shown.length <= 11, `shown ${shown.length}`);
  assert.deepEqual(shown[0].box, { x1: 100, x2: 219, y1: 60, y2: 99 });
  assert.ok(Math.abs(shown[0].t - 0.5) < 0.11);
});

test('yt cut qa reads a beat overlay card: a card cut off at the edge is an error on its beat, a clean one is not', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 120000 }, async () => {
  const { project, gate, only } = await import('./qa-rules-helpers.mjs');
  const { ffFixture } = await import('../../core/test/ff-fixture.mjs');
  const p = project();
  const mk = (name, x) => {
    const f = path.join(p.root, name);
    ffFixture(['-f', 'lavfi', '-i', `color=c=black@0:s=320x180:r=10:d=2,format=rgba,drawbox=x=${x}:y=60:w=120:h=40:color=white@1:t=fill:replace=1`, '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', f]);
    return f;
  };
  const raw = JSON.parse(fs.readFileSync(p.file, 'utf8'));
  raw.media.OK = mk('ok.mov', 100);
  raw.media.EDGE = mk('edge.mov', 0);
  raw.beats[0].overlay = { src: 'OK', at: 0.5 };
  raw.beats[1].overlay = { src: 'EDGE', at: 0.5 };
  p.write(raw);
  const r = await gate(p);
  assert.deepEqual(only(r, 'overlay-clipped').map((f) => [f.beat, f.severity]), [[2, 'error']]);
  assert.match(only(r, 'overlay-clipped')[0].evidence, /left/);
  assert.deepEqual(r.flags.filter((f) => f.beat === 1 && /^overlay-/.test(f.rule)), []);
});

// A scrim (a soft full-width gradient behind the type so it reads over footage) reaches the frame edges by design. The box
// of everything visible then touches the edge although the type does not: the clipping and safe-area checks read the type's
// own box (typeBox, from the sharp edges of the alpha plane), and fall back to the whole box when a sample has none.
test('a scrim that reaches the frame edge is not clipping when the type itself sits inside the margins', () => {
  const scrim = { x1: 0, x2: W - 1, y1: 250, y2: H - 1 };
  const samples = Array(8).fill(null).map((_, i) => ({ t: i * 0.25, box: scrim, typeBox: mid }));
  assert.deepEqual(checkOverlay({ ...base, samples }, th), []);
});

test('a card with only a scrim and no type edges raises no clipping flag', () => {
  const scrim = { x1: 0, x2: W - 1, y1: 250, y2: H - 1 };
  const samples = Array(8).fill(null).map((_, i) => ({ t: i * 0.25, box: scrim, typeBox: null }));
  assert.deepEqual(checkOverlay({ ...base, samples }, th), []);
});

test('type that touches the edge is still clipped when the card also has a scrim', () => {
  const scrim = { x1: 0, x2: W - 1, y1: 250, y2: H - 1 };
  const edge = { x1: 0, x2: 400, y1: 200, y2: 300 };
  const samples = Array(8).fill(null).map((_, i) => ({ t: i * 0.25, box: scrim, typeBox: edge }));
  const f = checkOverlay({ ...base, samples }, th);
  assert.deepEqual(rulesOf(f), ['overlay-clipped']);
  assert.match(f[0].evidence, /left/);
});

test('boxesFromLog pairs the whole-card box with the type box when the log has two bbox filters', () => {
  const log = [
    '[Parsed_bbox_2 @ 0x1] n:0 pts:0 pts_time:0 x1:0 x2:999 y1:250 y2:499 w:1000 h:250',
    '[Parsed_bbox_9 @ 0x2] n:0 pts:0 pts_time:0 x1:300 x2:699 y1:200 y2:299 w:400 h:100',
    '[Parsed_bbox_2 @ 0x1] n:1 pts:1 pts_time:0.25 x1:0 x2:999 y1:250 y2:499 w:1000 h:250',
    '[Parsed_bbox_9 @ 0x2] n:1 pts:1 pts_time:0.25',
  ].join('\n');
  assert.deepEqual(boxesFromLog(log), [
    { t: 0, box: { x1: 0, x2: 999, y1: 250, y2: 499 }, typeBox: { x1: 300, x2: 699, y1: 200, y2: 299 } },
    { t: 0.25, box: { x1: 0, x2: 999, y1: 250, y2: 499 }, typeBox: null },
  ]);
});

test('yt cut qa reads a card with a full-width scrim: type inside the margins is clean, type cut at the edge is still an error', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 120000 }, async () => {
  const { project, gate, only } = await import('./qa-rules-helpers.mjs');
  const { ffFixture } = await import('../../core/test/ff-fixture.mjs');
  const p = project();
  // a bottom scrim, alpha 0 at mid height up to 200 at the bottom edge, and a white type box on top of it
  const mk = (name, x) => {
    const f = path.join(p.root, name);
    ffFixture(['-f', 'lavfi', '-i', `color=c=black@0:s=320x180:r=10:d=2,format=rgba,geq=r=0:g=0:b=0:a='200*max(0\\,(Y-90)/90)',drawbox=x=${x}:y=110:w=120:h=25:color=white@1:t=fill:replace=1`, '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', f]);
    return f;
  };
  const raw = JSON.parse(fs.readFileSync(p.file, 'utf8'));
  raw.media.OK = mk('scrim-ok.mov', 30);
  raw.media.EDGE = mk('scrim-edge.mov', 0);
  raw.beats[0].overlay = { src: 'OK', at: 0.5 };
  raw.beats[1].overlay = { src: 'EDGE', at: 0.5 };
  p.write(raw);
  const r = await gate(p);
  assert.deepEqual(only(r, 'overlay-clipped').map((f) => [f.beat, f.severity]), [[2, 'error']]);
  assert.deepEqual(r.flags.filter((f) => f.beat === 1 && /^overlay-/.test(f.rule)), []);
});

test('typeBoxInFrame puts a box read from the cropped plane back in frame coordinates; a side on the crop edge reaches the frame edge', () => {
  // frame 1000x500, band 10: the cropped plane is 980x480
  assert.deepEqual(typeBoxInFrame({ x1: 290, x2: 689, y1: 190, y2: 289 }, 1000, 500, 10), { x1: 300, x2: 699, y1: 200, y2: 299 });
  assert.deepEqual(typeBoxInFrame({ x1: 0, x2: 979, y1: 100, y2: 479 }, 1000, 500, 10), { x1: 0, x2: 999, y1: 110, y2: 499 });
});

test('a scrim that scales in a few pixels short of the frame edge is not type at the edge', { skip: !has('ffmpeg') && 'no ffmpeg', timeout: 60000 }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-qa-overlay-')));
  const card = path.join(dir, 'inset.mov');
  // 640x360, soft scrim ramp inset 3 px from every edge (as when a scrim scales in), type box well inside
  const g = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', "color=c=black@0:s=640x360:r=10:d=1,format=rgba,geq=r=0:g=0:b=0:a='if(between(X\\,3\\,636)*between(Y\\,3\\,356)\\,200*max(0\\,(Y-180)/180)\\,0)',drawbox=x=60:y=250:w=240:h=40:color=white@1:t=fill:replace=1", '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', card]);
  assert.equal(g.status, 0, String(g.stderr));
  const r = sampleOverlay(card, { fps: 10, alpha: 16 });
  const s = r.samples.find((x) => x.box);
  assert.ok(s.typeBox, 'type box');
  assert.ok(s.typeBox.x1 >= 50 && s.typeBox.x2 <= 310 && s.typeBox.y1 >= 240 && s.typeBox.y2 <= 300, JSON.stringify(s.typeBox));
});

test('typeBoxInFrame: a side on the crop edge reaches the frame edge only when the whole-card box does too', () => {
  // a label sliding out, 49 px short of the right edge of a 1000x500 frame, band 20: the plane crop ends at x=959
  const whole = { x1: 700, x2: 950, y1: 40, y2: 90 };
  assert.deepEqual(typeBoxInFrame({ x1: 690, x2: 959, y1: 30, y2: 69 }, 1000, 500, 20, whole), { x1: 710, x2: 950, y1: 50, y2: 89 });
  // the whole box does reach the edge: the type is cut off
  assert.deepEqual(typeBoxInFrame({ x1: 690, x2: 959, y1: 30, y2: 69 }, 1000, 500, 20, { ...whole, x2: 999 }), { x1: 710, x2: 999, y1: 50, y2: 89 });
});

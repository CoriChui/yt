// Look rules: one-stagger, linear-move, reference-distance (lib/qa-look.mjs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { blocks, linearMoves, moveSpeeds, oneStagger, referenceFlag, staggerSets, stripDistance } from '../lib/qa-look.mjs';
import { RULES } from '../lib/qa-waivers.mjs';

const W = 160;
const H = 90;
/** A gray clip of `count` frames at 30 fps; make(k) gives frame k. */
const clip = (count, make, fps = 30) => {
  const buf = new Uint8Array(count * W * H);
  for (let k = 0; k < count; k++) buf.set(make(k), k * W * H);
  return { buf, n: W * H, count, w: W, h: H, fps };
};
const flat = () => new Uint8Array(W * H).fill(30);
/** A bright box at x on a dark frame. */
const box = (x) => {
  const f = flat();
  for (let y = 30; y < 60; y++) for (let i = 0; i < 30; i++) f[y * W + Math.min(W - 1, x + i)] = 220;
  return f;
};
const texture = (shift = 0) => {
  const g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = 128 + 60 * Math.sin((x - shift) / 5 + y / 7) + 40 * Math.sin((x - shift) / 2.3 - y / 3.1);
  return g;
};

test('one-stagger: more than six siblings at equal gaps are flagged', () => {
  const eight = Array.from({ length: 8 }, (_, i) => ({ text: String(i), at: 0.5 + i * 0.08 }));
  const sets = staggerSets({ items: eight });
  assert.equal(sets.length, 1);
  assert.equal(sets[0].path, 'items');
  const f = oneStagger(sets[0].starts, { path: sets[0].path });
  assert.equal(f.rule, 'one-stagger');
  assert.match(f.evidence, /8 siblings in items start 0\.08 s apart/);
});

test('one-stagger: uneven gaps, six siblings or fewer, and a crowd with no timing pass', () => {
  assert.equal(oneStagger([0, 0.1, 0.25, 0.3, 0.52, 0.6, 0.9, 1.4]), null);
  assert.equal(oneStagger([0, 0.1, 0.2, 0.3, 0.4, 0.5]), null);
  assert.deepEqual(staggerSets({ rows: Array.from({ length: 9 }, (_, i) => ({ text: String(i) })) }), []);
});

test('one-stagger: a fixed stagger prop beside a long list counts as one gap for all', () => {
  const sets = staggerSets({ cards: { stagger: 0.1, list: Array.from({ length: 9 }, (_, i) => i) } });
  assert.equal(sets.length, 1);
  assert.equal(sets[0].path, 'cards.list');
  assert.ok(oneStagger(sets[0].starts, { path: sets[0].path }));
  assert.deepEqual(staggerSets({ stagger: 0.1, a: { list: Array.from({ length: 9 }, (_, i) => i) } }), [], 'the step must sit on the object that holds the list');
});

test('linear-move: a constant speed run is flagged, an eased one and a drift are not', () => {
  const fps = 6;
  const constant = linearMoves({ speeds: [0.2, 0.2, 0.21, 0.2, 0.19, 0.2], fps });
  assert.equal(constant.length, 1);
  assert.equal(constant[0].rule, 'linear-move');
  assert.match(constant[0].evidence, /constant 20% of the frame a second/);
  const eased = linearMoves({ speeds: [0.05, 0.2, 0.45, 0.5, 0.3, 0.1], fps });
  assert.deepEqual(eased, []);
  const drift = linearMoves({ speeds: [0.005, 0.005, 0.005, 0.005, 0.005, 0.005], fps });
  assert.deepEqual(drift, []);
  const short = linearMoves({ speeds: [0.2, 0.2, 0.2, null, 0.2, 0.2], fps });
  assert.deepEqual(short, []);
});

test('linear-move: measured from frames, a picture sliding at constant speed is found', () => {
  const g = clip(30, (k) => texture(k * 1.2));
  const sp = moveSpeeds(g, 0, g.count);
  const flags = linearMoves(sp);
  assert.equal(flags.length, 1, JSON.stringify(sp.speeds));
});

test('linear-move: a picture that is still gives no speeds above the limit', () => {
  const g = clip(30, () => texture(0));
  assert.deepEqual(linearMoves(moveSpeeds(g, 0, g.count)), []);
});

test('reference-distance: a scene like its strip passes, a different look is flagged', () => {
  const w = 64;
  const h = 36;
  const dark = new Uint8Array(w * h).fill(40);
  const strip = { w, h, frames: [{ at: 0, gray: dark }, { at: 0.5, gray: dark }, { at: 1, gray: dark }] };
  const near = [0, 0.5, 1].map((at) => ({ at, gray: new Uint8Array(w * h).fill(48), w, h }));
  const far = [0, 0.5, 1].map((at) => ({ at, gray: new Uint8Array(w * h).fill(230), w, h }));
  assert.equal(referenceFlag(stripDistance(strip, near), 'Quote'), null);
  const f = referenceFlag(stripDistance(strip, far), 'Quote');
  assert.equal(f.rule, 'reference-distance');
  assert.match(f.evidence, /Quote scene is 75% away/);
  assert.equal(blocks(dark, w, h, 16, 9).length, 144);
});

test('the look rules are known rule names with their settings in config', () => {
  for (const r of ['one-stagger', 'linear-move', 'reference-distance']) assert.ok(RULES.includes(r), r);
  assert.equal(DEFAULT_QA.look.provisional, true);
  assert.ok(!RULES.includes('dead-stretch'), 'the 4 s hold rule is gone');
  assert.equal(DEFAULT_QA.look.deadArea, undefined);
});

// ---- through the gate ----
import { cutStrip, readStrip, stripFile } from '../lib/ref-strip.mjs';
import { gate, only, project, skip, writeCardPreview, writePreview } from './qa-rules-helpers.mjs';

const oneCard = () => [{ scene: 'S1', label: 'Card', src: 'G', in: 0, dur: 6, type: 'graphic', evidence: 'render' }];

test('gate: a picture that pans at constant speed gets linear-move (warning), a still one does not', { skip, timeout: 180000 }, async () => {
  const p = project({ beats: oneCard() });
  // a smooth texture sliding left at 60 px a second
  const out = path.join(p.out, 'preview', 'cut-focus.mp4');
  const pan = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'nullsrc=s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-vf', "geq=lum='128+60*sin((X+T*60)/14+Y/17)+40*sin((X+T*60)/9-Y/12)':cb=128:cr=128,format=yuv420p", '-af', 'volume=-30dB', '-shortest', out]);
  assert.equal(pan.status, 0);
  const hit = only(await gate(p), 'linear-move');
  assert.deepEqual(hit.map((f) => [f.beat, f.severity]), [[1, 'warn']]);
  writePreview(p, 'null');
  assert.deepEqual(only(await gate(p), 'linear-move'), []);
});

test('gate: a motion shot with more than six equal-gap siblings gets one-stagger (warning), uneven gaps do not', { skip, timeout: 180000 }, async () => {
  const items = (gap) => Array.from({ length: 8 }, (_, i) => ({ text: `row ${i}`, at: 0.2 + i * gap(i) }));
  const motion = (gap) => ({ shots: [{ composition: 'Lines', beat: 1, props: { rows: items(gap) } }] });
  const p = project({ beats: oneCard(), motion: motion(() => 0.1) });
  writePreview(p, 'null');
  assert.deepEqual(only(await gate(p), 'one-stagger').map((f) => [f.beat, f.severity]), [[1, 'warn']]);
  const q = project({ beats: oneCard(), motion: motion((i) => 0.1 + (i % 3) * 0.07) });
  writePreview(q, 'null');
  assert.deepEqual(only(await gate(q), 'one-stagger'), []);
});

test('gate: the same one-stagger fault on a HyperFrames Deck is caught, and uneven gaps pass there too', { skip, timeout: 180000 }, async () => {
  const cards = (gap) => Array.from({ length: 8 }, (_, i) => ({ title: `c${i}`, at: 0.2 + i * gap(i) }));
  const motion = (gap) => ({ shots: [{ composition: 'Deck', engine: 'hyperframes', beat: 1, props: { cards: cards(gap) } }] });
  const p = project({ beats: oneCard(), motion: motion(() => 0.5) });
  writePreview(p, 'null');
  assert.deepEqual(only(await gate(p), 'one-stagger').map((f) => [f.beat, f.severity]), [[1, 'warn']]);
  const q = project({ beats: oneCard(), motion: motion((i) => 0.5 + (i % 3) * 0.25) });
  writePreview(q, 'null');
  assert.deepEqual(only(await gate(q), 'one-stagger'), []);
});

test('gate: a scene far from its reference strip gets reference-distance (warning); one like it, and a scene with no strip, do not', { skip, timeout: 180000 }, async () => {
  const refs = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-'));
  const p = project({ beats: oneCard(), motion: { shots: [{ composition: 'Lines', engine: 'remotion', beat: 1, props: {} }] }, video: { qa: { look: { refDir: refs } } } });
  writeCardPreview(p);
  assert.deepEqual(only(await gate(p), 'reference-distance'), [], 'no strip for the scene: nothing to compare');
  // a strip cut from the dark card itself is the same look
  const same = cutStrip(path.join(p.out, 'preview', 'cut-focus.mp4'), { scene: 'Lines', source: 'test render' });
  fs.writeFileSync(path.join(refs, 'lines.json'), JSON.stringify(same));
  assert.deepEqual(only(await gate(p), 'reference-distance'), []);
  // a white strip is not
  const white = { ...same, frames: same.frames.map((f) => ({ at: f.at, gray: Buffer.alloc(same.w * same.h, 240).toString('base64') })) };
  fs.writeFileSync(path.join(refs, 'lines.json'), JSON.stringify(white));
  const r = await gate(p);
  assert.deepEqual(only(r, 'reference-distance').map((f) => [f.beat, f.severity]), [[1, 'warn']]);
  assert.match(only(r, 'reference-distance')[0].evidence, /Lines scene is \d+% away/);
  assert.equal(readStrip(path.join(refs, 'lines.json')).frames.length, same.frames.length);
});

test('strips: a shot with no engine reads <scene>.hyperframes.json and an explicit remotion shot <scene>.json; both exist for the six strip scenes', () => {
  for (const scene of ['Deck', 'Doodle', 'Lines', 'Notes', 'Picture', 'Quote']) {
    const hf = stripFile(scene, { engine: 'hyperframes' });
    assert.equal(stripFile(scene), hf, `${scene}: no engine is HyperFrames`);
    const rm = stripFile(scene, { engine: 'remotion' });
    assert.ok(hf && hf.endsWith(`${scene.toLowerCase()}.hyperframes.json`), scene);
    assert.ok(rm && rm.endsWith(`${scene.toLowerCase()}.json`) && rm !== hf, scene);
    const strip = readStrip(hf);
    assert.ok(strip && strip.frames.length === 8, `${scene} strip reads`);
    assert.match(strip.source, /HyperFrames/, 'says it was cut from a HyperFrames render');
    // the 06 stage is flat #101010 (gray 16): the darkest gray of every strip, in some frame, is the stage
    const darkest = Math.min(...strip.frames.map((f) => Math.min(...f.gray)));
    assert.ok(darkest >= 14 && darkest <= 18, `${scene} strip darkest gray is ${darkest}`);
  }
  assert.equal(stripFile('Card', { engine: 'hyperframes' }), null, 'no strip, no check');
});

test('gate: a HyperFrames scene far from its HyperFrames strip gets reference-distance; one like it, and a Remotion shot beside it, do not', { skip, timeout: 180000 }, async () => {
  const refs = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-refs-hf-'));
  const hfShot = { composition: 'Lines', engine: 'hyperframes', beat: 1, props: {} };
  const p = project({ beats: oneCard(), motion: { shots: [hfShot] }, video: { qa: { look: { refDir: refs } } } });
  writeCardPreview(p);
  assert.deepEqual(only(await gate(p), 'reference-distance'), [], 'no strip for the scene: nothing to compare');
  const same = cutStrip(path.join(p.out, 'preview', 'cut-focus.mp4'), { scene: 'Lines', source: 'test render' });
  const white = { ...same, frames: same.frames.map((f) => ({ at: f.at, gray: Buffer.alloc(same.w * same.h, 240).toString('base64') })) };
  // a Remotion strip that is far off is not read for a HyperFrames shot
  fs.writeFileSync(path.join(refs, 'lines.json'), JSON.stringify(white));
  fs.writeFileSync(path.join(refs, 'lines.hyperframes.json'), JSON.stringify(same));
  assert.deepEqual(only(await gate(p), 'reference-distance'), []);
  // its own strip far off is flagged
  fs.writeFileSync(path.join(refs, 'lines.hyperframes.json'), JSON.stringify(white));
  const r = await gate(p);
  assert.deepEqual(only(r, 'reference-distance').map((f) => [f.beat, f.severity]), [[1, 'warn']]);
  assert.match(only(r, 'reference-distance')[0].evidence, /Lines scene is \d+% away/);
});

test('a waiver that still names the retired dead-stretch rule is not an error', async () => {
  const { checkWaivers } = await import('../lib/qa-waivers.mjs');
  assert.deepEqual(checkWaivers([{ n: 1, label: 'a', allow: ['dead-stretch'], why: 'a held title card' }]), []);
});

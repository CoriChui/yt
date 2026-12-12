// full-frame-flash, picture-loops-back, slow-mo-held-frames: small made-up videos (ffmpeg lavfi), and the pure parts on numbers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { checkFlash, colourMeans, flashBursts } from '../lib/qa-flash.mjs';
import { checkLoop, checkSlowHold, checkRepeatedFrames } from '../lib/qa-loop.mjs';
import { readPreview } from '../lib/qa-extra.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { gate, project, skip, only } from './qa-rules-helpers.mjs';

const ff = (a) => ffFixture(a);

test('the three rules are known rule names', () => {
  for (const r of ['full-frame-flash', 'picture-loops-back', 'slow-mo-held-frames']) assert.ok(RULES.includes(r), r);
});

const grey = (n, v) => Array.from({ length: n }, () => [v, v, v]);
const cfg = { fps: 30, window: 31, minDelta: 0.12, maxFrames: 6, skipStart: 0, skipEnd: 0 };

test('flashBursts finds a short jump in brightness and in one colour, and ignores a step, a fade and a burst cut off by the end', () => {
  const m = [...grey(40, 60), ...grey(3, 200), ...grey(40, 60), ...Array.from({ length: 2 }, () => [220, 40, 40]), ...grey(40, 60)];
  const hits = flashBursts(m, 0, m.length, cfg);
  assert.deepEqual(hits.map((h) => [h.k, h.frames, h.kind]), [[40, 3, 'bright'], [83, 2, 'hue']]);
  assert.equal(hits[1].channel, 'red');
  // a hard cut to another brightness stays changed for longer than a burst
  assert.deepEqual(flashBursts([...grey(40, 60), ...grey(40, 200)], 0, 80, cfg), []);
  // a slow fade
  assert.deepEqual(flashBursts(Array.from({ length: 90 }, (_, i) => [i * 2, i * 2, i * 2]), 0, 90, cfg), []);
  // a burst that runs into the end of the range
  assert.deepEqual(flashBursts([...grey(40, 60), ...grey(3, 200)], 0, 43, cfg), []);
});

test('checkFlash: one burst warns, repeated bursts are an error, flashOk lets it through', () => {
  const one = [...grey(60, 60), ...grey(3, 200), ...grey(60, 60)];
  const many = [...one, ...grey(3, 200), ...grey(60, 60)];
  const beat = { fps: 30, start: 0, end: one.length / 30, n: 2 };
  assert.deepEqual(checkFlash(one, beat, cfg).map((f) => [f.rule, f.severity]), [['full-frame-flash', 'warn']]);
  const r = checkFlash(many, { ...beat, end: many.length / 30 }, cfg);
  assert.equal(r[0].severity, 'error');
  assert.match(r[0].evidence, /flashes 2 times/);
  assert.deepEqual(checkFlash(many, { ...beat, flashOk: true }, cfg), []);
});

test('colourMeans reads a real video: a red burst in a dark clip shows as a flash', { skip, timeout: 120000 }, () => {
  const p = project();
  const f = path.join(p.root, 'flash.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=30,format=yuv420p,eq=brightness=-0.4:saturation=0.3,trim=duration=4', '-vf', "drawbox=x=0:y=0:w=160:h=90:c=red@0.6:t=fill:enable='between(n,50,52)+between(n,95,97)'", '-pix_fmt', 'yuv420p', f]);
  const { fps, means } = colourMeans(f);
  const r = checkFlash(means, { fps, start: 0, end: 4, n: 1 });
  assert.equal(r[0].severity, 'error');
  assert.match(r[0].evidence, /flashes 2 times/);
  const plain = path.join(p.root, 'plain.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=30,format=yuv420p,trim=duration=4', '-pix_fmt', 'yuv420p', plain]);
  const q = colourMeans(plain);
  assert.deepEqual(checkFlash(q.means, { fps: q.fps, start: 0, end: 4, n: 1 }), []);
});

/** gray frames of a clip, as the QA pass reads them */
const grayOf = (file) => readPreview(file, path.join(path.dirname(file), `g-${path.basename(file)}`), { jpgFps: 1 });

test('picture-loops-back finds a clip played again from its start, and not a clip that goes on', { skip, timeout: 120000 }, () => {
  const p = project();
  const base = path.join(p.root, 'seg.mp4');
  // a 2 s moving picture, then the same 2 s again (a loop), against 4 s that never repeats
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=160x90:r=30,trim=duration=2', '-pix_fmt', 'yuv420p', base]);
  const loop = path.join(p.root, 'loop.mp4');
  ff(['-stream_loop', '1', '-i', base, '-t', '4', '-pix_fmt', 'yuv420p', loop]);
  const same = grayOf(loop);
  const r = checkLoop(same, { start: 0, end: 4, n: 3 });
  assert.equal(r.length, 1);
  assert.equal(r[0].rule, 'picture-loops-back');
  assert.ok(Math.abs(r[0].t - 2) < 0.1, `at ${r[0].t}`);
  assert.deepEqual(checkLoop(same, { start: 0, end: 4, n: 3, refrain: true }), []);
  const straight = path.join(p.root, 'straight.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=160x90:r=30,trim=duration=4', '-pix_fmt', 'yuv420p', straight]);
  assert.deepEqual(checkLoop(grayOf(straight), { start: 0, end: 4, n: 3 }), []);
  // a picture that sits still is not a loop
  const still = path.join(p.root, 'still4.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=30,trim=end_frame=1,loop=loop=-1:size=1,trim=duration=4', '-pix_fmt', 'yuv420p', still]);
  assert.deepEqual(checkLoop(grayOf(still), { start: 0, end: 4, n: 3 }), []);
});

test('slow-mo-held-frames: duplicated frames in a slow-mo beat, not in one played at speed 1', { skip, timeout: 120000 }, () => {
  const p = project();
  const real = path.join(p.root, 'real.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=160x90:r=30,trim=duration=4', '-pix_fmt', 'yuv420p', real]);
  // the same picture slowed to half by repeating frames
  const dup = path.join(p.root, 'dup.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=160x90:r=15,trim=duration=4', '-vf', 'fps=30:round=down,setpts=N/30/TB', '-pix_fmt', 'yuv420p', dup]);
  const beat = { start: 0, end: 4, n: 1, slowmo: true };
  const r = checkSlowHold(grayOf(dup), beat);
  assert.equal(r[0]?.rule, 'slow-mo-held-frames');
  assert.deepEqual(checkSlowHold(grayOf(real), beat), []);
  // not marked slow-mo, at speed 1: left alone
  assert.deepEqual(checkSlowHold(grayOf(dup), { ...beat, slowmo: false }), []);
  // a speed under 1 counts as marked
  assert.equal(checkSlowHold(grayOf(dup), { ...beat, slowmo: false, speed: 0.5 }).length, 1);
});

test('the gate raises the flash and the loop on footage, and a waiver or a mark lets them through', { skip, timeout: 240000 }, async () => {
  const p = project();
  const seg = path.join(p.root, 'seg.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=3', '-pix_fmt', 'yuv420p', seg]);
  // a preview with a looped picture and two red flashes
  ff(['-stream_loop', '1', '-i', seg, '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-map', '0:v', '-map', '1:a', '-shortest', '-t', '6', '-vf', "drawbox=x=0:y=0:w=320:h=180:c=red@0.7:t=fill:enable='between(n,40,42)+between(n,62,64)'", '-af', 'volume=-30dB', '-pix_fmt', 'yuv420p', path.join(p.out, 'preview', 'cut-focus.mp4')]);
  p.raw.beats = [{ scene: 'S1', label: 'One', src: 'A', in: 0, dur: 6 }];
  p.write(p.raw);
  const r = await gate(p);
  assert.equal(only(r, 'full-frame-flash').length, 1);
  assert.equal(only(r, 'full-frame-flash')[0].severity, 'error');
  assert.equal(only(r, 'picture-loops-back').length, 1);
  p.raw.beats[0].flashOk = true;
  p.raw.beats[0].qa = { allow: ['picture-loops-back'], why: 'the loop is the joke' };
  p.write(p.raw);
  const w = await gate(p);
  assert.deepEqual(only(w, 'full-frame-flash'), []);
  assert.deepEqual(only(w, 'picture-loops-back'), []);
});

test('footage-repeated-frames: warns on repeats the source rate does not explain', { skip, timeout: 120000 }, () => {
  const p = project();
  const dup = path.join(p.root, 'dup2.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=160x90:r=15,trim=duration=4', '-vf', 'fps=30:round=down,setpts=N/30/TB', '-pix_fmt', 'yuv420p', dup]);
  const beat = { start: 0, end: 4, n: 1, speed: 1 };
  assert.equal(checkRepeatedFrames(grayOf(dup), { ...beat, srcFps: 30 })[0]?.rule, 'footage-repeated-frames');
  assert.deepEqual(checkRepeatedFrames(grayOf(dup), { ...beat, srcFps: 15 }), []);
  assert.deepEqual(checkRepeatedFrames(grayOf(dup), { ...beat, srcFps: 30, speed: 0.5 }), []);
});

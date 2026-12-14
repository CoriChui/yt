import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { isPreviewColour, probeTags } from '../lib/qa-colour.mjs';
import { colourCopy, mergeWindows, windowBeats } from '../lib/colour-copy.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'colour-copy-'));
const make = (file, vf, extra = []) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=128x72:d=1:r=30', '-f', 'lavfi', '-i', 'sine=d=1', '-shortest', '-vf', vf, ...extra, file]);
  assert.equal(r.status, 0, String(r.stderr));
};
const streams = (f) => spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout.trim().split('\n').sort();

test('raw recorder footage (yuvj420p, full range, bt470bg) gets a bt709 tv copy with its sound, made once', () => {
  const dir = tmp();
  const src = path.join(dir, 'raw.mp4');
  make(src, 'format=yuvj420p', ['-pix_fmt', 'yuvj420p', '-colorspace', 'bt470bg', '-color_range', 'pc', '-c:v', 'libx264']);
  assert.equal(isPreviewColour(probeTags(src)), false);
  const before = fs.statSync(src).mtimeMs;
  const out = colourCopy(src, path.join(dir, 'colour'));
  assert.notEqual(out, src);
  assert.ok(out.startsWith(path.join(dir, 'colour')));
  assert.equal(isPreviewColour(probeTags(out)), true);
  assert.deepEqual(streams(out), ['audio', 'video']);
  assert.equal(fs.statSync(src).mtimeMs, before, 'the raw file is untouched');
  const t = fs.statSync(out).mtimeMs;
  assert.equal(colourCopy(src, path.join(dir, 'colour')), out);
  assert.equal(fs.statSync(out).mtimeMs, t, 'cached, not re-encoded');
});

test('a file already yuv420p/tv/bt709 is used as it is', () => {
  const dir = tmp();
  const src = path.join(dir, 'ok.mp4');
  make(src, 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-c:v', 'libx264']);
  assert.equal(isPreviewColour(probeTags(src)), true);
  assert.equal(colourCopy(src, path.join(dir, 'colour')), src);
  assert.equal(fs.existsSync(path.join(dir, 'colour')), false);
});

test('a changed source (new mtime) gets a new copy', () => {
  const dir = tmp();
  const src = path.join(dir, 'raw.mp4');
  make(src, 'format=yuvj420p', ['-pix_fmt', 'yuvj420p', '-colorspace', 'bt470bg', '-color_range', 'pc', '-c:v', 'libx264']);
  const a = colourCopy(src, path.join(dir, 'colour'));
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(src, later, later);
  assert.notEqual(colourCopy(src, path.join(dir, 'colour')), a);
});

test('mergeWindows pads each range by 2 s, merges ones that overlap or sit within 5 s, and uses whole seconds', () => {
  assert.deepEqual(mergeWindows([[100.4, 110], [20, 30.2], [112, 120], [31, 33]]), [{ start: 18, end: 35 }, { start: 98, end: 122 }]);
  assert.deepEqual(mergeWindows([[0.5, 1]]), [{ start: 0, end: 3 }]);
  assert.deepEqual(mergeWindows([[10, 12], [22, 24]]), [{ start: 8, end: 14 }, { start: 20, end: 26 }]);
});

test('windowBeats copies only the used windows of a raw source and shifts each beat in-point by its window start', () => {
  const dir = tmp();
  const src = path.join(dir, 'raw.mp4');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=128x72:d=40:r=10', '-f', 'lavfi', '-i', 'sine=d=40', '-shortest', '-pix_fmt', 'yuvj420p', '-colorspace', 'bt470bg', '-color_range', 'pc', '-c:v', 'libx264', src]);
  assert.equal(r.status, 0, String(r.stderr));
  const media = { a: src };
  const beats = [
    { kind: 'clip', src: 'a', inSec: 5, durSec: 2 },
    { kind: 'clip', src: 'a', inSec: 30, durSec: 3 },
    { kind: 'clip', src: 'a', inSec: 8, durSec: 1 },
    { kind: 'placeholder' },
  ];
  const before = fs.statSync(src).mtimeMs;
  const out = windowBeats(beats, media, path.join(dir, 'colour'), { log: () => {} });
  assert.equal(out.beats[3].kind, 'placeholder');
  const dur = (f) => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout);
  const [b0, b1, b2] = out.beats;
  assert.equal(b0.src, b2.src, 'beats in one window share its copy');
  assert.notEqual(b0.src, b1.src);
  assert.deepEqual([b0.inSec, b2.inSec, b1.inSec], [2, 5, 2], 'in-points shifted by the window start (3 s and 28 s)');
  assert.ok(dur(out.media[b0.src]) < 10 && dur(out.media[b1.src]) < 10, 'a window, not the whole 40 s');
  assert.ok(out.beats.slice(0, 3).every((b) => isPreviewColour(probeTags(out.media[b.src]))));
  assert.equal(fs.statSync(src).mtimeMs, before);
  const files = fs.readdirSync(path.join(dir, 'colour'));
  assert.equal(files.length, 2);
  const t = fs.statSync(out.media[b0.src]).mtimeMs;
  windowBeats(beats, media, path.join(dir, 'colour'), { log: () => {} });
  assert.equal(fs.statSync(out.media[b0.src]).mtimeMs, t, 'cached, not re-encoded');
});

test('windowBeats leaves a source that is already yuv420p/tv/bt709 alone', () => {
  const dir = tmp();
  const src = path.join(dir, 'ok.mp4');
  make(src, 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-c:v', 'libx264']);
  const beats = [{ kind: 'clip', src: 'a', inSec: 0.2, durSec: 0.5 }];
  const out = windowBeats(beats, { a: src }, path.join(dir, 'colour'), { log: () => {} });
  assert.deepEqual(out.beats, beats);
  assert.equal(out.media.a, src);
});

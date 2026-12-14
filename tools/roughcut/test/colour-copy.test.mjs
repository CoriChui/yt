import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { isPreviewColour, probeTags } from '../lib/qa-colour.mjs';
import { colourCopy } from '../lib/colour-copy.mjs';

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

// The pooled reads give the same bytes as the sync ones, and previewJpgs writes the same jpgs as readPreview.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import * as E from '../lib/qa-extra.mjs';
import * as M from '../lib/qa-marks.mjs';
import * as X from '../lib/qa-pixels.mjs';

const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
const sandbox = (fn) => async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-pooled-'));
  try {
    const v = path.join(dir, 'v.mp4');
    assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3:r=30', '-pix_fmt', 'yuv420p', v]).status, 0);
    await fn(dir, v);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

test('clipGrayPooled and rgbFramesPooled read the same frames as the sync reads', { skip: !ffmpegOk }, sandbox(async (dir, v) => {
  const a = E.clipGray(v, 0.5, 1.5, 10, 64, 36);
  const b = await E.clipGrayPooled(v, 0.5, 1.5, 10, 64, 36);
  assert.equal(b.count, a.count);
  assert.ok(Buffer.from(b.buf).equals(Buffer.from(a.buf)));
  const c = M.rgbFrames(v, 0.5, 1.5, 10, 64, 36);
  const d = await M.rgbFramesPooled(v, 0.5, 1.5, 10, 64, 36);
  assert.equal(d.frames.length, c.frames.length);
  c.frames.forEach((f, i) => assert.ok(Buffer.from(f).equals(Buffer.from(d.frames[i]))));
}));

test('ssimPooled and cropImagePooled give what ssim and cropImage give', { skip: !ffmpegOk }, sandbox(async (dir, v) => {
  const one = path.join(dir, 'a.jpg');
  const two = path.join(dir, 'b.jpg');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', '0.2', '-i', v, '-frames:v', '1', one]);
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', '2.0', '-i', v, '-frames:v', '1', two]);
  assert.equal(await X.ssimPooled(one, two), X.ssim(one, two));
  const p1 = path.join(dir, 'p1.png');
  const p2 = path.join(dir, 'p2.png');
  X.cropImage(one, p1, 0.1, 0.1, 0.5, 0.5, 2);
  await X.cropImagePooled(one, p2, 0.1, 0.1, 0.5, 0.5, 2);
  assert.ok(fs.readFileSync(p1).equals(fs.readFileSync(p2)));
}));

test('previewJpgs writes the same jpgs as the full preview read, byte for byte', { skip: !ffmpegOk }, sandbox(async (dir, v) => {
  const full = E.readPreview(v, path.join(dir, 'full'), { jpgFps: 4 });
  const only = E.previewJpgs(v, path.join(dir, 'only'), 4);
  assert.equal(only.length, full.files.length);
  full.files.forEach((f, i) => assert.ok(fs.readFileSync(f).equals(fs.readFileSync(only[i])), `jpg ${i}`));
}));

import { padImagePooled, readWithRetry } from '../lib/qa-pixels.mjs';

test('readWithRetry: a crop read as empty is read again on a padded copy; text that is there stays as read', async () => {
  const lines = (t) => (t ? [{ text: t }] : []);
  const seen = [];
  const read = async (files) => {
    seen.push(files);
    return new Map(files.map((f) => [f, lines(f.endsWith('-pad.png') ? 'TIMER' : f === 'b.png' ? 'OTHER' : '')]));
  };
  const pad = async (f) => f.replace(/\.png$/, '-pad.png');
  const out = await readWithRetry(read, ['a.png', 'b.png'], pad);
  assert.deepEqual(out.get('a.png'), lines('TIMER'), 'the empty crop is read on its padded copy');
  assert.deepEqual(out.get('b.png'), lines('OTHER'), 'a crop with text is not read again');
  assert.deepEqual(seen, [['a.png', 'b.png'], ['a-pad.png']]);
  const still = await readWithRetry(async (fs_) => new Map(fs_.map((f) => [f, []])), ['c.png'], pad);
  assert.deepEqual(still.get('c.png'), [], 'a crop that stays empty stays empty');
});

test('padImagePooled makes the picture bigger by the pad on every side', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-pad-'));
  const src = path.join(dir, 'a.png');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=40x20', '-frames:v', '1', src]).status, 0);
  const dest = path.join(dir, 'a-pad.png');
  await padImagePooled(src, dest, 10);
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', dest], { encoding: 'utf8' });
  assert.equal(r.stdout.trim(), '60,40');
});

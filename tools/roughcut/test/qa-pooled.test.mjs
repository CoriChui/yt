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

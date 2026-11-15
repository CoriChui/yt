// The black-frame check against the 06 Test run stage (#101010): a shot that is only the stage, or the stage with a flat card and
// text on it, is not black, and a true black frame still is. Each is a real encode, read by the two readers the QA uses
// (qa-pixels detectBlack and qa-extra readPreview) with the thresholds from config qa.pixels.
//
// The margin is small on purpose to know about: at qa.pixels.blackPix 0.06 ffmpeg calls a flat grey black up to #0f0f0f and not
// from #101010, one level of headroom for the 06 stage. A flat stage encodes exactly, so it passes; a render that shifted the
// stage down a level (a range mix-up, a LUT) would be reported as black, which is the check doing its job.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import * as E from '../lib/qa-extra.mjs';
import * as X from '../lib/qa-pixels.mjs';

const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
const th = loadConfig(null).config.qa.pixels;

// a 3 s, 640 x 360 clip: `fill` is the stage colour, `extra` filters draw on it
function clip(dir, name, fill, extra = []) {
  const out = path.join(dir, `${name}.mp4`);
  const vf = ['format=yuv420p', ...extra].join(',');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${fill}:s=640x360:r=30:d=3`, '-vf', vf, '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', out]);
  assert.equal(r.status, 0, String(r.stderr));
  return out;
}

const sandbox = (fn) => async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-black-stage-'));
  try { await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

const readers = (dir, v) => ({
  detect: X.detectBlack(v, th),
  preview: E.readPreview(v, path.join(dir, 'f'), { jpgFps: 4, freezeNoise: th.freezeNoise, freezeMin: th.freezeMin, blackMin: th.blackMin, blackPix: th.blackPix }).black,
});

test('config keeps blackPix at 0.06', () => {
  assert.equal(th.blackPix, 0.06);
  assert.equal(th.blackMin, 0.2);
});

test('a plain 06 stage frame (#101010) is not reported black', { skip: !ffmpegOk }, sandbox(async (dir) => {
  const r = readers(dir, clip(dir, 'stage', '0x101010'));
  assert.deepEqual(r.detect, []);
  assert.deepEqual(r.preview, []);
}));

test('the 06 stage with a flat card and ink on it is not reported black', { skip: !ffmpegOk }, sandbox(async (dir) => {
  const v = clip(dir, 'card', '0x101010', ['drawbox=x=80:y=40:w=480:h=280:color=0x1a1a1a:t=fill', 'drawbox=x=140:y=150:w=360:h=40:color=0xf2f2f2:t=fill']);
  const r = readers(dir, v);
  assert.deepEqual(r.detect, []);
  assert.deepEqual(r.preview, []);
}));

test('a true black frame is still reported black, and so is one a few levels above it', { skip: !ffmpegOk }, sandbox(async (dir) => {
  for (const [name, fill] of [['black', '0x000000'], ['near', '0x080808']]) {
    const r = readers(dir, clip(dir, name, fill));
    assert.equal(r.detect.length, 1, `${name}: detectBlack`);
    assert.equal(r.preview.length, 1, `${name}: readPreview`);
    assert.ok(r.detect[0].end - r.detect[0].start > 2.5);
  }
}));

// yt cut unmark: the crop that undoes a Telestrator render's fit, and an end-to-end clip from a generated source.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { unmarkFilter } from '../lib/cut-unmark.mjs';

test('no fit shows the whole clip', () => {
  const f = unmarkFilter({ w: 1920, h: 1080, fit: null, outW: 1920, outH: 1080, fps: 60, seconds: 2, rawSeconds: 2 });
  assert.deepEqual(f.rect, { x: 0, y: 0, w: 1920, h: 1080 });
  assert.equal(f.held, 0);
});

test('a fit is a window of 1920/k by 1080/k at (x, y), the same on the real by-hand case', () => {
  const f = unmarkFilter({ w: 1920, h: 1080, fit: { x: 86, y: 49, k: 1.09966 }, outW: 3840, outH: 2160, fps: 60, seconds: 3.4, rawSeconds: 2.52 });
  assert.deepEqual(f.rect, { x: 86, y: 49, w: 1746, h: 982 });
  assert.ok(Math.abs(f.held - 0.88) < 1e-6);
  assert.match(f.vf, /crop=1746:982:86:49,scale=3840:2160/);
  assert.match(f.vf, /tpad=stop_mode=clone/);
  assert.match(f.vf, /fps=60/);
});

test('a raw clip of another size scales x, y and the window by its width over 1920', () => {
  const f = unmarkFilter({ w: 3840, h: 2160, fit: { x: 100, y: 50, k: 2 }, outW: 1920, outH: 1080, fps: 30, seconds: 1, rawSeconds: 5 });
  assert.deepEqual(f.rect, { x: 200, y: 100, w: 1920, h: 1080 });
  assert.equal(f.held, 0);
  assert.doesNotMatch(f.vf, /tpad/);
});

test('a window that would leave the clip is moved back inside it', () => {
  const f = unmarkFilter({ w: 1920, h: 1080, fit: { x: 1500, y: 900, k: 2 }, outW: 1920, outH: 1080, fps: 60, seconds: 1, rawSeconds: 1 });
  assert.equal(f.rect.x + f.rect.w, 1920);
  assert.equal(f.rect.y + f.rect.h, 1080);
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
test('the filter makes a clip of the marked length and size from a shorter raw one', { skip: !hasFfmpeg }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-unmark-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = path.join(dir, 'raw.mp4');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=1', '-pix_fmt', 'yuv420p', src]);
  const f = unmarkFilter({ w: 640, h: 360, fit: { x: 64, y: 36, k: 1.25 }, outW: 320, outH: 180, fps: 30, seconds: 1.5, rawSeconds: 1 });
  const out = path.join(dir, 'out.mp4');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', src, '-filter_complex', `[0:v]${f.vf}[v]`, '-map', '[v]', '-t', '1.5', '-pix_fmt', 'yuv420p', out]);
  const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,nb_read_frames', '-of', 'json', out], { encoding: 'utf8' })).streams[0];
  assert.equal(p.width, 320);
  assert.equal(p.height, 180);
  assert.equal(Number(p.nb_read_frames), 45);
});

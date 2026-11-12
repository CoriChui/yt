// Test videos made only from ffmpeg's own sources are rendered once per run and cloned after that.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { cacheKey, ffFixture } from './ff-fixture.mjs';

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';

test('only an all-lavfi render with no other path in it gets a key; the output name does not change it', () => {
  const a = cacheKey(['-f', 'lavfi', '-i', 'color=c=red:s=64x36:d=1', '-pix_fmt', 'yuv420p', '/tmp/x/one.mp4'], 'v1');
  const b = cacheKey(['-f', 'lavfi', '-i', 'color=c=red:s=64x36:d=1', '-pix_fmt', 'yuv420p', '/tmp/y/two.mp4'], 'v1');
  assert.ok(a);
  assert.equal(a, b);
  assert.notEqual(a, cacheKey(['-f', 'lavfi', '-i', 'color=c=red:s=64x36:d=1', '-pix_fmt', 'yuv420p', '/tmp/x/one.mov'], 'v1'), 'the extension picks the format');
  assert.notEqual(a, cacheKey(['-f', 'lavfi', '-i', 'color=c=red:s=64x36:d=1', '-pix_fmt', 'yuv420p', '/tmp/x/one.mp4'], 'v2'), 'another ffmpeg renders again');
  assert.equal(cacheKey(['-i', '/tmp/in.mp4', '/tmp/out.mp4'], 'v1'), null, 'a file input');
  assert.equal(cacheKey(['-f', 'lavfi', '-i', 'color=d=1', '-vf', "subtitles='/tmp/a.srt'", '/tmp/out.mp4'], 'v1'), null, 'a path inside a filter');
  assert.equal(cacheKey(['-f', 'lavfi', '-i', 'color=d=1', '-f', 'null', '-'], 'v1'), null, 'no file out');
});

test('the second render of the same video is a fresh copy with the same bytes and a new time', { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-fffix-'));
  try {
    const args = (out) => ['-f', 'lavfi', '-i', 'testsrc2=s=64x36:r=10:d=1', '-pix_fmt', 'yuv420p', out];
    const one = path.join(dir, 'one.mp4');
    const two = path.join(dir, 'two.mp4');
    ffFixture(args(one), { cacheDir: path.join(dir, 'cache') });
    const old = new Date(Date.now() - 3600 * 1000);
    for (const f of fs.readdirSync(path.join(dir, 'cache'))) fs.utimesSync(path.join(dir, 'cache', f), old, old);
    ffFixture(args(two), { cacheDir: path.join(dir, 'cache') });
    assert.deepEqual(fs.readFileSync(one), fs.readFileSync(two));
    assert.ok(Date.now() - fs.statSync(two).mtimeMs < 60 * 1000, 'looks just written, as a render would');
    fs.writeFileSync(two, 'changed');
    ffFixture(args(path.join(dir, 'three.mp4')), { cacheDir: path.join(dir, 'cache') });
    assert.deepEqual(fs.readFileSync(path.join(dir, 'three.mp4')), fs.readFileSync(one), 'a test changing its copy leaves the cache alone');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a render that fails throws with what ffmpeg said, and caches nothing', { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-fffix-'));
  try {
    assert.throws(() => ffFixture(['-f', 'lavfi', '-i', 'nosuchsource=d=1', path.join(dir, 'x.mp4')], { cacheDir: path.join(dir, 'cache') }), /nosuchsource|No such filter/i);
    assert.deepEqual(fs.existsSync(path.join(dir, 'cache')) ? fs.readdirSync(path.join(dir, 'cache')) : [], []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

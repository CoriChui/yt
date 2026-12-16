// The shared ffprobe helper: one probe per file and version (path + size + mtime), kept in memory and on disk.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { probeCacheStats, probeDuration, probeFile, resetProbeCache, setProbeCacheDir, flushProbeCache } from '../lib/probe-cache.mjs';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'probe-cache-'));
function tone(file, sec = 1) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=d=${sec}`, '-f', 'lavfi', '-i', `color=c=red:s=64x48:r=25:d=${sec}`, '-shortest', '-pix_fmt', 'yuv420p', file]);
  assert.equal(r.status, 0, String(r.stderr));
}

test('a file is probed once per process', { skip: !hasFfmpeg }, () => {
  const d = tmp(); resetProbeCache(); setProbeCacheDir(null);
  const f = path.join(d, 'a.mp4'); tone(f);
  const a = probeFile(f); const b = probeFile(f);
  assert.equal(probeCacheStats().spawned, 1);
  assert.deepEqual(a, b);
  assert.ok(Math.abs(probeDuration(f) - 1) < 0.1);
  assert.equal(probeCacheStats().spawned, 1);
  assert.equal(a.streams.find((s) => s.codec_type === 'video').pix_fmt, 'yuv420p');
});

test('the disk cache serves a later process, and a changed file is probed again', { skip: !hasFfmpeg }, () => {
  const d = tmp(); const cache = path.join(d, 'out', 'build'); const f = path.join(d, 'a.mp4'); tone(f, 1);
  resetProbeCache(); setProbeCacheDir(cache); probeFile(f); flushProbeCache();
  assert.ok(fs.existsSync(path.join(cache, 'probe-cache.json')));
  resetProbeCache(); setProbeCacheDir(cache); probeFile(f);
  assert.equal(probeCacheStats().spawned, 0, 'read from disk');
  tone(f, 2); // new size and mtime
  resetProbeCache(); setProbeCacheDir(cache);
  assert.ok(Math.abs(probeDuration(f) - 2) < 0.1);
  assert.equal(probeCacheStats().spawned, 1);
});

test('a missing or unreadable file throws and is not cached', () => {
  resetProbeCache(); setProbeCacheDir(null);
  const d = tmp();
  assert.throws(() => probeFile(path.join(d, 'nope.mp4')), /nope\.mp4/);
  fs.writeFileSync(path.join(d, 'bad.mp4'), 'not media');
  assert.throws(() => probeFile(path.join(d, 'bad.mp4')), /ffprobe failed/);
});

test('a damaged cache file is ignored', { skip: !hasFfmpeg }, () => {
  const d = tmp(); const f = path.join(d, 'a.mp4'); tone(f);
  fs.writeFileSync(path.join(d, 'probe-cache.json'), '{broken');
  resetProbeCache(); setProbeCacheDir(d);
  assert.ok(probeDuration(f) > 0);
});

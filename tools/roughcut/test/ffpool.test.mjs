import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { FF_JOBS, ffmpeg, runPooled } from '../lib/ffpool.mjs';

const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;

test('a pooled ffmpeg read gives the same bytes and status as spawnSync with the same arguments', { skip: !ffmpegOk }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ffpool-'));
  try {
    const v = path.join(dir, 'v.mp4');
    assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=2:r=30', '-pix_fmt', 'yuv420p', v]).status, 0);
    const times = Array.from({ length: 20 }, (_, k) => (k * 0.097) % 1.95);
    const args = (t) => ['-v', 'error', '-ss', t.toFixed(3), '-i', v, '-frames:v', '1', '-vf', 'scale=160:90:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'];
    const pooled = await Promise.all(times.map((t) => ffmpeg(args(t), { maxBuffer: 160 * 90 * 3 + 1024 })));
    times.forEach((t, j) => {
      const sync = spawnSync('ffmpeg', args(t), { maxBuffer: 160 * 90 * 3 + 1024 });
      assert.equal(pooled[j].status, sync.status);
      assert.ok(pooled[j].stdout.equals(sync.stdout), `frame at ${t} s`);
    });
    // stdout past maxBuffer is cut there and reported, as spawnSync does
    const big = await ffmpeg(['-v', 'error', '-i', v, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1000 });
    assert.equal(big.stdout.length, 1000);
    assert.equal(big.error?.code, 'ENOBUFS');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('never more than FF_JOBS processes at once; a missing program resolves with an error', async () => {
  // 3 x FF_JOBS sleeps of 0.2 s: three rounds when the pool holds, one round if it did not
  const t0 = Date.now();
  const all = await Promise.all(Array.from({ length: FF_JOBS * 3 }, () => runPooled('sleep', ['0.2'])));
  const sec = (Date.now() - t0) / 1000;
  assert.ok(all.every((r) => r.status === 0));
  assert.ok(sec >= 0.58, `took ${sec} s`);
  const missing = await runPooled('no-such-program-xyz', []);
  assert.equal(missing.status, null);
  assert.ok(missing.error);
});

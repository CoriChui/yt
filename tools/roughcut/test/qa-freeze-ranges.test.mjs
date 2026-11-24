// The freeze test's frame select stays inside ffmpeg's expression limit (100 terms in one sum) on long cuts.
// Bug 7ab2: a 210-beat cut gave one between() per beat and ffmpeg refused the filter graph.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import * as E from '../lib/qa-extra.mjs';

test('touching and overlapping ranges merge, separate ones stay apart', () => {
  assert.deepEqual(E.mergeRanges([[2, 4], [0, 1], [1, 2], [3, 5], [7, 8]]), [[0, 5], [7, 8]]);
  assert.deepEqual(E.mergeRanges([]), []);
});

test('the select expression for 1000 ranges never puts more than 50 terms in one sum', () => {
  const ranges = Array.from({ length: 1000 }, (_, i) => [i, i + 0.5]);
  const expr = E.selectExpr(ranges);
  assert.equal((expr.match(/between\(/g) ?? []).length, 1000);
  // each term becomes X, then walk the brackets: no sum at any depth has more than 50 terms
  const shape = expr.replace(/between\(t\\,[\d.]+\\,[\d.]+\)/g, 'X');
  assert.match(shape, /^[X+()]+$/);
  const sums = [1];
  for (const c of shape) {
    if (c === '(') sums.push(1);
    else if (c === ')') sums.pop();
    else if (c === '+') sums[sums.length - 1]++;
    assert.ok(sums[sums.length - 1] <= 50, 'a sum with over 50 terms');
  }
});

test('readPreview runs on a cut with 210 separate ranges and still finds a freeze inside them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-freeze-ranges-'));
  try {
    const v = path.join(dir, 'v.mp4');
    // 6 s: moving noise, then 3 s still, frozen from 3 to 6
    const g = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'nullsrc=s=64x36:r=10:d=3,geq=random(1)*255:128:128,format=yuv420p', '-f', 'lavfi', '-i', 'color=c=gray:s=64x36:r=10:d=3,format=yuv420p', '-filter_complex', '[0][1]concat=n=2:v=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-threads', '2', v]);
    assert.equal(g.status, 0, String(g.stderr));
    // 210 ranges with small gaps between them, all inside the 6 s
    const ranges = Array.from({ length: 210 }, (_, i) => [i * (6 / 210), i * (6 / 210) + 0.02]);
    ranges.push([3, 6]);
    const r = E.readPreview(v, path.join(dir, 'f'), { jpgFps: 2, ranges, freezeMin: 1.5, duration: 6 });
    assert.ok(r.freeze.length >= 1, 'the still part is found');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { inkCache } from '../focus.mjs';

test('inkCache: a result comes back as computed (-0, NaN, infinities, nested), is computed once, and a new key starts afresh', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-'));
  try {
    const file = path.join(dir, 'x.ink.json');
    const value = { box: [0.1, -0, 0.30000000000000004], n: NaN, lo: -Infinity, hi: Infinity, none: null, list: [{ a: 1e-9 }] };
    let calls = 0;
    const compute = () => (calls++, value);
    const a = inkCache(file, 'k1');
    const got = a.memo('refine', [3, [0.1, 0.2]], compute);
    assert.ok(Object.is(got.box[1], -0));
    assert.deepEqual(got, value);
    a.memo('refine', [3, [0.1, 0.2]], compute);
    assert.equal(calls, 1);
    a.save();
    // another run with the same key: no compute
    const b = inkCache(file, 'k1');
    assert.deepEqual(b.memo('refine', [3, [0.1, 0.2]], compute), value);
    assert.equal(calls, 1);
    // other arguments, or another key (the frames or the code changed): computed again
    b.memo('refine', [4, [0.1, 0.2]], compute);
    assert.equal(calls, 2);
    const c = inkCache(file, 'k2');
    c.memo('refine', [3, [0.1, 0.2]], compute);
    assert.equal(calls, 3);
    assert.equal(c.memo('none', [], () => undefined), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
